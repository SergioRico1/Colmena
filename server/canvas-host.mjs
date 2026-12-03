// The canvas host: where a room's «Vista previa» and «Lienzo» pages run (docs/SCREENS.md › Sala).
// Loopback servers on ports of their own, so every preview page lives on ANOTHER origin than
// Colmena: it never sees Colmena's cookies, storage or session token, and Colmena's API refuses
// it (server/app.mjs: Origin and Host checks, the CSRF token for every write). On top of that
// each response carries a policy that only lets the page talk to its own origin (and https for
// a dev page), so it cannot even reach 127.0.0.1:<Colmena>.
//
//   Pages (a web page a bot made, a deck's slide): one host, /d/<token>, each a random token
//   that expires; the HTML is read by Colmena on the server, never sent by the browser. Policy:
//   nothing outside the page (no network at all), scripts inline only. The frame is sandboxed
//   without same-origin, so its origin is opaque.
//   Dev servers of a room's projects: one proxy per server (its own port, at the root path so
//   Vite and friends find /@vite/client and their modules), HTML answers get the picker script.
//
// Both inject server/canvas-picker.mjs, which talks to the room only through postMessage.
import http from "node:http";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { PICKER_PATH, PICKER_SOURCE } from "./canvas-picker.mjs";

export const CANVAS_PORTS = [5300, 5399];
const DOC_TTL_MS = 30 * 60 * 1000;
const MAX_DOCS = 60;
const MAX_HTML = 4 * 1024 * 1024;
// A bot-made page: its own inline scripts and styles, pictures and fonts inside it; nothing else.
const DOC_POLICY = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; form-action 'none'; base-uri 'none'; frame-ancestors http://127.0.0.1:* http://localhost:*";
// A dev server: its own origin (and its HMR socket), https and data; never plain http elsewhere
// (which is where Colmena and every other loopback service live).
const proxyPolicy = (port) => `default-src 'self' 'unsafe-inline' 'unsafe-eval' data: blob: https: wss: ws://127.0.0.1:${port}; form-action 'self' https:; base-uri 'self'; frame-ancestors http://127.0.0.1:* http://localhost:*`;
const BASE_HEADERS = { "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer", "Cache-Control": "no-store" };

/** True when nothing listens on 127.0.0.1:port. */
function portFree(port) {
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

/** The picker as the first thing the page runs: before </head>, else at the start of the body, else first. */
export function injectPicker(html, tag) {
  const text = String(html || "");
  if (/<\/head>/i.test(text)) return text.replace(/<\/head>/i, tag + "</head>");
  if (/<body[^>]*>/i.test(text)) return text.replace(/<body[^>]*>/i, (m) => m + tag);
  return tag + text;
}

export class CanvasHost {
  constructor({ portRange = CANVAS_PORTS, isFree = portFree, now = () => Date.now() } = {}) {
    Object.assign(this, { portRange, isFree, now });
    this.docs = new Map(); // token → {html, title, expires}
    this.docServer = null; // {server, port}
    this.proxies = new Map(); // target port → {server, port, sockets}
    this.used = new Set();
  }

  async freePort() {
    for (let port = this.portRange[0]; port <= this.portRange[1]; port++)
      if (!this.used.has(port) && (await this.isFree(port))) { this.used.add(port); return port; }
    throw Error("No queda ningún puerto libre para la vista previa.");
  }

  listen(handler, onUpgrade = null) {
    return this.freePort().then((port) => new Promise((resolve, reject) => {
      const server = http.createServer(handler);
      if (onUpgrade) server.on("upgrade", onUpgrade);
      server.once("error", (e) => { this.used.delete(port); reject(e); });
      server.listen(port, "127.0.0.1", () => resolve({ server, port }));
    }));
  }

  // ------------------------------------------------------------------ pages
  /** Registers a page and returns its address on the canvas host. */
  async pageUrl(html, { title = "" } = {}) {
    const text = String(html ?? "");
    if (Buffer.byteLength(text) > MAX_HTML) throw Object.assign(Error("La página es demasiado grande para la vista previa."), { status: 413 });
    this.sweep();
    if (!this.docServer) this.docServer = await this.listen((req, res) => this.serveDoc(req, res));
    const token = randomBytes(18).toString("base64url");
    this.docs.set(token, { html: text, title: String(title).slice(0, 120), expires: this.now() + DOC_TTL_MS });
    while (this.docs.size > MAX_DOCS) this.docs.delete(this.docs.keys().next().value);
    return `http://127.0.0.1:${this.docServer.port}/d/${token}`;
  }

  sweep() {
    const t = this.now();
    for (const [k, d] of this.docs) if (d.expires < t) this.docs.delete(k);
  }

  serveDoc(req, res) {
    const m = /^\/d\/([A-Za-z0-9_-]{16,40})$/.exec(String(req.url || "").split("?")[0]);
    const doc = m ? this.docs.get(m[1]) : null;
    if (!["GET", "HEAD"].includes(req.method) || !doc || doc.expires < this.now()) {
      res.writeHead(404, { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" });
      return res.end("Esta vista previa ha caducado. Vuelve a abrirla desde la sala.");
    }
    const body = injectPicker(doc.html, `<script>${PICKER_SOURCE}</script>`);
    res.writeHead(200, { ...BASE_HEADERS, "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": DOC_POLICY, "Cross-Origin-Resource-Policy": "same-site" });
    res.end(req.method === "HEAD" ? "" : body);
  }

  // ------------------------------------------------------------------ dev servers
  /** The address of the proxy in front of a dev server of 127.0.0.1:target (made on first use). */
  async proxyUrl(target) {
    const port = Number(target);
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Puerto no válido.");
    let p = this.proxies.get(port);
    if (!p) {
      const sockets = new Set();
      const made = await this.listen((req, res) => this.forward(req, res, port, made.port), (req, socket, head) => this.tunnel(req, socket, head, port, sockets));
      made.server.on("connection", (s) => { sockets.add(s); s.on("close", () => sockets.delete(s)); });
      p = { ...made, sockets };
      this.proxies.set(port, p);
    }
    return `http://127.0.0.1:${p.port}/`;
  }

  forward(req, res, target, own) {
    if (String(req.url || "").split("?")[0] === PICKER_PATH) {
      res.writeHead(200, { ...BASE_HEADERS, "Content-Type": "text/javascript; charset=utf-8" });
      return res.end(PICKER_SOURCE);
    }
    const headers = { ...req.headers, host: "127.0.0.1:" + target, "accept-encoding": "identity" };
    delete headers.origin; delete headers.referer; delete headers.cookie;
    const up = http.request({ host: "127.0.0.1", port: target, method: req.method, path: req.url, headers }, (r) => {
      const out = { ...r.headers, ...BASE_HEADERS, "content-security-policy": proxyPolicy(own) };
      delete out["x-frame-options"]; delete out["set-cookie"];
      const html = /text\/html/i.test(String(r.headers["content-type"] || ""));
      if (!html || req.method === "HEAD") { res.writeHead(r.statusCode || 502, out); return r.pipe(res); }
      const chunks = [];
      let size = 0;
      r.on("data", (c) => { size += c.length; if (size <= MAX_HTML) chunks.push(c); });
      r.on("end", () => {
        const body = Buffer.from(injectPicker(Buffer.concat(chunks).toString("utf8"), `<script src="${PICKER_PATH}"></script>`));
        delete out["content-length"]; delete out["transfer-encoding"]; delete out["content-encoding"];
        res.writeHead(r.statusCode || 200, { ...out, "content-length": String(body.length) });
        res.end(body);
      });
    });
    up.on("error", () => { if (!res.headersSent) res.writeHead(502, { ...BASE_HEADERS, "Content-Type": "text/plain; charset=utf-8" }); res.end("El servidor del proyecto no responde."); });
    req.pipe(up);
  }

  /** WebSocket upgrades (hot reload) go through as bytes. */
  tunnel(req, socket, head, target, sockets) {
    const upstream = net.connect(target, "127.0.0.1", () => {
      const lines = [`${req.method} ${req.url} HTTP/1.1`];
      for (let i = 0; i < req.rawHeaders.length; i += 2) {
        const k = req.rawHeaders[i];
        if (/^(host|origin|cookie)$/i.test(k)) continue;
        lines.push(`${k}: ${req.rawHeaders[i + 1]}`);
      }
      lines.push(`Host: 127.0.0.1:${target}`);
      upstream.write(lines.join("\r\n") + "\r\n\r\n");
      if (head?.length) upstream.write(head);
      socket.pipe(upstream).pipe(socket);
    });
    sockets.add(upstream);
    upstream.on("close", () => sockets.delete(upstream));
    const end = () => { socket.destroy(); upstream.destroy(); };
    upstream.on("error", end);
    socket.on("error", end);
  }

  /** The dev server went away: its proxy too. */
  closeProxy(target) {
    const p = this.proxies.get(Number(target));
    if (!p) return;
    this.proxies.delete(Number(target));
    this.used.delete(p.port);
    for (const s of p.sockets) s.destroy();
    p.server.close();
  }

  shutdown() {
    for (const port of [...this.proxies.keys()]) this.closeProxy(port);
    if (this.docServer) { this.docServer.server.close(); this.docServer = null; }
    this.docs.clear();
  }
}

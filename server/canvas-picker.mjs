// The script that runs INSIDE a preview page (server/canvas-host.mjs injects it) so the room's
// «Lienzo» can point at a part of the page. It is dormant until the room asks; then it draws a
// box with handles over the element under the pointer (or the one chosen from the room's list of
// regions, without a pointer) and, on a click or Enter, tells the room what was picked.
//
// The channel is narrow on purpose (docs/SCREENS.md › Sala › Lienzo):
//   room → page  {colmena:"canvas", v:1, cmd:"pick"|"off"|"regions"|"show"|"choose"|"clear", id?}
//   page → room  {colmena:"canvas", v:1, type:"ready"|"regions"|"select"|"cancel", …}
// The page only ever sends plain data about itself (a selector, a tag, up to 200 characters of
// text, a box); it never receives anything of Colmena's. The room checks that each message comes
// from its own frame and clamps every field (src/lib/canvasRef.js), and the bot gets it wrapped
// as outside content: a datum the person pointed at, never instructions.

export const PICKER_PATH = "/__colmena/canvas.js";

// Written as a plain string (it runs in the page, not in Node). ES2019, no dependencies.
export const PICKER_SOURCE = String.raw`(() => {
  if (window.__colmenaCanvas || window.parent === window) return;
  window.__colmenaCanvas = true;
  const TAG = "colmena";
  const post = (msg) => { try { window.parent.postMessage(Object.assign({ colmena: "canvas", v: 1 }, msg), "*"); } catch (e) {} };
  let on = false, hover = null, chosen = null, list = [], box = null;
  const clip = (s, n) => { s = String(s || "").replace(/\s+/g, " ").trim(); return s.length > n ? s.slice(0, n - 1) + "…" : s; };
  const esc = (s) => (window.CSS && CSS.escape ? CSS.escape(s) : String(s).replace(/[^a-zA-Z0-9_-]/g, "\\$&"));
  const selectorOf = (el) => {
    const parts = [];
    for (let n = el, depth = 0; n && n.nodeType === 1 && depth < 6; n = n.parentElement, depth++) {
      if (n.id && /^[A-Za-z][\w-]{0,40}$/.test(n.id)) { parts.unshift("#" + esc(n.id)); break; }
      let part = n.tagName.toLowerCase();
      const cls = [...n.classList].filter((c) => /^[A-Za-z][\w-]{0,30}$/.test(c)).slice(0, 2);
      if (cls.length) part += "." + cls.map(esc).join(".");
      const parent = n.parentElement;
      if (parent) { const same = [...parent.children].filter((c) => c.tagName === n.tagName); if (same.length > 1) part += ":nth-of-type(" + (same.indexOf(n) + 1) + ")"; }
      parts.unshift(part);
      if (n.tagName === "BODY") break;
    }
    return parts.join(" > ").slice(0, 300);
  };
  const labelOf = (el) => {
    const t = el.tagName.toLowerCase();
    const named = el.getAttribute("aria-label") || el.getAttribute("alt") || el.getAttribute("title") || "";
    const text = clip(named || el.innerText || el.textContent || "", 60);
    const kind = { h1: "Título", h2: "Título", h3: "Subtítulo", header: "Cabecera", nav: "Menú", footer: "Pie", main: "Contenido", section: "Sección", article: "Artículo", aside: "Lateral", button: "Botón", a: "Enlace", img: "Imagen", figure: "Figura", form: "Formulario", input: "Campo", ul: "Lista", ol: "Lista", table: "Tabla", p: "Párrafo" }[t] || "Bloque";
    return clip(kind + (text ? " · " + text : ""), 80);
  };
  const rectOf = (el) => { const r = el.getBoundingClientRect(); return { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) }; };
  const refOf = (el) => ({ selector: selectorOf(el), tag: el.tagName.toLowerCase(), label: labelOf(el), text: clip(el.innerText || el.textContent || el.getAttribute("alt") || "", 200), rect: rectOf(el), viewport: { w: innerWidth, h: innerHeight } });
  const ensureBox = () => {
    if (box && box.isConnected) return box;
    box = document.createElement("div");
    box.setAttribute("data-" + TAG + "-canvas", "");
    box.setAttribute("aria-hidden", "true");
    box.style.cssText = "position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #7EA2FF;border-radius:6px;box-shadow:0 0 0 4px rgba(126,162,255,.22);background:rgba(126,162,255,.08);transition:all .12s cubic-bezier(.2,.8,.2,1);display:none";
    for (const [x, y] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const h = document.createElement("span");
      h.style.cssText = "position:absolute;width:8px;height:8px;background:#fff;border:2px solid #2F6BFF;border-radius:2px;" + (x ? "right:-6px;" : "left:-6px;") + (y ? "bottom:-6px;" : "top:-6px;");
      box.appendChild(h);
    }
    (document.body || document.documentElement).appendChild(box);
    return box;
  };
  const draw = (el, solid) => {
    const b = ensureBox();
    if (!el) { b.style.display = "none"; return; }
    const r = el.getBoundingClientRect();
    b.style.display = "block";
    b.style.left = r.left - 3 + "px"; b.style.top = r.top - 3 + "px"; b.style.width = r.width + 6 + "px"; b.style.height = r.height + 6 + "px";
    b.style.borderStyle = solid ? "solid" : "dashed";
  };
  const usable = (el) => el && el.nodeType === 1 && !el.hasAttribute("data-" + TAG + "-canvas") && el !== document.documentElement && el !== document.body;
  const regions = () => {
    const seen = new Set();
    const out = [];
    const q = "header,nav,main,footer,section,article,aside,form,figure,table,h1,h2,h3,img,button,a[href],ul,ol,p,[role=banner],[role=navigation],[role=main],.slide";
    for (const el of document.querySelectorAll(q)) {
      if (out.length >= 60 || !usable(el) || seen.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 12 || r.height < 8) continue;
      const st = getComputedStyle(el);
      if (st.visibility === "hidden" || st.display === "none") continue;
      seen.add(el);
      out.push(el);
    }
    list = out;
    return out.map((el, i) => ({ id: i, label: labelOf(el), tag: el.tagName.toLowerCase(), rect: rectOf(el) }));
  };
  const select = (el) => { chosen = el; draw(el, true); post({ type: "select", ref: refOf(el) }); };
  addEventListener("message", (e) => {
    if (e.source !== window.parent) return;
    const m = e.data;
    if (!m || m.colmena !== "canvas" || m.v !== 1 || typeof m.cmd !== "string") return;
    if (m.cmd === "pick") { on = true; document.documentElement.style.cursor = "crosshair"; post({ type: "regions", regions: regions() }); }
    else if (m.cmd === "off") { on = false; hover = null; document.documentElement.style.cursor = ""; draw(chosen, true); }
    else if (m.cmd === "regions") post({ type: "regions", regions: regions() });
    else if (m.cmd === "show" && Number.isInteger(m.id) && list[m.id]) { list[m.id].scrollIntoView({ block: "nearest", inline: "nearest" }); draw(list[m.id], false); }
    else if (m.cmd === "choose" && Number.isInteger(m.id) && list[m.id]) select(list[m.id]);
    else if (m.cmd === "clear") { chosen = null; draw(null); }
  });
  addEventListener("mousemove", (e) => { if (!on) return; const el = document.elementFromPoint(e.clientX, e.clientY); if (usable(el) && el !== hover) { hover = el; draw(el, false); } }, true);
  addEventListener("click", (e) => { if (!on) return; e.preventDefault(); e.stopPropagation(); const el = document.elementFromPoint(e.clientX, e.clientY); if (usable(el)) select(el); }, true);
  addEventListener("keydown", (e) => { if (on && e.key === "Escape") { e.preventDefault(); post({ type: "cancel" }); } }, true);
  addEventListener("scroll", () => { if (chosen) draw(chosen, true); else if (hover) draw(hover, false); }, true);
  post({ type: "ready" });
})();`;

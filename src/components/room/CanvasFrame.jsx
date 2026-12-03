import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { readCanvasMessage } from "../../lib/canvasRef.js";

// One preview page in the live panel (LivePanel.jsx): a web page, a slide or a dev server, on the
// canvas host (server/canvas-host.mjs, another origin than Colmena's). The frame is sandboxed:
// a page a bot made gets scripts only (an opaque origin: no storage, no cookies, nothing of
// anyone's); a dev server also gets its own origin (the proxy's port) so its modules and hot
// reload work. Neither can navigate this window, open popups over it or ask for permissions.
// The page and the panel talk only through postMessage (server/canvas-picker.mjs), and every
// message is checked to come from THIS frame before lib/canvasRef.js reads it.
//
// Sizes: `width` is the page's CSS width (a device size, 1280 for a slide, or the panel's own);
// wider than the panel, the page is scaled down to fit, never cropped.

const SANDBOX = { page: "allow-scripts", server: "allow-scripts allow-same-origin allow-forms" };

export default function CanvasFrame({ url, kind = "page", width = null, height = null, device = "ordenador", picking = false, reload = 0, title, onSelect, onRegions, onCancel, control = null }) {
  const wrap = useRef(null);
  const frame = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = wrap.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.floor(e.contentRect.width), h: Math.floor(e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const pageW = width || size.w || 1;
  const fit = height ? Math.min(size.w / pageW, size.h / height) : size.w / pageW;
  const scale = Math.min(1, fit > 0 ? fit : 1);
  // A device size stands on the stage with a margin above and below; the full width fills it.
  const availH = !height && device !== "ordenador" && device !== "slide" ? Math.max(1, size.h - 32) : size.h;
  const pageH = height || Math.max(1, Math.round(availH / scale));

  const send = (cmd, extra = {}) => { try { frame.current?.contentWindow?.postMessage({ colmena: "canvas", v: 1, cmd, ...extra }, "*"); } catch {} };
  const latest = useRef({ picking, onSelect, onRegions, onCancel, scale });
  latest.current = { picking, onSelect, onRegions, onCancel, scale };
  // The room asks the page through `control` ({show(id), choose(id), clear(), regions()}).
  if (control) control.current = { show: (id) => send("show", { id }), choose: (id) => send("choose", { id }), clear: () => send("clear"), regions: () => send("regions") };

  useEffect(() => {
    const onMessage = (e) => {
      if (!frame.current || e.source !== frame.current.contentWindow) return; // only this frame
      const m = readCanvasMessage(e.data);
      if (!m) return;
      const l = latest.current;
      if (m.type === "ready") send(l.picking ? "pick" : "off");
      else if (m.type === "regions") l.onRegions?.(m.regions);
      else if (m.type === "cancel") l.onCancel?.();
      else if (m.type === "select" && l.picking) {
        // Where it is on this screen (for a capture of just that part, on the desktop app).
        const r = frame.current.getBoundingClientRect();
        const s = l.scale;
        const screen = { x: Math.round(r.left + m.ref.rect.x * s), y: Math.round(r.top + m.ref.rect.y * s), width: Math.round(m.ref.rect.w * s), height: Math.round(m.ref.rect.h * s) };
        l.onSelect?.(m.ref, screen);
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { send(picking ? "pick" : "off"); }, [picking, url, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div ref={wrap} className="sl-frame-wrap" data-device={device} style={{ alignItems: height ? "center" : "flex-start", paddingTop: !height && device !== "ordenador" ? "16px" : 0 }}>
      {size.w ? (
        <div style={{ width: Math.round(pageW * scale) + "px", height: Math.round(pageH * scale) + "px", flex: "none", position: "relative" }}>
          <iframe ref={frame} key={url + ":" + reload} src={url} title={title} sandbox={SANDBOX[kind] || SANDBOX.page} referrerPolicy="no-referrer" allow="" loading="eager"
            className="sl-frame" style={{ width: pageW + "px", height: pageH + "px", transform: scale < 1 ? `scale(${scale})` : "none", cursor: picking ? "crosshair" : undefined }} />
        </div>
      ) : null}
    </div>
  );
}

import { useEffect, useState } from "react";
import { post } from "../../lib/api.js";

// «Vista previa» of a web page a bot made, in a chat's or a room's files (FilesPanel.jsx): the
// same host as the room's live panel (server/canvas-host.mjs on 127.0.0.1:5300–5399, another
// origin than Colmena's). Colmena reads the file itself (POST /api/missions/:id/canvas/page
// {path}); the browser never sends the HTML, and the page runs in a frame sandboxed to scripts
// only (an opaque origin: no cookies, storage, API or token of Colmena's, no popups, no
// navigating this window), as in CanvasFrame.jsx. Its scripts run, which a srcdoc frame under
// the app's production policy could not do. `html` is the file's text as the panel has it:
// when it changes (the file was edited or saved) the page is drawn again.

const SANDBOX = "allow-scripts";

export default function PagePreview({ html, title = "Vista previa", missionId = null, path = null }) {
  const [view, setView] = useState({ url: null, error: null });
  // A short pause before redrawing, so a page written in parts does not flicker.
  useEffect(() => {
    if (!missionId || !path) { setView({ url: null, error: "No hay una página que mostrar." }); return undefined; }
    let alive = true;
    const t = setTimeout(() => {
      post(`/missions/${encodeURIComponent(missionId)}/canvas/page`, { path })
        .then((r) => { if (alive) setView({ url: r.url, error: null }); })
        .catch((e) => { if (alive) setView({ url: null, error: e?.message || "No se pudo abrir la vista previa." }); });
    }, 150);
    return () => { alive = false; clearTimeout(t); };
  }, [missionId, path, html]);
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "8px", flex: "1", minHeight: 0 }}>
      {view.url ? (
        <iframe key={view.url} src={view.url} title={title} sandbox={SANDBOX} referrerPolicy="no-referrer" allow=""
          style={{ flex: "1", width: "100%", minHeight: "460px", border: "1px solid rgb(var(--c-ink-rgb) / .08)", borderRadius: "var(--r-lg)", background: "#fff" }} />
      ) : (
        <div role={view.error ? "alert" : "status"} style={{ flex: "1", minHeight: "460px", display: "grid", placeItems: "center", padding: "24px", boxSizing: "border-box", border: "1px solid rgb(var(--c-ink-rgb) / .08)", borderRadius: "var(--r-lg)", background: "var(--c-sunken)", color: view.error ? "var(--c-error)" : "var(--c-text-3)", fontSize: "var(--t-meta)", textAlign: "center" }}>
          {view.error || "Preparando la vista previa…"}
        </div>
      )}
      <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{"Aislada: se abre aparte, sin acceso a Colmena ni a tus datos."}</span>
    </div>
  );
}

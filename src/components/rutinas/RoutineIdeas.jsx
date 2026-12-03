import { useState } from "react";
import BotFace from "../BotFace.jsx";
import AppLogo from "../settings/AppLogo.jsx";
import { Check, Play } from "../Icon.js";
import { post } from "../../lib/api.js";
import { navigate } from "../../lib/router.jsx";
import { useResource, useStore } from "../../lib/store.jsx";
import { C, line } from "../../lib/theme.js";
import { B, ONE, TAG } from "../../lib/ui4.js";
import { ajustarHref, offerLine, personTz } from "./RoutineOffer.jsx";

// Rutinas › «Ideas para tus apps» (server/routine-templates.mjs): every routine template, by app.
// Connected apps first, each idea with «Activar» and «Ajustar»; an app not connected yet links to
// its page in the Marketplace. Nothing here was declined for good: this is where you come back.

const quiet = { fontSize: "var(--t-meta)", lineHeight: 1.45, color: C.text3 };
const go = (href) => (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); navigate(href); };

function Idea({ item, connected, bots, onDone }) {
  const { run } = useStore();
  const [state, setState] = useState(null); // {ruleId, missionId}
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const bot = bots.find((b) => b.id === item.botId) || { id: item.botId, name: item.botName };
  const act = async (fn) => {
    if (busy) return;
    setBusy(true); setError(null);
    try { await fn(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const activate = () => act(async () => {
    const made = await run(() => post(`/routine-templates/${encodeURIComponent(item.id)}/activate`, { app: item.app, tz: personTz() }));
    setState({ ruleId: made.id });
    onDone?.();
  });
  const test = () => act(async () => {
    const res = await post(`/automations/${encodeURIComponent(state.ruleId)}/test`, {});
    setState({ ...state, missionId: res?.missionId || null });
  });
  const active = item.active || !!state;
  return (
    <li style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 12px", padding: "10px 14px", borderTop: line() }}>
      <BotFace bot={bot} size={24} decorative />
      <span style={{ flex: "1 1 260px", minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
        <span style={{ display: "flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
          <strong style={{ ...ONE, fontSize: "var(--t-ui)", fontWeight: 600, color: C.text }}>{item.title}</strong>
          {active ? <span style={{ ...TAG, color: C.okInk, background: C.okSoft }}>Activada</span> : null}
        </span>
        <span style={quiet}>{`${bot.name} · ${offerLine(item, { app: false })}${item.drafts ? " · deja borradores" : ""}`}</span>
        {error ? <span role="alert" style={{ ...quiet, color: C.error }}>{error}</span> : null}
        {state?.missionId ? <span role="status" style={quiet}>{`${bot.name} está en ello. `}<a href={"/encargo/" + state.missionId} onClick={go("/encargo/" + state.missionId)} style={{ color: C.accentInk, fontWeight: 600 }}>Ver cómo va</a></span> : null}
      </span>
      <span style={{ display: "flex", gap: "6px", flexWrap: "wrap" }}>
        {!connected ? null : state && !state.missionId ? (
          <button type="button" className="u4-pri" disabled={busy} onClick={test} style={B.primary}><Play size={14} weight="fill" aria-hidden="true" />{busy ? "Lanzando…" : "Probar ahora"}</button>
        ) : !active && item.ready ? (
          <>
            <button type="button" className="u4-pri" disabled={busy} onClick={activate} style={B.primary} aria-label={`Activar «${item.title}» con ${item.appLabel}`}>{busy ? "Activando…" : "Activar"}</button>
            <a href={ajustarHref(item)} className="u4-sec" onClick={go(ajustarHref(item))} style={B.secondary} aria-label={`Ajustar «${item.title}» con ${item.appLabel}`}>Ajustar</a>
          </>
        ) : !item.ready ? <span style={quiet}>{`${item.appLabel || item.appName} no ofrece lo que hace falta`}</span> : null}
        {/* On: where to change it or switch it off. */}
        {connected && active && (item.ruleId || state?.ruleId) ? (
          <a href={"/trabajo/rutinas?id=" + encodeURIComponent(item.ruleId || state.ruleId)} className="u4-ghost" onClick={go("/trabajo/rutinas?id=" + encodeURIComponent(item.ruleId || state.ruleId))} style={B.ghost}>Ver en Rutinas</a>
        ) : null}
      </span>
    </li>
  );
}

export default function RoutineIdeas() {
  const { bots = [] } = useStore();
  const ideas = useResource("/routine-templates");
  const apps = ideas.data?.apps || [];
  return (
    <section id="ideas" aria-labelledby="ideas-t" style={{ scrollMarginTop: "88px", display: "flex", flexDirection: "column", gap: "12px" }}>
      <div style={{ display: "flex", flexDirection: "column", gap: "4px" }}>
        <h2 id="ideas-t" style={{ margin: 0, font: "600 var(--t-read)/1.3 'Geist', sans-serif" }}>Ideas para tus apps</h2>
        <p style={{ ...quiet, margin: 0, fontSize: "var(--t-ui)" }}>Rutinas listas para cada app. Solo leen y preparan; lo que sale fuera te lo preguntan siempre.</p>
      </div>
      {ideas.loading && !ideas.data ? <div aria-hidden="true" style={{ height: "120px", borderRadius: "var(--r-md)", background: C.card, border: line() }} /> : null}
      {ideas.error && !ideas.data ? <p role="alert" style={{ ...quiet, color: C.error }}>{ideas.error.message || "No se pudieron cargar las ideas."}</p> : null}
      {apps.length ? (
        <div style={{ display: "flex", flexDirection: "column", borderRadius: "var(--r-md)", border: line(), background: C.card, overflow: "hidden" }}>
          {apps.map((a, i) => (
            <div key={a.app} role="group" aria-labelledby={"idea-app-" + a.app} style={{ borderTop: i ? line() : "none" }}>
              <div style={{ display: "flex", alignItems: "center", gap: "10px", padding: "12px 14px 10px", background: a.connected ? C.sunken : "transparent" }}>
                <AppLogo id={a.icon || a.app} name={a.name} logo={a.logoSite} size={22} />
                <h3 id={"idea-app-" + a.app} style={{ margin: 0, flex: 1, minWidth: 0, fontSize: "var(--t-ui)", fontWeight: 600, color: C.text }}>{a.name}</h3>
                {a.connected ? <span style={{ display: "inline-flex", alignItems: "center", gap: "4px", ...quiet }}><Check size={14} aria-hidden="true" />Conectada</span>
                  : <a href={"/ajustes/apps?app=" + encodeURIComponent(a.app)} onClick={go("/ajustes/apps?app=" + encodeURIComponent(a.app))} style={{ fontSize: "var(--t-meta)", fontWeight: 600, color: C.accentInk }}>{"Conectar " + a.name}</a>}
              </div>
              {a.connected ? (
                <ul role="list" style={{ margin: 0, padding: 0, listStyle: "none" }}>
                  {a.items.map((item) => <Idea key={item.id} item={item} connected bots={bots} onDone={() => ideas.reload?.()} />)}
                </ul>
              ) : (
                // Not connected yet: what it would do, in one line; the ideas open once it is.
                <p style={{ ...quiet, margin: 0, padding: "0 14px 12px 46px" }}>{a.items.map((x) => x.title).join(" · ")}</p>
              )}
            </div>
          ))}
        </div>
      ) : null}
    </section>
  );
}

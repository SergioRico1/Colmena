import { useEffect, useRef, useState } from "react";
import BotFace from "../BotFace.jsx";
import { ArrowRight, Check, Lock, Play, X } from "../Icon.js";
import { get, post } from "../../lib/api.js";
import { navigate } from "../../lib/router.jsx";
import { useStore } from "../../lib/store.jsx";
import { C, line } from "../../lib/theme.js";
import { B } from "../../lib/ui4.js";

// The routine Colmena offers right after an app is connected (server/routine-templates.mjs,
// docs/CONNECTIONS.md › «Rutinas para tus apps»): one question, when it runs and where the result
// goes, and three answers. «Activar» switches it on (reading only) and offers «Probar ahora»;
// «Ajustar» opens the routine editor filled in; «No, gracias» is remembered for that app.
// `place`: "connect" (after connecting: it counts as seen, so the Bandeja can remind once) or
// "bandeja" (that one reminder: «Ahora no» ends it). `offer`/`alternative` may come ready.

export const personTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };
const quiet = { margin: 0, fontSize: "var(--t-meta)", lineHeight: 1.5, color: C.text3 };
const firstRun = (iso) => {
  if (!iso) return null;
  const d = new Date(iso);
  const days = Math.round((new Date(d.toDateString()) - new Date(new Date().toDateString())) / 864e5);
  const hour = d.getHours() + ":" + String(d.getMinutes()).padStart(2, "0");
  if (days === 0) return "hoy a las " + hour;
  if (days === 1) return "mañana a las " + hour;
  return "el " + d.toLocaleDateString("es-ES", { weekday: "long" }) + " a las " + hour;
};
export const ajustarHref = (o) => `/trabajo/rutinas?plantilla=${encodeURIComponent(o.id)}&app=${encodeURIComponent(o.app)}#nueva`;

/** «Gmail · laborables a las 8:30 · en tu Bandeja»: which app, when it runs and where the result goes. */
export const offerLine = (o, { app = true } = {}) => (app && o.appLabel ? `${o.appLabel} · ${o.when.charAt(0).toLowerCase()}${o.when.slice(1)}` : o.when) + ` · ${o.where}`;

// `quiet`: inside a dialog that has its own main button (AfterConnect): «Activar» is not a second one.
export default function RoutineOffer({ app, place = "connect", offer: given = null, alternative: givenAlt = null, onGone = null, headingLevel = 2, quiet: inDialog = false }) {
  const { bots = [], run } = useStore();
  const [data, setData] = useState(given ? { offer: given, alternative: givenAlt } : null);
  const [alt, setAlt] = useState(false);
  const [phase, setPhase] = useState("ask"); // ask | on | testing | tested | no
  const [rule, setRule] = useState(null);
  const [missionId, setMissionId] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const seen = useRef(false);
  const status = useRef(null);

  useEffect(() => {
    if (given || !app) return undefined;
    let live = true;
    get("/routine-templates/offer?app=" + encodeURIComponent(app)).then((d) => { if (live) setData(d); }).catch(() => { if (live) setData({ offer: null }); });
    return () => { live = false; };
  }, [app, given]);
  // Shown after connecting: it counts as seen (the Bandeja may remind once if left unanswered).
  useEffect(() => {
    if (place !== "connect" || !data?.offer || seen.current) return;
    seen.current = true;
    post("/routine-offers/" + encodeURIComponent(data.offer.app), { state: "seen", templateId: data.offer.id }).catch(() => {});
  }, [data?.offer, place]);
  // After «Activar» or «Probar ahora», focus goes to the next thing to do (the outcome is announced above it).
  useEffect(() => { if (phase !== "ask") (status.current?.querySelector("a, button") || status.current)?.focus({ preventScroll: true }); }, [phase]);

  const o = alt && data?.alternative ? data.alternative : data?.offer;
  if (!o) return null;
  const bot = bots.find((b) => b.id === o.botId) || { id: o.botId, name: o.botName };
  const act = async (fn) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    try { await fn(); } catch (e) { setError(e.message || "No se pudo. Inténtalo otra vez."); } finally { setBusy(false); }
  };
  const activate = () => act(async () => {
    const made = await run(() => post(`/routine-templates/${encodeURIComponent(o.id)}/activate`, { app: o.app, tz: personTz() }));
    setRule(made);
    setPhase("on");
  });
  const test = () => act(async () => {
    const res = await post(`/automations/${encodeURIComponent(rule.id)}/test`, {});
    setMissionId(res?.missionId || null);
    setPhase("tested");
  });
  // «No, gracias»: never again for this app. «Ahora no» (the Bandeja's ×): this reminder ends.
  const decline = (state = "declined") => act(async () => {
    await post("/routine-offers/" + encodeURIComponent(o.app), { state, templateId: o.id });
    if (state === "dismissed") { onGone?.(); return; }
    setPhase("no");
  });
  const adjust = () => {
    // Opening the editor answers the offer: the Bandeja will not bring it back.
    post("/routine-offers/" + encodeURIComponent(o.app), { state: "dismissed", templateId: o.id }).catch(() => {});
    navigate(ajustarHref(o));
  };

  const H = `h${headingLevel}`;
  const headId = "ro-" + o.app;
  return (
    <section aria-labelledby={headId} className="ro-card" style={{ display: "flex", flexDirection: "column", gap: "12px", padding: "14px 16px", borderRadius: "var(--r-md)", border: line(), background: C.card }}>
      {phase === "no" ? (
        <p ref={status} tabIndex={-1} role="status" style={{ ...quiet, outline: "none" }}>
          {"Vale, no te lo vuelvo a proponer. Si cambias de idea, está en "}
          <a href="/trabajo/rutinas#ideas" onClick={(e) => { e.preventDefault(); navigate("/trabajo/rutinas#ideas"); }} style={{ color: C.accentInk, fontWeight: 600 }}>Rutinas › Ideas para tus apps</a>.
        </p>
      ) : (
        <>
          <div style={{ display: "flex", alignItems: "flex-start", gap: "12px" }}>
            <BotFace bot={bot} size={32} decorative />
            <span aria-live="polite" style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
              <H id={headId} style={{ margin: 0, fontSize: "var(--t-ui)", fontWeight: 600, lineHeight: 1.4, color: C.text, textWrap: "pretty" }}>
                {phase === "ask" ? o.ask : `${o.title}: activada`}
              </H>
              <span style={quiet}>{phase === "ask" ? offerLine(o) : null}
                {phase === "on" ? `${bot.name} empieza ${firstRun(rule?.nextRun) || "a su hora"}. Si quieres verlo ya, pruébala ahora.` : null}
                {phase === "tested" ? `${bot.name} está en ello. El resultado te llega ${o.output === "bandeja" ? "a tu Bandeja" : o.output === "chat" ? "a vuestro chat" : "a la sala"} en unos minutos.` : null}
              </span>
            </span>
            {place === "bandeja" && phase === "ask" ? (
              <button type="button" className="v4-ib" aria-label="Ahora no" title="Ahora no" disabled={busy} onClick={() => decline("dismissed")} style={{ flex: "none", marginTop: "-4px" }}><X size={16} aria-hidden="true" /></button>
            ) : null}
          </div>

          {phase === "ask" ? (
            <>
              <p style={{ ...quiet, display: "flex", alignItems: "flex-start", gap: "8px" }}>
                <Lock size={14} aria-hidden="true" style={{ flex: "none", marginTop: "3px" }} />
                <span>{`Lee ${o.appLabel || "la app"} solo para esta rutina${o.drafts ? " y deja borradores en tu cuenta" : ""}. Enviar, publicar, pagar o borrar te lo pregunta siempre.`}</span>
              </p>
              <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
                <button type="button" className={inDialog ? "u4-sec" : "u4-pri"} disabled={busy} onClick={activate} style={inDialog ? B.secondary : B.primary}>{busy ? "Activando…" : "Activar"}</button>
                <button type="button" className={inDialog ? "u4-ghost" : "u4-sec"} disabled={busy} onClick={adjust} style={inDialog ? B.ghost : B.secondary}>Ajustar</button>
                <button type="button" className="u4-ghost" disabled={busy} onClick={() => decline()} style={B.ghost}>No, gracias</button>
                {data.alternative ? (
                  <button type="button" className="u4-ghost" disabled={busy} onClick={() => setAlt(!alt)} style={{ ...B.ghost, marginLeft: "auto", color: C.accentInk }}>
                    {alt ? "Volver a la primera" : "Otra idea: " + data.alternative.title.toLowerCase()}
                  </button>
                ) : null}
              </div>
            </>
          ) : (
            <div ref={status} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
              {phase === "on" ? (
                <button type="button" className="u4-pri" disabled={busy} onClick={test} style={B.primary}><Play size={14} weight="fill" aria-hidden="true" />{busy ? "Lanzando…" : "Probar ahora"}</button>
              ) : null}
              {phase === "tested" && missionId ? (
                <a href={"/encargo/" + encodeURIComponent(missionId)} className="u4-sec" onClick={(e) => { e.preventDefault(); navigate("/encargo/" + encodeURIComponent(missionId)); }} style={B.secondary}>Ver cómo va<ArrowRight size={14} aria-hidden="true" /></a>
              ) : null}
              <a href={"/trabajo/rutinas?id=" + encodeURIComponent(rule?.id || "")} className="u4-ghost" onClick={(e) => { e.preventDefault(); navigate("/trabajo/rutinas?id=" + encodeURIComponent(rule?.id || "")); }} style={B.ghost}>
                <Check size={14} aria-hidden="true" />Ver en Rutinas
              </a>
            </div>
          )}
          {error ? <p role="alert" style={{ ...quiet, color: C.error }}>{error}</p> : null}
        </>
      )}
    </section>
  );
}

import BotFace from "../BotFace.jsx";
import { FileText } from "../Icon.js";
import WorkingDots from "./Dots.jsx";
import { findBot } from "./common.jsx";
import { threadLabel } from "../../lib/threadDigest.js";
import { time } from "../../lib/format.js";
import { C } from "../../lib/theme.js";

// The one line a thread leaves in the room (server/bot-threads.mjs, lib/threadDigest.js): the
// faces of who answered, «3 respuestas», the start of the final answer, up to two deliverables
// and, only when something in it waits for you, «Te necesita» in honey. One line of a fixed
// height whatever it says, so the room never moves when a thread changes state.

const one = { overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" };

/**
 * `info`: threadInfo(…); `onOpen`: opens the thread; `pressed`: the thread is open beside it;
 * `onOpenArtifact(id)`: a deliverable chip opens it.
 */
export default function ThreadDigest({ info, bots = [], onOpen, pressed = false, onOpenArtifact = null, align = "start" }) {
  if (!info || (!info.count && !info.working.length && !info.needs)) return null;
  const nameOf = (id) => findBot(bots, id)?.name || "Un bot";
  const faces = info.botIds.slice(0, 3);
  const state = info.needs
    ? <span className="td-need" style={{ flex: "none", height: "22px", display: "inline-flex", alignItems: "center", padding: "0 8px", borderRadius: "var(--r-pill)", background: C.honey, color: C.honeyInk, fontSize: "var(--t-caption)", fontWeight: 600 }}>{"Te necesita"}</span>
    : info.working.length
      ? <span style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: "6px", color: C.text3, fontSize: "var(--t-caption)" }}><WorkingDots />{info.working.length === 1 ? nameOf(info.working[0]) + " trabajando" : "trabajando"}</span>
      : null;
  return (
    // A box of one width (under your message too, on the right): what changes inside never moves where it starts.
    <div data-thread-digest="" style={{ alignSelf: align === "end" ? "flex-end" : "flex-start", width: align === "end" ? "420px" : "min(600px, 100%)", maxWidth: "100%", minWidth: 0, display: "flex", alignItems: "center", gap: "6px", height: "34px", marginTop: "2px" }}>
      <button type="button" className="td-line rm-focus" onClick={onOpen} aria-pressed={pressed ? "true" : "false"} aria-label={threadLabel(info, nameOf)}
        style={{ minWidth: 0, maxWidth: "100%", flex: info.preview ? "1 1 auto" : "0 1 auto", height: "34px", display: "flex", alignItems: "center", gap: "8px", padding: "0 10px 0 4px", border: "1px solid " + (pressed ? C.line : "transparent"), borderRadius: "var(--r-sm)", background: pressed ? C.chip : "transparent", cursor: "pointer", color: C.text3, fontSize: "var(--t-meta)", textAlign: "left" }}>
        {/* The state sits before the preview: when the work ends it goes and the answer takes its place. */}
        <span aria-hidden="true" style={{ flex: "none", display: "flex" }}>
          {faces.map((id, i) => <span key={id} style={{ marginLeft: i ? "-5px" : 0, display: "grid", borderRadius: "var(--r-xs)", boxShadow: "0 0 0 2px var(--c-app)" }}><BotFace bot={findBot(bots, id)} size={20} state={info.working.includes(id) ? "work" : info.needs ? "wait" : "rest"} decorative /></span>)}
        </span>
        <strong style={{ flex: "none", fontWeight: 600, color: C.accentInk, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" }}>{info.count === 1 ? "1 respuesta" : info.count ? `${info.count} respuestas` : "Respondiendo"}</strong>
        {state}
        {/* The answer keeps a floor of its own: the deliverable chip gives way first. */}
        {info.preview ? <span style={{ ...one, minWidth: "14ch", flex: "1 1 14ch", color: C.text3 }}>{nameOf(info.previewBot) + ": " + info.preview}</span>
          : info.lastAt ? <span style={{ flex: "none", color: C.text3, fontVariantNumeric: "tabular-nums" }}>{"última a las " + time(info.lastAt)}</span> : null}
      </button>
      {/* One deliverable on the line (the rest are in the thread), «+1» when there are more. */}
      {info.deliverables.slice(0, 1).map((d) => (
        <button key={d.id} type="button" className="td-chip rm-focus r-hide-phone" onClick={() => onOpenArtifact?.(d.id)} disabled={!onOpenArtifact} title={info.deliverables.map((x) => x.title).join(", ")}
          aria-label={"Abrir " + d.title + (info.deliverables.length > 1 ? ` y ${info.deliverables.length - 1} más en el hilo` : "")}
          style={{ flex: "0 1 auto", minWidth: "34px", maxWidth: "170px", height: "28px", display: "inline-flex", alignItems: "center", gap: "6px", padding: "0 10px", border: "1px solid " + C.line, borderRadius: "var(--r-sm)", background: C.card, color: C.text2, fontSize: "var(--t-caption)", cursor: onOpenArtifact ? "pointer" : "default" }}>
          <FileText size={14} aria-hidden="true" style={{ flex: "none" }} /><span style={one}>{d.title}</span>
          {info.deliverables.length > 1 ? <span aria-hidden="true" style={{ flex: "none", color: C.text3, fontVariantNumeric: "tabular-nums" }}>{"+" + (info.deliverables.length - 1)}</span> : null}
        </button>
      ))}
    </div>
  );
}

import { useEffect, useMemo, useRef, useState } from "react";
import { PaperPlaneRight, X } from "../Icon.js";
import { post } from "../../lib/api.js";
import { useThread } from "../../lib/peers.js";
import { flash } from "../../lib/reveal.js";
import { isHidden } from "../../lib/undoToast.js";
import { itemType } from "../../lib/roomView.js";
import { RoomMessages } from "./RoomParts.jsx";
import PeopleMessage from "../v2/people/PeopleMessage.jsx";
import PeopleComposer from "../v2/people/PeopleComposer.jsx";
import { C } from "../../lib/theme.js";

// A message's thread in a room, private or with people (?hilo=<id>, server/bot-threads.mjs):
// the message, then everything that hangs from it in order — what your bots said and did while
// answering it (plan, progress, questions, deliverables, the synthesis), drawn as in the room,
// and what other people replied (a room with people). Its box writes in the thread. The room's
// own thread of people (components/v2/people/ThreadPanel.jsx) stays for direct messages.

const NARROW = "(max-width: 1180px)";
function useNarrow() {
  const [narrow, setNarrow] = useState(() => typeof matchMedia === "function" && matchMedia(NARROW).matches);
  useEffect(() => {
    if (typeof matchMedia !== "function") return undefined;
    const mq = matchMedia(NARROW);
    const on = () => setNarrow(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return narrow;
}

/**
 * `rootId`: the id the room shows the message by (a sala row or a message of the people);
 * `rows`, `steps`, `approvals`, `artifacts`: the room's; `shareId`: its conversation with people
 * (null: private); `roomId`: where to write; `people`: what a people row needs to be drawn.
 */
export default function RoomThread({ roomId, rootId, rows, steps = [], approvals = [], artifacts = [], bots, mission, shareId = null, title = "sala", revealId = null, people = null, composer = null, onOpenArtifact, onClose, onSent }) {
  const narrow = useNarrow();
  const list = useRef(null);
  const root = useMemo(() => rows.find((m) => m.id === rootId || m.peerId === rootId) || null, [rows, rootId]);
  // The people's side of the thread travels by the message's peer id.
  const peerRoot = shareId ? (root && itemType(root) === "peer" ? root.id : root?.peerId || (root ? null : rootId)) : null;
  const peer = useThread(peerRoot ? shareId : null, peerRoot);
  const shownRoot = root || (peer.root ? { ...peer.root, engine: "peer" } : null);
  const anchor = shownRoot?.id || rootId;
  // What hangs from it: rows of the sala (drawn as in the room), and replies of the people that
  // are not a copy of one of those rows (your bot's answer travelled: its sala row is the body).
  const replies = useMemo(() => {
    const mine = rows.filter((m) => m.replyTo && (m.replyTo === anchor || m.replyTo === rootId) && !isHidden("peermsg:" + m.id)).map((m) => ({ ...m, replyTo: null }));
    const copies = new Set(rows.flatMap((m) => [m.peerId, m.peer?.id, ...(m.partIds || [])]).filter(Boolean));
    const theirs = (peer.messages || []).filter((m) => !copies.has(m.id) && !isHidden("peermsg:" + m.id)).map((m) => ({ ...m, engine: "peer" }));
    return [...mine, ...theirs].sort((a, b) => String(a.at || "").localeCompare(String(b.at || "")));
  }, [rows, anchor, rootId, peer.messages]);
  const threadSteps = useMemo(() => steps.filter((s) => s.replyTo === anchor || s.replyTo === rootId).map((s) => ({ ...s, replyTo: null })), [steps, anchor, rootId]);
  const said = replies.filter((m) => !["progress", "activity"].includes(m.kind) && m.role !== "system").length;

  // The Bandeja's line of this thread is read now (server/inbox.mjs).
  useEffect(() => { if (roomId && rootId) post("/inbox/read", { room: roomId, thread: rootId }).catch(() => {}); }, [roomId, rootId, said]);
  // New replies keep the end in view; a reply you jumped to is centred and lit once.
  useEffect(() => { const el = list.current; if (el && !revealId) el.scrollTop = el.scrollHeight; }, [said, revealId]);
  useEffect(() => {
    if (!revealId) return;
    const el = list.current?.querySelector(`[data-message-id="${CSS.escape(revealId)}"]`);
    if (el) { el.scrollIntoView({ block: "center" }); flash(el); }
  }, [revealId, replies.length]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.activeElement?.matches?.("textarea:not(:placeholder-shown)")) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const foreign = (m) => itemType(m) === "peer";
  const renderForeign = (m, { continued }) => people
    ? <PeopleMessage key={m.id} m={m} dm={false} botOf={people.botOf} shared={people.shared} inThread continued={continued} onReact={peer.react} onRetry={peer.retry} onEdit={peer.edit} onDelete={people.onDelete} onError={people.onError} />
    : null;
  const send = async (text, mentions = [], who = []) => {
    const body = { text, thread: shownRoot?.engine === "peer" ? shownRoot.id : anchor, ...(mentions.length ? { mentions } : {}), ...(who.length ? { people: who } : {}) };
    await post(`/rooms/${encodeURIComponent(roomId)}/messages`, body);
    onSent?.();
    if (peerRoot) await peer.load();
  };

  return (
    <aside aria-label="Hilo" className="r-overlay rt-panel" style={{ flex: "none", width: narrow ? "min(460px, 100%)" : "clamp(360px, 36vw, 480px)", height: "100%", display: "flex", flexDirection: "column", background: C.sunken, borderLeft: "1px solid " + C.line, animation: narrow ? "sheet .35s cubic-bezier(.2,.8,.2,1)" : "fade .2s ease-out", ...(narrow ? { position: "absolute", top: 0, right: 0, bottom: 0, zIndex: 30, boxShadow: "var(--c-shadow-pop)" } : {}) }}>
      <header style={{ flex: "none", display: "flex", alignItems: "center", gap: "12px", padding: "16px 16px 12px 20px", borderBottom: "1px solid " + C.line }}>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
          <h2 style={{ margin: 0, font: "600 var(--t-lead)/1.2 'Geist', sans-serif" }}>{"Hilo"}</h2>
          <span style={{ fontSize: "var(--t-meta)", color: C.text3, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{"#" + title + (shareId ? " · solo avisa a quien está en él" : "")}</span>
        </span>
        <button type="button" className="v4-ib" aria-label="Cerrar el hilo" title="Cerrar el hilo (Esc)" onClick={onClose}><X size={18} aria-hidden="true" /></button>
      </header>
      <div ref={list} role="log" aria-label="Mensajes del hilo" style={{ flex: 1, minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "12px 16px 16px", display: "flex", flexDirection: "column", gap: "2px" }}>
        {!shownRoot && !peer.loading ? <p style={{ margin: "20px 4px", fontSize: "var(--t-body)", color: C.text3 }}>{"Este mensaje ya no está."}</p> : null}
        {shownRoot ? <RoomMessages mission={mission} messages={[{ ...shownRoot, replyTo: null }]} bots={bots} approvals={approvals} artifacts={artifacts} steps={[]} thread={[]} showThread={false} days={false} onOpenArtifact={onOpenArtifact} foreign={foreign} renderForeign={renderForeign} /> : null}
        {shownRoot ? (
          <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "6px 4px", fontSize: "var(--t-meta)", color: C.text3 }}>
            <span>{said === 0 ? (threadSteps.length ? "Respondiendo…" : "Aún sin respuestas") : said === 1 ? "1 respuesta" : said + " respuestas"}</span>
            <span style={{ flex: 1, height: "1px", background: C.line }} />
          </div>
        ) : null}
        {replies.length || threadSteps.length ? <RoomMessages mission={mission} messages={replies} bots={bots} approvals={approvals} artifacts={artifacts} steps={threadSteps} thread={[]} showThread={false} days={false} onOpenArtifact={onOpenArtifact} foreign={foreign} renderForeign={renderForeign} /> : null}
      </div>
      <div style={{ flex: "none", padding: "8px 14px 16px" }}>
        {shareId && composer
          ? <PeopleComposer {...composer} compact resetKey={rootId} placeholder="Responde en el hilo…" onSend={send} onError={people?.onError} />
          : <PlainBox onSend={(text) => send(text)} resetKey={rootId} />}
      </div>
    </aside>
  );
}

/** The box of a private room's thread: what you write stays in it and does not interrupt the room. */
function PlainBox({ onSend, resetKey }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  useEffect(() => { setText(""); setError(null); }, [resetKey]);
  const submit = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    setBusy(true);
    setError(null);
    try { await onSend(body); setText(""); } catch (err) { setError(err.message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
      <label className="c-ring" style={{ display: "flex", alignItems: "flex-end", gap: "8px", padding: "6px 6px 6px 12px", background: C.card, border: "1px solid " + C.lineStrong, borderRadius: "var(--r-md)" }}>
        <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Responder en el hilo"}</span>
        <textarea className="c-bare" rows="2" value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) submit(e); }} placeholder="Responde en el hilo… · @Nombre para pedírselo a un bot" enterKeyHint="send"
          style={{ flex: 1, minWidth: 0, resize: "none", border: 0, background: "transparent", fontSize: "var(--t-ui)", lineHeight: 1.5, padding: "4px 0", color: C.text }} />
        <button type="submit" aria-label="Responder" disabled={busy || !text.trim()} style={{ width: "36px", height: "36px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-md)", background: text.trim() ? C.btn : C.chip, color: text.trim() ? C.btnText : C.text4, cursor: text.trim() ? "pointer" : "default" }}>
          <PaperPlaneRight size={18} weight="fill" aria-hidden="true" />
        </button>
      </label>
      {error ? <p role="alert" style={{ margin: 0, fontSize: "var(--t-meta)", color: C.error }}>{error}</p> : <span style={{ fontSize: "var(--t-caption)", color: C.text3 }}>{"Se queda en este hilo; no interrumpe la sala."}</span>}
    </form>
  );
}

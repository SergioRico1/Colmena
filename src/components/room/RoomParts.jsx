import { useCallback, useContext, useEffect, useRef, useState } from "react";
import BotFace from "../BotFace.jsx";
import { useWarmOnType } from "../../lib/warm.js";
import { ArrowDown, ArrowRight, ArrowUp, Ban, Brain, CircleAlert, CirclePause, Copy, Ellipsis, FileText, GitBranch, LoaderCircle, Sparkles, Check, Checks, ChevronDown, Hourglass, MessageSquareReply, Pause, PenLine, Play, Plus, Quote, RotateCcw, Undo2, Wrench, X } from "../Icon.js";
import { InteractiveContext } from "./Interactive.jsx";
import { MenuButton, useContextMenu } from "../Menu.js";
import { menuGroups } from "../../lib/menu.js";
import { freshness, scrollBehavior } from "../../lib/motion.js";
import { ReactTools, ReactionRow, useReactions } from "./Reactions.jsx";
import { useFileDrop, dropOverlay } from "../../lib/useFileDrop.js";
import { post, patch, pickFiles } from "../../lib/api.js";
import { failSent, showSent, unshowSent, useAction, useStore } from "../../lib/store.jsx";
import { useLiveSelector, useLiveStepIds, useLiveText } from "../../lib/liveStore.js";
import { useDraft, useInputHistory } from "../../lib/composer.js";
import { leaveComposer } from "../../lib/messageKeys.js";
import { botsAlt } from "../../lib/alt.js";
import LiveMarkdown, { markLive, wasLive } from "./LiveMarkdown.jsx";
import { usePhrase, useSlowPhase, verbLabel } from "./working.js";
import SecretPrompt, { SecretLine } from "./SecretPrompt.jsx";
import InlineApprovals from "./InlineApprovals.jsx";
import Sources from "./Sources.jsx";
import { asQuote, quoteInto, UserText } from "./SelectionPopup.jsx";
import { usePanelWidth } from "../../lib/usePanelWidth.jsx";
import { ago, roomUrl, time } from "../../lib/format.js";
import { navigate } from "../../lib/router.jsx";
import { BotAvatar, UserAvatar, FileChip, ErrorLine, Dots, MentionText, NoteLink, dayLabel, findBot, copyText } from "./common.jsx";
import PastedCard from "./PastedCard.jsx";
import Markdown, { plain } from "./Markdown.jsx";
import QuestionCard from "./QuestionCard.jsx";
import DeliverableCard from "./DeliverableCard.jsx";
import ActivityLog, { PLUMBING } from "./ActivityLog.jsx";
import PlusMenu, { chosenChips, turnBody } from "../v2/chat/PlusMenu.jsx";
import Receipt from "../v2/chat/Receipt.jsx";
import { receiptKey, receiptOf } from "../../lib/receipts.js";
import { MentionMirror, MentionPill, findMentions } from "../v2/MentionPill.jsx";
import WorkingDots from "./Dots.jsx";
import { RefChips, useMentions } from "./Mentions.jsx";
import { FormatBar, FormatToggle, useFormatBar } from "./FormatBar.jsx";
import { CommandList, plusItems, roomCommandMatches, runRoomCommand, usePlusWhere } from "./RoomPlus.jsx";
import { askBotAbout, dragMessage } from "../../chat/askBot.js";
import { ACTIVE_STEP, BLOCKED_STEP, DONE_STEP } from "./useRoom.js";
import { ListenButton, MicButton, appendDictation } from "../interaction/Voice.jsx";
import UndoChanges from "../v2/chat/UndoChanges.jsx";
import ChangedFiles, { TurnFileLinks } from "../v2/chat/ChangedFiles.jsx";
import { workFileUrl } from "../../lib/dragOut.js";
import ChatBlock from "../blocks/ChatBlock.jsx";
import { AuthorAvatar, AuthorHead } from "./Author.jsx";
import ThreadDigest from "./ThreadDigest.jsx";
import { threadInfo } from "../../lib/threadDigest.js";
import { AddressChip, EmojiButton } from "./ComposerBits.jsx";
import { Bot, Eye, PaperPlaneRight, Paperclip } from "../Icon.js";
import { authorOf, continues, mentionTargets, requestHint } from "../../lib/roomView.js";
import { listNames } from "../../lib/identity.js";
import { CANVAS_EVENT, regionText } from "../../lib/canvasRef.js";
import { roleVerb } from "../../lib/liveRoom.js";
import { ClashTalk, HandoffTalk } from "./BotTalk.jsx";
import { BoundingBox } from "../Icon.js";

// Pieces shared by Sala (design/Sala.dc.html) and En directo (design/EnVivo.dc.html).


/* ───────────── header ───────────── */

export function coordinatorName(bots) {
  return findBot(bots, "atlas")?.name || "Atlas";
}

/* ───────────── «Lo que te bloquea, siempre arriba» ───────────── */

/**
 * «Nora lleva 3 min sin avanzar»: a working room that has gone quiet (server mission.quiet)
 * offers to retry from the last saved step or to pause, instead of an endless «pensando».
 */
export function StuckBand({ mission, bots }) {
  const [now, setNow] = useState(() => Date.now());
  const { act, busy, error } = useAction();
  const quiet = mission?.quiet;
  useEffect(() => {
    if (!quiet) return undefined;
    const t = setInterval(() => setNow(Date.now()), 15000);
    return () => clearInterval(t);
  }, [quiet]);
  if (!quiet || !["running", "planning", "queued"].includes(mission.status)) return null;
  const bot = quiet.botId ? findBot(bots, quiet.botId) : null;
  const minutes = Math.max(2, Math.round((now - Date.parse(quiet.since)) / 60000));
  const doing = quiet.verb ? quiet.verb + (quiet.detail ? " · " + quiet.detail : "") : null;
  const control = (action) => act(() => post(`/missions/${mission.id}/control`, { action }));
  const btn = { display: "inline-flex", alignItems: "center", gap: "6px", height: "34px", padding: "0 12px", borderRadius: "var(--r-sm)", cursor: "pointer", fontWeight: "600", fontSize: "var(--t-meta)" };
  return (
    <div role="status" className="c-band" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", padding: "10px clamp(16px, 3vw, 28px)", background: "var(--c-sunken)", borderBottom: "1px solid var(--c-line)", fontSize: "var(--t-ui)" }}>
      {bot?.id === "atlas" ? <BotAvatar bot={bot} size={26} mood="plano" /> : <Hourglass size={18} strokeWidth={2.2} aria-hidden="true" style={{ flex: "none", color: "var(--c-text-2)" }} />}
      <span style={{ flex: "1 1 280px" }}>
        <strong>{(bot ? bot.name : "El equipo") + " lleva " + minutes + " min sin avanzar."}</strong>
        {" " + (doing ? "Lo último: " + doing + ". " : "") + "Puede ser una web lenta o que se haya atascado."}
        {error ? <span style={{ color: "var(--c-error)" }}>{" " + error}</span> : null}
      </span>
      <button type="button" className="rm-focus" disabled={busy} onClick={() => control("retry")} style={{ ...btn, background: "var(--c-btn)", color: "var(--c-btn-text)", border: "0" }}>
        <RotateCcw size={14} strokeWidth={2.4} aria-hidden="true" />Reintentar
      </button>
      <button type="button" className="rm-focus" disabled={busy} onClick={() => control("pause")} style={{ ...btn, background: "transparent", color: "var(--c-text)", border: "1px solid var(--c-line)" }}>
        <Pause size={14} strokeWidth={2.4} aria-hidden="true" />Pausar
      </button>
    </div>
  );
}

export function BlockerBand({ mission, pending, bots }) {
  const debate = mission?.mode === "debate" && mission?.status === "awaiting_choice";
  // Questions block the team first, then the plan; sends and permissions after.
  const rank = (a) => ({ question: 0, plan: 1 })[a.kind] ?? 2;
  const first = [...pending].sort((a, b) => rank(a) - rank(b))[0];
  if (!first && !debate) return null;
  // A decision of the room (the debate's choice, the room's plan) is the room's, not a bot's
  // (server/waiting.mjs): «La sala te espera», with «#» instead of a bot's face.
  const roomLevel = !first || first.kind === "plan";
  const bot = roomLevel ? null : findBot(bots, first.botId || "atlas");
  let text;
  let href;
  let scrollTo = null;
  if (first) {
    text = first.kind === "question" ? first.summary || first.title : first.title || first.summary;
    if (first.kind === "question") scrollTo = "pregunta";
    else if (first.kind === "plan") scrollTo = "plan";
    else if (["permission", "write", "memory", "secret"].includes(first.kind) && !first.redLine) scrollTo = (first.kind === "secret" ? "clave-" : "aprobacion-") + first.id;
    href = scrollTo ? `#${scrollTo}` : `/revisar/${encodeURIComponent(first.id)}`;
  } else {
    text = "elige entre las propuestas del debate.";
    href = `/debate/${mission.id}`;
  }
  const more = pending.length > 1 ? ` · ${pending.length - 1} más en Hoy` : "";
  const onClick = scrollTo
    ? (e) => {
        const target = document.getElementById(scrollTo);
        if (!target) return;
        e.preventDefault();
        target.scrollIntoView({ behavior: scrollBehavior(), block: "center" });
        target.querySelector("input, button")?.focus({ preventScroll: true });
      }
    : undefined;
  return (
    <a href={href} onClick={onClick} className="c-band" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "10px 14px", padding: "10px clamp(16px, 3vw, 28px)", background: "var(--c-honey-soft)", borderBottom: "1px solid var(--c-honey-ring)", fontSize: "var(--t-ui)" }}>
      {bot ? <BotAvatar bot={bot} size={22} mood="duda" /> : <span aria-hidden="true" style={{ flex: "none", width: "22px", height: "22px", display: "grid", placeItems: "center", borderRadius: "var(--r-sm)", background: "var(--c-card)", fontSize: "var(--t-meta)", fontWeight: 700, color: "var(--c-text)" }}>{"#"}</span>}
      <span style={{ flex: "1 1 280px" }}>
        <strong>{bot ? `${bot.name} te espera:` : "La sala te espera:"}</strong>
        {" " + (text || "") + more}
      </span>
      {/* The one action of this decision in the room (the header no longer repeats it). */}
      <span style={{ display: "flex", alignItems: "center", height: "34px", padding: "0 16px", background: "var(--c-btn)", color: "var(--c-btn-text)", borderRadius: "var(--r-pill)", fontWeight: "600", fontSize: "var(--t-meta)" }}>{!first ? "Elegir propuesta" : first.kind === "plan" ? "Revisar el plan" : first.kind === "question" ? "Responder" : "Revisar"}</span>
    </a>
  );
}

/* ───────────── messages ───────────── */

/** «para Tomás y Nora» from a message's `to` (bot ids; «user» is you). */
function toLabel(to, bots) {
  const list = (Array.isArray(to) ? to : to ? [to] : []).map((id) => (id === "user" ? "ti" : findBot(bots, id)?.name)).filter(Boolean);
  return list.length ? list.join(" y ") : null;
}

// Colmena 2.0 (design/V2Sala.dc.html): «Atlas · para Marta · 09:06»; no «BOT» labels.
// The header itself is AuthorHead (Author.jsx): the same for a person and for a bot everywhere.

/** How a row of the sala travelled to the people of a shared room: «Enviando…», «Visto por …». */
function TravelLine({ peer }) {
  if (!peer) return null;
  const style = { fontSize: "var(--t-meta)", lineHeight: "1.3", color: "var(--c-text-3)" };
  if (peer.deleted) return <span style={style}>{"Borrado para todos"}</span>;
  if (peer.status === "sending") return <span role="status" style={style}>{"Enviando…"}</span>;
  if (peer.status === "failed") return <span role="alert" style={{ ...style, color: "var(--c-error)" }}>{"No ha salido hacia los demás. Colmena lo reintenta sola."}</span>;
  if (peer.seenBy?.length) return <span style={style}>{"Visto por " + listNames(peer.seenBy)}</span>;
  return null;
}

/**
 * Slack-style hover toolbar: shown when the pointer (or keyboard focus) is on the message. The
 * one-click things are buttons; the rest is behind «…» (`menu`: entries for components/Menu.js),
 * the same menu a right-click on the message opens.
 */
function Actions({ children, menu = null }) {
  const [open, setOpen] = useState(false);
  const entries = menu ? menu(false) : null;
  return (
    <span className={"msg-actions" + (open ? " is-open" : "")} role="toolbar" aria-label="Acciones del mensaje">
      {children}
      {entries && menuGroups(entries).length ? (
        <MenuButton label="Más acciones" menuLabel="Acciones del mensaje" items={entries} onOpenChange={(v) => setOpen(!!v)} className="rm-focus"
          style={{ width: "30px", height: "30px", display: "grid", placeItems: "center", background: "transparent", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", color: "var(--c-text-2)" }}>
          <Ellipsis size={16} aria-hidden="true" />
        </MenuButton>
      ) : null}
    </span>
  );
}

/** The right-click of a message: its full menu, unless text in it is selected (then «Copiar»). */
function useMessageContext(menu) {
  return useContextMenu((e) => {
    if (!menu) return null;
    const s = window.getSelection?.();
    if (s && !s.isCollapsed && e.currentTarget.contains(s.anchorNode)) return null;
    return { label: "Mensaje", items: menu(true) };
  });
}

/**
 * What can be done with a message of the room, beyond its toolbar: copy or quote its text,
 * duplicate the room from here. `full` (the right-click) adds what the toolbar shows.
 */
function messageMenu({ message, onReply = null, fork = null, where = null, author = "" }) {
  const text = message?.text ? plain(message.text).trim() : "";
  const later = message?.optimistic || !message?.id ? [] : plusItems(where, { id: message.id, text, author });
  return (full) => [
    { group: null, items: [
      full && onReply ? { label: "Responder en un hilo", icon: MessageSquareReply, onSelect: onReply } : null,
      text ? { label: "Copiar el texto", icon: Copy, onSelect: () => copyText(text) } : null,
      text && message.missionId ? { label: "Citar en tu mensaje", icon: Quote, onSelect: () => quoteInto(message.missionId, text) } : null,
      // Handed to one of your bots (room/RoomLive.jsx › AskBotHere); also by dragging the face onto it.
      text && !message.optimistic ? { label: "Pedírselo a un bot…", icon: Bot, onSelect: () => askBotAbout(null, { id: message.id, text }) } : null,
    ] },
    later.length ? { group: null, items: later } : null,
    fork ? { label: "Duplicar desde aquí", icon: GitBranch, hint: "Una sala nueva con la conversación hasta este mensaje", onSelect: fork } : null,
  ];
}

/** A row in the conversation (design/v4 › .msg): a 32 px face, the name line and the text; a
 *  hover highlight; a continued message (same author, minutes later) has no avatar or header,
 *  only its time in the gutter on hover. */
function MessageRow({ id, messageId = null, avatar, continued, at, padding, children, actions, menu = null, entering = false, sending = false, live = false, drag = null }) {
  const ctx = useMessageContext(menu);
  return (
    <div id={id} data-message-id={messageId || undefined} data-live-turn={live ? "" : undefined} onContextMenu={ctx.onContextMenu} className={"msg-row v4-row" + (continued ? " is-continued" : "") + (entering ? " c-enter" : "")} aria-busy={sending ? "true" : undefined} style={{ ...(padding ? { padding } : null), opacity: sending ? 0.65 : 1, transition: "opacity .2s ease" }}>
      {continued ? <span className="msg-gutter-time" aria-hidden="true">{at ? time(at) : ""}</span> : drag ? <span draggable onDragStart={(e) => dragMessage(e, drag)} title="Arrastra a un bot de la barra lateral para pedírselo" style={{ cursor: "grab", display: "grid" }}>{avatar}</span> : avatar}
      <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>{children}</div>
      {actions ? <Actions menu={menu}>{actions}</Actions> : null}
      {ctx.menu}
    </div>
  );
}

/**
 * Your own message (design/v4 › .mine): on the right, in the soft «mine» bubble, with its time
 * and how far it got under it: «Enviando…», a tick when it is out, two and «Visto» once read.
 */
function MineRow({ messageId = null, continued, at, children, under = null, actions, menu = null, entering = false, sending = false, seen = null, status = null, failed = false }) {
  const ctx = useMessageContext(menu);
  return (
    <div data-message-id={messageId || undefined} onContextMenu={ctx.onContextMenu} className={"msg-row v4-mine" + (continued ? " is-continued" : "") + (entering ? " c-enter" : "")} aria-busy={sending ? "true" : undefined} style={{ opacity: sending ? 0.75 : 1, transition: "opacity .2s ease", background: "transparent" }}>
      <div className="v4-bubble">{children}</div>
      {failed ? null : (
        <span className="v4-mine-meta">
          {at ? <time dateTime={at}>{time(at)}</time> : null}
          {sending ? <span>{"Enviando…"}</span> : status ? status : seen ? <><Checks size={15} aria-hidden="true" /><span>{seen}</span></> : at ? <Check size={14} aria-label="Enviado" /> : null}
        </span>
      )}
      {under ? <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: "6px", marginTop: "6px", maxWidth: "min(62%, 560px)" }}>{under}</div> : null}
      {actions ? <Actions menu={menu}>{actions}</Actions> : null}
      {ctx.menu}
    </div>
  );
}

const REPLY_ICON = <MessageSquareReply size={16} strokeWidth={2} aria-hidden="true" />;

/** «Responder en un hilo» (Slack-style): opens the message's thread on the right. */
function ReplyButton({ onClick }) {
  if (!onClick) return null;
  return (
    <button type="button" className="rm-focus" onClick={onClick} aria-label="Responder en un hilo" title="Responder en un hilo"
      style={{ width: "30px", height: "30px", display: "grid", placeItems: "center", background: "transparent", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", color: "var(--c-text-2)" }}>
      {REPLY_ICON}
    </button>
  );
}

/** «Duplicar desde aquí»: a new room with the conversation up to this message (the original stays as it is). Null when it cannot. */
function useFork(message) {
  const { run } = useStore();
  const busy = useRef(false);
  if (!message?.missionId || !message.id || message.optimistic || message.failed) return null;
  return async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const copy = await run(() => post("/missions/" + encodeURIComponent(message.missionId) + "/fork", { messageId: message.id }));
      navigate(roomUrl(copy));
    } catch {
      busy.current = false;
    }
  };
}

/**
 * «3 respuestas · 10:42» under a message that has a thread; with `thread` (lib/threadDigest.js)
 * the thread's one line: who answered, a preview, deliverables and «Te necesita».
 */
function RepliesLink({ replies, thread = null, bots, onOpen, pressed, onOpenArtifact = null, align = "start" }) {
  if (thread) return <ThreadDigest info={thread} bots={bots} onOpen={onOpen} pressed={pressed} onOpenArtifact={onOpenArtifact} align={align} />;
  if (!replies?.length) return null;
  const last = replies[replies.length - 1];
  const who = [...new Set(replies.map((r) => (r.role === "user" ? "user" : r.botId || "atlas")))].slice(0, 3);
  return (
    <button type="button" className="rm-focus" onClick={onOpen} aria-pressed={pressed ? "true" : "false"}
      style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "8px", minHeight: "32px", padding: "2px 10px 2px 4px", background: pressed ? "var(--c-chip)" : "transparent", border: "1px solid " + (pressed ? "var(--c-line)" : "transparent"), borderRadius: "var(--r-md)", cursor: "pointer", fontSize: "var(--t-meta)" }}>
      <span style={{ display: "flex" }}>{who.map((w) => (w === "user" ? <UserAvatar key="u" size={22} /> : <BotAvatar key={w} bot={findBot(bots, w)} size={22} />))}</span>
      <strong style={{ color: "var(--c-accent-ink)" }}>{replies.length === 1 ? "1 respuesta" : replies.length + " respuestas"}</strong>
      {last?.at ? <span style={{ color: "var(--c-text-3)" }}>{"última a las " + time(last.at)}</span> : null}
    </button>
  );
}

export function DaySeparator({ label }) {
  return (
    <div role="separator" aria-label={label} style={{ display: "flex", alignItems: "center", gap: "12px", margin: "12px 0 6px", fontSize: "var(--t-caption)", fontWeight: "600", color: "var(--c-text-3)" }}>
      <span aria-hidden="true" style={{ flex: "1", height: "1px", background: "var(--c-line)" }} />
      <span aria-hidden="true">{label}</span>
      <span aria-hidden="true" style={{ flex: "1", height: "1px", background: "var(--c-line)" }} />
    </div>
  );
}

/** Reintentar / Descartar for a message of yours that did not reach the room. */
function useResend(message) {
  const path = "/missions/" + message.missionId;
  return {
    retry: async () => {
      unshowSent(path, message.id);
      const temp = showSent(path, message.text);
      try {
        await post(path + "/messages", { text: message.text });
      } catch (error) {
        failSent(path, temp, error.message);
      }
    },
    discard: () => unshowSent(path, message.id),
  };
}

/** «No se envió · Reintentar · Descartar» under a message that did not reach the room. */
export function FailedLine({ error, onRetry, onDiscard }) {
  return (
    <span role="alert" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px 10px", fontSize: "var(--t-meta)", color: "var(--c-error)" }}>
      <CircleAlert size={14} strokeWidth={2.4} aria-hidden="true" style={{ flex: "none" }} />
      <strong>{"No se envió"}</strong>
      <span style={{ color: "var(--c-text-2)" }}>{error}</span>
      <button type="button" className="rm-focus" onClick={onRetry} style={{ display: "inline-flex", alignItems: "center", gap: "4px", height: "26px", padding: "0 8px", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-caption)", fontWeight: "600" }}>
        <RotateCcw size={12} strokeWidth={2.4} aria-hidden="true" />Reintentar
      </button>
      <button type="button" className="rm-focus" onClick={onDiscard} style={{ height: "26px", padding: "0 8px", background: "transparent", border: "1px solid var(--c-line)", borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-caption)", fontWeight: "600", color: "var(--c-text)" }}>Descartar</button>
    </span>
  );
}

/**
 * «Para Nora · elegido por el contexto» under a message of yours that named nobody: who the
 * room's router gave it to (server/router.mjs), with the reason on hover; «Eligiendo quién
 * responde…» while it decides.
 */
function RoutedLine({ message, bots }) {
  const style = { fontSize: "var(--t-meta)", lineHeight: "1.3", color: "var(--c-text-3)" };
  if (message.routing) return <span role="status" style={style}>{"Eligiendo quién responde…"}</span>;
  const routed = message.routed;
  const who = toLabel(routed?.to, bots);
  if (!who) return null;
  const atlas = routed.to[0] === "atlas";
  const how = routed.by === "modelo" ? "elegido por el contexto" : routed.by === "regla" ? (atlas ? "él lo reparte" : "por la conversación") : "él decide quién lo hace";
  return <span title={routed.why || undefined} style={style}>{`Para ${who} · ${how}`}</span>;
}

export function UserMessage({ message, padding = null, replies = null, thread = null, onOpenArtifact = null, bots = [], onReply = null, repliesOpen = false, continued = false, entering = false, receipt = null, seen = false }) {
  const [reactions, react] = useReactions(message);
  const resend = useResend(message);
  // In a room with people a row of the sala can be someone else's words: their round avatar and
  // name, and plain text (never Markdown: it came from another computer).
  const author = authorOf(message, bots);
  const mine = author.kind !== "person" || author.you;
  const fork = useFork(mine ? message : null);
  const actions = <><ReactTools list={reactions} toggle={react} /><ReplyButton onClick={onReply} /></>;
  const where = usePlusWhere();
  const menu = message.optimistic ? null : messageMenu({ message, onReply, fork, where, author: author.name });
  if (mine) {
    // Yours: on the right, in the bubble; how far it got under it (people: «Visto por …»).
    const peerSeen = message.peer?.seenBy?.length ? "Visto por " + listNames(message.peer.seenBy) : null;
    // A bot's 👀 (it is on it: server/reactions.mjs ACK_LOOKING) comes and goes with its work: it is
    // said in the line under the bubble, with the receipt, never as a row of reactions that would
    // appear and disappear (and move the room).
    const botLook = (r) => r.emoji === "👀" && bots.some((b) => b.id === r.by);
    const looking = reactions.filter(botLook).map((r) => bots.find((b) => b.id === r.by).name);
    const shown = looking.length ? reactions.filter((r) => !botLook(r)) : reactions;
    const status = receipt ? <Receipt receipt={receipt} bots={bots} /> : looking.length ? <span style={{ display: "inline-flex", alignItems: "center", gap: "5px" }}><Eye size={13} aria-hidden="true" />{`${listNames(looking)} ${looking.length === 1 ? "está" : "están"} en ello`}</span> : null;
    const under = (
      <>
        {message.peer && !peerSeen ? <TravelLine peer={message.peer} /> : null}
        <RefChips refs={message.refs} align="flex-end" />
        <RoutedLine message={message} bots={bots} />
        {message.failed ? <FailedLine error={message.failed} onRetry={resend.retry} onDiscard={resend.discard} /> : null}
        {(message.attachments || []).map((f, i) => <FileChip key={i} file={f} dragUrl={message.missionId && f?.name ? workFileUrl(message.missionId, f.name) : null} />)}
        <ReactionRow list={shown} toggle={react} bots={bots} id={message.id} />
        <RepliesLink replies={replies} thread={thread} bots={bots} onOpen={onReply} pressed={repliesOpen} onOpenArtifact={onOpenArtifact} align="end" />
      </>
    );
    return (
      <MineRow messageId={message.optimistic ? null : message.id} sending={!!message.optimistic} failed={!!message.failed} entering={entering} continued={continued} at={message.at} seen={peerSeen || (seen ? "Visto" : null)} status={status} actions={actions} menu={menu} under={under}>
        <UserText text={message.text} messageId={message.optimistic ? null : message.id} />
      </MineRow>
    );
  }
  return (
    <MessageRow messageId={message.optimistic ? null : message.id} drag={message.optimistic || !message.text ? null : { id: message.id, text: plain(message.text), author: author.name }} sending={!!message.optimistic} entering={entering} avatar={<AuthorAvatar author={author} size={32} />} continued={continued} at={message.at} padding={padding} actions={actions} menu={menu}>
      {continued ? null : <AuthorHead author={author} at={message.at} />}
      <p style={{ margin: 0, fontSize: "var(--t-body)", lineHeight: 1.5, whiteSpace: "pre-wrap", overflowWrap: "anywhere", color: "var(--c-text-2)", maxWidth: "72ch" }}>{message.text}</p>
      <TravelLine peer={message.peer} />
      <RefChips refs={message.refs} align="flex-start" />
      <RoutedLine message={message} bots={bots} />
      {/* Sent while the bots worked: it waits for a pause, was read, or waits for your OK (lib/receipts.js). */}
      {receipt ? <Receipt receipt={receipt} bots={bots} /> : null}
      {message.failed ? <FailedLine error={message.failed} onRetry={resend.retry} onDiscard={resend.discard} /> : null}
      {(message.attachments || []).map((f, i) => <FileChip key={i} file={f} dragUrl={message.missionId && f?.name ? workFileUrl(message.missionId, f.name) : null} />)}
      <ReactionRow list={reactions} toggle={react} bots={bots} id={message.id} />
      <RepliesLink replies={replies} thread={thread} bots={bots} onOpen={onReply} pressed={repliesOpen} onOpenArtifact={onOpenArtifact} />
    </MessageRow>
  );
}

/** Short title of an assignment (new plans carry one; older ones use the first sentence). */
function planTitle(a) {
  if (a.title) return plain(a.title);
  const first = plain(a.task).split(/(?<=[.:;])\s/)[0];
  return first.length > 90 ? first.slice(0, 88).replace(/\s+\S*$/, "") + "…" : first;
}

/** Groups the assignments in phases following `after` (who needs whose result). */
function planPhases(assignments) {
  const level = new Map();
  const phases = [];
  assignments.forEach((a, i) => {
    const deps = (a.after || []).filter((b) => level.has(b));
    const l = deps.length ? Math.max(...deps.map((b) => level.get(b))) + 1 : 0;
    level.set(a.botId, l);
    (phases[l] ||= []).push({ ...a, index: i, deps });
  });
  return phases.filter(Boolean);
}

const names = (list) => (list.length > 1 ? list.slice(0, -1).join(", ") + " y " + list.at(-1) : list[0] || "");

function PlanPhases({ assignments, bots, pending }) {
  const [open, setOpen] = useState({});
  const phases = planPhases(assignments);
  return (
    <div style={{ maxWidth: "640px", background: "var(--c-raised)", borderRadius: "var(--r-md)", border: pending ? "1px solid var(--c-honey-ring)" : "1px solid var(--c-line)", boxShadow: "none", overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: "8px", padding: "12px 16px", background: "var(--c-sunken)", borderBottom: "1px solid var(--c-line)" }}>
        <span style={{ font: "500 var(--t-micro)/1 'Geist Mono', monospace", letterSpacing: "0.06em", textTransform: "uppercase", color: "var(--c-text-3)" }}>{`Plan del equipo · ${assignments.length} ${assignments.length === 1 ? "tarea" : "tareas"}`}</span>
        <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{phases.length > 1 ? `${phases.length} fases, en orden` : "Todos a la vez"}</span>
      </div>
      <ol style={{ margin: "0", padding: "6px 16px 10px", listStyle: "none", display: "flex", flexDirection: "column" }}>
        {phases.map((phase, p) => {
          const waitFor = [...new Set(phase.flatMap((a) => a.deps))].map((b) => findBot(bots, b).name);
          return (
            <li key={p} style={{ display: "flex", flexDirection: "column", gap: "4px", padding: "10px 0", borderTop: p ? "1px solid var(--c-line)" : "0" }}>
              <span style={{ display: "flex", alignItems: "center", gap: "10px", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-text-2)" }}>
                <span aria-hidden="true" style={{ width: "22px", height: "22px", flex: "none", display: "grid", placeItems: "center", borderRadius: "var(--r-circle)", background: "var(--c-btn)", color: "var(--c-btn-text)", font: "600 var(--t-micro)/1 'Geist Mono', monospace" }}>{p + 1}</span>
                {waitFor.length ? `Cuando ${waitFor.length > 1 ? "terminen" : "termine"} ${names(waitFor)}` : "Empieza ya"}
              </span>
              {phase.map((a) => {
                const bot = findBot(bots, a.botId);
                const title = planTitle(a);
                const detail = String(a.task || "").trim();
                const showDetail = detail && plain(detail) !== title;
                const isOpen = !!open[a.index];
                return (
                  <div key={a.index} style={{ display: "grid", gridTemplateColumns: "28px 1fr", gap: "10px", padding: "8px 0 4px 32px" }}>
                    <BotAvatar bot={bot} size={28} />
                    <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                      <span style={{ fontSize: "var(--t-body)", lineHeight: "1.4" }}><strong>{bot.name}</strong><span style={{ color: "var(--c-text-3)" }}>{" · "}</span><span style={{ fontWeight: "600" }}>{title}</span></span>
                      {a.deliverable ? (
                        <span style={{ display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text-2)" }}>
                          <FileText size={14} strokeWidth={2} aria-hidden="true" style={{ flex: "none", marginTop: "2px" }} />
                          <span><strong style={{ fontWeight: "600", color: "var(--c-text)" }}>{"Entrega: "}</strong>{plain(a.deliverable)}</span>
                        </span>
                      ) : null}
                      {a.avoid ? (
                        <span style={{ display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text-2)" }}>
                          <Ban size={14} strokeWidth={2} aria-hidden="true" style={{ flex: "none", marginTop: "2px" }} />
                          <span><strong style={{ fontWeight: "600", color: "var(--c-text)" }}>{"No hace: "}</strong>{plain(a.avoid)}</span>
                        </span>
                      ) : null}
                      {showDetail ? (
                        <>
                          <button type="button" className="rm-focus c-hit" aria-expanded={isOpen ? "true" : "false"} onClick={() => setOpen({ ...open, [a.index]: !isOpen })} style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "4px", padding: "2px 0", background: "transparent", border: "0", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-accent-ink)" }}>
                            {isOpen ? "Ocultar detalle" : "Ver detalle"}
                            <ChevronDown size={12} weight="bold" style={{ transform: isOpen ? "rotate(180deg)" : "none" }} />
                          </button>
                          {isOpen ? <Markdown text={detail} size={14} style={{ padding: "10px 12px", background: "var(--c-sunken)", borderRadius: "var(--r-md)", color: "var(--c-text)" }} /> : null}
                        </>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </li>
          );
        })}
      </ol>
    </div>
  );
}

function PlanBlock({ mission, message, bots }) {
  const { act, busy, error } = useAction();
  const [changing, setChanging] = useState(false);
  const [note, setNote] = useState("");
  const plan = message.plan || {};
  const assignments = plan.assignments || [];
  const pendingPlan = !plan.approved && mission?.status === "awaiting_plan";
  // A plan that started on its own (the default): while the team works you can stop it
  // or change it; what you write reaches the bots at their next step.
  const live = plan.approved && plan.auto && mission && !["completed", "cancelled", "failed"].includes(mission.status);
  const paused = mission?.status === "paused";
  const decide = (decision) =>
    act(async () => {
      await post(`/missions/${mission.id}/plan`, decision === "changes" ? { decision, note: note.trim() } : { decision });
      setChanging(false);
      setNote("");
    });
  const steer = () =>
    act(async () => {
      await post(`/missions/${mission.id}/messages`, { text: note.trim(), mode: "steer" });
      setChanging(false);
      setNote("");
    });
  const control = (action) => act(() => post(`/missions/${mission.id}/control`, { action }));
  const pill = null;
  const changeForm = (onSend, placeholder) => (
    <form onSubmit={(e) => { e.preventDefault(); if (note.trim()) onSend(); }} style={{ maxWidth: "560px" }}>
      <label style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 4px 4px 12px", background: "var(--c-card)", border: "1.5px solid var(--c-line-strong)", borderRadius: "var(--r-md)" }}>
        <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Qué cambiarías del plan"}</span>
        <input className="c-bare" type="text" autoFocus value={note} onChange={(e) => setNote(e.target.value)} placeholder={placeholder} style={{ flex: "1", minWidth: "0", height: "40px", border: "0", background: "transparent", fontSize: "var(--t-ui)" }} />
        <button type="submit" aria-label="Enviar cambios" disabled={busy || !note.trim()} style={{ width: "40px", height: "40px", display: "grid", placeItems: "center", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer" }}>
          <ArrowRight size={16} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </label>
    </form>
  );
  return (
    <>
      {assignments.length ? <PlanPhases assignments={assignments} bots={bots} pending={pendingPlan} /> : null}
      {live ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: "8px", minHeight: "36px", padding: "0 4px 0 2px", fontSize: "var(--t-meta)", color: "var(--c-text-2)" }}>
              <span aria-hidden="true" style={{ width: "8px", height: "8px", borderRadius: "var(--r-circle)", background: paused ? "var(--c-text-4)" : "var(--c-ok)", animation: paused ? "none" : "breathe 1.4s ease-in-out infinite" }} />
              {paused ? "En pausa" : "En marcha · puedes pararlo o cambiarlo"}
            </span>
            <button type="button" disabled={busy} onClick={() => control(paused ? "resume" : "pause")} className="v4-btn" style={pill}>
              {paused ? <Play size={14} strokeWidth={2.4} aria-hidden="true" /> : <Pause size={14} strokeWidth={2.4} aria-hidden="true" />}
              {paused ? "Seguir" : "Parar"}
            </button>
            <button type="button" aria-expanded={changing ? "true" : "false"} disabled={busy} onClick={() => setChanging(!changing)} className="v4-btn" style={pill}>
              <PenLine size={14} strokeWidth={2.4} aria-hidden="true" />
              {"Cambiar"}
            </button>
          </div>
          {changing ? changeForm(steer, "¿Qué cambias? Lo leen en su siguiente paso") : null}
          <ErrorLine>{error}</ErrorLine>
        </div>
      ) : plan.approved && plan.auto ? null : plan.approved ? (
        <span style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: "6px", height: "30px", padding: "0 10px", background: "var(--c-ok-soft)", border: "1px solid color-mix(in oklab, var(--c-ok) 40%, transparent)", borderRadius: "var(--r-pill)", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-ok-ink)" }}>
          <Check size={14} weight="bold" />
          {"Aprobado por ti"}
        </span>
      ) : pendingPlan ? (
        <div id="plan" style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "8px" }}>
            <button type="button" className="v4-btn primary lg" disabled={busy} onClick={() => decide("approved")}>{"Aprobar plan"}</button>
            <button type="button" className="v4-btn lg" aria-expanded={changing ? "true" : "false"} disabled={busy} onClick={() => setChanging(!changing)}>{"Pedir cambios"}</button>
          </div>
          {changing ? changeForm(() => decide("changes"), "¿Qué cambiarías del reparto?") : null}
          <ErrorLine>{error}</ErrorLine>
        </div>
      ) : null}
    </>
  );
}

/** «12 respuestas entre bots · Última hace 10 min» + summary. Opens the thread panel. */
export function ThreadSummary({ thread, summary, bots, pressed, onClick }) {
  if (!thread.length) return null;
  const last = thread[thread.length - 1];
  const people = [];
  for (let i = thread.length - 1; i >= 0 && people.length < 3; i--) {
    const from = thread[i].from;
    if (from && from !== "user" && !people.includes(from)) people.push(from);
  }
  const lastAgo = ago(last.at);
  return (
    <button type="button" className="rm-focus" onClick={onClick} aria-pressed={pressed ? "true" : "false"} style={{ alignSelf: "stretch", maxWidth: "560px", display: "flex", flexDirection: "column", gap: "6px", padding: "10px 12px", background: pressed ? "var(--c-accent-soft)" : "var(--c-card)", border: "1px solid var(--c-line)", borderRadius: "var(--r-md)", cursor: "pointer", textAlign: "left" }}>
      <span style={{ display: "flex", alignItems: "center", gap: "10px", flexWrap: "wrap" }}>
        <span role="img" aria-label={botsAlt(people.map((id) => findBot(bots, id)))} style={{ display: "flex" }}>
          {people.map((id, i) => <BotAvatar key={id} bot={findBot(bots, id)} size={22} ring={i > 0} style={i > 0 ? { marginLeft: "-4px", font: "800 var(--t-micro)/1 'Bricolage Grotesque', sans-serif" } : { font: "800 var(--t-micro)/1 'Bricolage Grotesque', sans-serif" }} />)}
        </span>
        <strong style={{ fontSize: "var(--t-ui)", color: "var(--c-accent-ink)" }}>{`${thread.length} ${thread.length === 1 ? "respuesta" : "respuestas"} entre bots`}</strong>
        {lastAgo ? <span style={{ fontSize: "var(--t-meta)", color: "var(--c-text-3)" }}>{lastAgo === "ahora" ? "Última ahora mismo" : `Última ${lastAgo}`}</span> : null}
      </span>
      <span style={{ fontSize: "var(--t-ui)", lineHeight: "1.45", color: "var(--c-text)" }}>{plain(summary || last.text)}</span>
    </button>
  );
}

const STEP_WORD = { completed: "hecho", done: "hecho", running: "trabajando", waiting: "espera", queued: "en cola", failed: "falló", blocked: "parado", paused: "en pausa" };
const STEP_TINT = { hecho: "var(--c-ok)", trabajando: "var(--c-accent)", falló: "var(--c-error)" };

/**
 * The pills of a bot's message (design 2026-12-03): its state and role in the name line
 * («hecho · coordina»), and on the right what you can do: «Responder» on the room's latest
 * answer, «Aprobar» (honey: it waits for you) when that bot has a red line waiting.
 */
function botPills({ message, bot, step, latest, waitsFor, onReply }) {
  const word = step ? STEP_WORD[step.status] || null : message.phase === "synthesis" ? "hecho" : null;
  const role = roleVerb(bot?.role);
  const text = [word, role].filter(Boolean).join(" · ");
  const tag = text ? <span className="bm-state" style={word && STEP_TINT[word] ? { "--bm-tint": STEP_TINT[word] } : null}><i aria-hidden="true" />{text}</span> : null;
  const approve = () => {
    const card = document.getElementById("aprobacion-" + waitsFor.id);
    if (!card) return;
    card.scrollIntoView({ block: "nearest", behavior: scrollBehavior() });
    card.querySelector("button")?.focus();
  };
  const acts = (latest && onReply) || waitsFor ? (
    <span className="bm-acts">
      {waitsFor ? <button type="button" className="bm-act needs" onClick={approve}>{"Aprobar"}</button> : null}
      {latest && onReply ? <button type="button" className="bm-act c-hit" onClick={onReply}><MessageSquareReply size={13} aria-hidden="true" />{"Responder"}</button> : null}
    </span>
  ) : null;
  return { tag, acts };
}

function BotMessage({ mission, message, bots, approvals, artifacts, steps = [], onOpenArtifact, openArtifactId, shareSlot = null, threadSlot, questionAnchor, padding = null, extraArtifacts = [], replies = null, thread = null, onReply = null, repliesOpen = false, continued = false, entering = false, latest = false, waitsFor = null }) {
  const bot = findBot(bots, message.botId || "atlas");
  const kind = message.kind || "message";
  const approval = message.approvalId ? approvals.find((a) => a.id === message.approvalId) : null;
  const artifact = message.artifactId ? artifacts.find((a) => a.id === message.artifactId) || { id: message.artifactId, title: "Entregable" } : null;
  const isQuestion = kind === "question";
  // One card per tool the bot used for this answer (steps[].tools), behind the activity pill.
  const step = kind === "message" && message.stepId ? steps.find((s) => s.id === message.stepId) : null;
  const [reactions, react, explain] = useReactions(message);
  // Atlas's face: «duda» while his question or plan waits for you, «feliz» on the final delivery.
  const mood = (isQuestion && approval?.status === "pending") || (kind === "plan" && mission?.status === "awaiting_plan") ? "duda" : message.phase === "synthesis" ? "feliz" : null;
  // Reactions, reply and listen on the toolbar; copy, quote and «Duplicar desde aquí» in its «…».
  const spoken = kind !== "plan" && !!message.text;
  const placed = message.missionId || !mission?.id ? message : { ...message, missionId: mission.id };
  const fork = useFork(spoken ? placed : null);
  const plusWhere = usePlusWhere();
  const menu = isQuestion ? null : messageMenu({ message: placed, onReply: spoken ? onReply : null, fork, where: plusWhere, author: authorOf(message, bots).name });
  const pills = isQuestion || kind === "plan" ? null : botPills({ message, bot, step: message.stepId ? steps.find((s) => s.id === message.stepId) : null, latest, waitsFor, onReply: spoken ? onReply : null });
  return (
    <MessageRow id={isQuestion && questionAnchor ? "pregunta" : undefined} messageId={message.id} drag={isQuestion || !message.text ? null : { id: message.id, text: plain(message.text), author: authorOf(message, bots).name }} entering={entering} avatar={<AuthorAvatar author={authorOf(message, bots)} size={32} state={mood === "duda" ? "wait" : "rest"} />} continued={continued} at={message.at} padding={padding} menu={menu} actions={isQuestion ? null : <><ReactTools list={reactions} toggle={react} />{spoken ? <><ReplyButton onClick={onReply} /><ListenButton text={message.text} bot={bot} compact style={{ width: "30px", height: "30px", color: "var(--c-text-2)" }} /></> : null}</>}>
      {continued ? null : <AuthorHead author={authorOf(message, bots)} at={message.at} to={toLabel(message.to, bots)} tag={pills?.tag || null} />}
      {continued ? null : pills?.acts}
        {step?.tools?.length && (!message.part || message.summary) ? <ActivityLog bot={findBot(bots, message.botId)} summary={message.summary} activity={step.activity || []} tools={step.tools} bots={bots} onOpenArtifact={onOpenArtifact} /> : null}
        {isQuestion ? (
          <QuestionCard approval={approval} text={message.text} bots={bots} variant="room" />
        ) : message.text ? (
          <div style={{ maxWidth: "72ch", color: "var(--c-text-2)" }}><Markdown text={message.text} size={15} /></div>
        ) : null}
        {step?.tools?.length && message.text ? <Sources text={message.text} tools={step.tools} /> : null}
        {kind === "plan" ? <PlanBlock mission={mission} message={message} bots={bots} /> : null}
        {artifact ? <DeliverableCard artifact={artifact} variant="room" pressed={openArtifactId === artifact.id} onOpen={() => onOpenArtifact(artifact.id)} /> : null}
        {artifact && shareSlot ? shareSlot(artifact) : null}
        {extraArtifacts.filter(Boolean).map((aid) => {
          const extra = artifacts.find((a) => a.id === aid) || { id: aid, title: "Entregable" };
          return <DeliverableCard key={aid} artifact={extra} variant="room" pressed={openArtifactId === aid} onOpen={() => onOpenArtifact(aid)} />;
        })}
        <ReactionRow list={reactions} toggle={react} bots={bots} id={message.id} explain={explain} />
        <TravelLine peer={message.peer} />
        <RepliesLink replies={replies} thread={thread} bots={bots} onOpen={onReply} pressed={repliesOpen} onOpenArtifact={onOpenArtifact} />
        {threadSlot}
    </MessageRow>
  );
}

/**
 * One live card per bot at work (OpenClaw progress drafts): its steps so far — ✓ done,
 * ! failed, spinning the one in progress — in the place where its answer will appear.
 * When the step ends, the answer replaces it.
 */
const LIVE_SHOWN = 5;
/** Steps worth showing: tool calls and searches, each once, with what they touched. */
export function realActions(activity = []) {
  return (activity || []).filter((e) => e && (e.tool || e.callId) && !PLUMBING.has(e.tool) && (e.detail || e.label || (e.text && e.text !== e.verb)));
}
const cap = (t) => { const x = String(t || ""); return x ? x[0].toUpperCase() + x.slice(1) : x; };
function LiveTurnCard({ step, bot }) {
  // Only what the bot really did (a page read, a document saved…), never its passing states
  // («pensando», «escribiendo»): the typing line under the room already says those.
  const text = useLiveText(step.id);
  const log = realActions(step.activity);
  // Long work: the bot's own line («Ya tengo dos tarifas…») or, after 30 s, a hive phrase.
  const phrase = usePhrase(step.startedAt, !step.narration?.text && log.length > 0, step.id);
  // What it said while working is already in the room as its messages: no repeat here.
  const note = step.progress?.length ? null : step.narration?.text || phrase;
  if (!log.length && !text.trim()) return null;
  if (!log.length) {
    // Only writing: its words as they come, where the answer will stay.
    return (
      <MessageRow live avatar={<BotFace bot={bot} size={32} state="work" decorative />} at={null}>
        {/* The same head as the answer that takes this place (AuthorHead), so it does not jump. */}
        <AuthorHead author={authorOf({ role: "assistant", botId: bot.id }, [bot])} note="escribiendo…" />
        {/* No caret line under the words: the answer that takes this place has none, so it would jump. */}
        <div><LiveMarkdown text={text} size={15} streamKey={step.id} /></div>
      </MessageRow>
    );
  }
  const shown = log.slice(-LIVE_SHOWN);
  const fresh = freshness("live:" + step.id, shown.flatMap((e, i) => [(e.callId || i) + "", (e.callId || i) + ":" + e.status]));
  const earlier = log.length - shown.length;
  const row = { display: "flex", alignItems: "flex-start", gap: "8px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text)" };
  const spin = <WorkingDots style={{ flex: "none", marginTop: "4px", color: "var(--c-text)" }} />;
  return (
    <MessageRow live avatar={<BotFace bot={bot} size={32} state="work" decorative />} at={null}>
      <div style={{ display: "flex", alignItems: "baseline", gap: "8px", lineHeight: "1.25", marginBottom: "-4px" }}>
        <span className="v4-head" style={{ margin: 0 }}><span className="n">{bot.name}</span>{bot.role ? <span className="v4-tag">{bot.role}</span> : null}<span className="of">{"trabajando…"}</span></span>
      </div>
      <div role="group" aria-label={bot.name + " está trabajando"} style={{ alignSelf: "flex-start", display: "flex", flexDirection: "column", gap: "4px", padding: "10px 12px", background: "var(--c-sunken)", border: "1px solid var(--c-line)", borderRadius: "var(--r-md)", minWidth: "min(360px, 100%)", maxWidth: "100%" }}>
        {step.kind === "work" && step.title ? <span style={{ fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-text)" }}>{plain(step.title).replace(new RegExp("^" + bot.name + ": "), "")}</span> : null}
        {earlier > 0 ? <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{earlier === 1 ? "1 paso antes" : earlier + " pasos antes"}</span> : null}
        {note ? <span key={note} className="c-phrase" style={{ fontSize: "var(--t-meta)", lineHeight: "1.45", color: step.narration?.text ? "var(--c-text)" : "var(--c-text-3)", fontStyle: step.narration?.text ? "normal" : "italic" }}>{note}</span> : null}
        {shown.map((e, i) => (
          <span key={e.callId || i} className={fresh((e.callId || i) + "") ? "c-enter" : undefined} style={row}>
            {e.status === "running" ? spin : (
              <span key={e.status} className={fresh((e.callId || i) + ":" + e.status) ? "c-pop" : undefined} style={{ display: "inline-flex", flex: "none", marginTop: "2px" }}>
                {e.status === "error"
                  ? <CircleAlert size={14} strokeWidth={2.4} aria-hidden="true" style={{ color: "var(--c-error)" }} />
                  : <Check size={14} strokeWidth={2.6} aria-hidden="true" style={{ color: "var(--c-ok)" }} />}
              </span>
            )}
            <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>{cap(e.label || e.text || e.verb)}</span>
          </span>
        ))}
      </div>
      {text.trim() ? <div><LiveMarkdown text={text} size={15} caret streamKey={step.id} /></div> : null}
    </MessageRow>
  );
}

const WHY_LABEL = { mensaje: "Dijiste", correccion: "Corregiste en otra tarea", rechazo: "Paraste una acción", hilo: "En el hilo", plan: "En el plan", recibo: "Al trabajar" };

/** «Aprendido: …» — a bot changed its memory or a skill on its own; «Por qué» shows what justifies it, «Deshacer» puts it back. */
function LearnedLine({ message, bot, entering = false }) {
  const { act, busy, error } = useAction();
  const [undone, setUndone] = useState(null);
  const [why, setWhy] = useState(false);
  const done = undone || message.learned?.undone;
  const Icon = message.learned?.type === "skill" ? Wrench : Brain;
  const text = undone?.text || message.text;
  const reasons = message.learned?.why || [];
  const link = { display: "inline-flex", alignItems: "center", gap: "4px", padding: "0 4px", height: "24px", background: "transparent", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600" };
  return (
    <div className={entering ? "c-enter c-flash" : undefined}>
    <p style={{ margin: "0", padding: "6px 0 6px 44px", display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text-2)" }}>
      <Icon size={14} strokeWidth={2.2} aria-hidden="true" style={{ flex: "none", color: "var(--c-text-3)" }} />
      {bot ? <strong style={{ color: "var(--c-text)" }}>{bot.name}</strong> : null}
      <span style={done ? { textDecoration: "line-through", color: "var(--c-text-3)" } : null}>{text.replace(/^Deshecho: /, "")}</span>
      {message.at ? <span style={{ color: "var(--c-text-3)" }}>{"· " + time(message.at)}</span> : null}
      {reasons.length ? (
        <button type="button" className="rm-focus" aria-expanded={why} onClick={() => setWhy((x) => !x)} style={{ ...link, color: "var(--c-text-2)" }}>
          <ChevronDown size={13} strokeWidth={2.4} aria-hidden="true" style={{ transition: "transform .2s ease", transform: why ? "rotate(180deg)" : "none" }} />Por qué
        </button>
      ) : null}
      {done ? <span style={{ color: "var(--c-text-3)" }}>· deshecho</span> : (
        <button type="button" className="rm-focus" disabled={busy} onClick={() => act(async () => setUndone(await post("/messages/" + message.id + "/undo")))}
          style={{ display: "inline-flex", alignItems: "center", gap: "4px", padding: "0 4px", height: "24px", background: "transparent", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-accent-ink)" }}>
          <Undo2 size={13} strokeWidth={2.4} aria-hidden="true" />Deshacer
        </button>
      )}
      {error ? <span style={{ color: "var(--c-error)" }}>{error}</span> : null}
    </p>
    {why ? (
      <ul style={{ margin: "0 0 6px 44px", padding: "10px 14px", listStyle: "none", display: "flex", flexDirection: "column", gap: "6px", borderRadius: "var(--r-md)", background: "rgb(var(--c-ink-rgb) / .04)", fontSize: "var(--t-meta)", lineHeight: "1.5", color: "var(--c-text-2)", animation: "rise .25s ease-out" }}>
        {reasons.map((w, i) => (
          <li key={i}><span style={{ color: "var(--c-text-3)" }}>{(WHY_LABEL[w.type] || "Visto") + ": "}</span>{"«" + w.quote + "»"}</li>
        ))}
      </ul>
    ) : null}
    </div>
  );
}

/** «Colmena ha frenado a…» — two bots (or a room automation) were answering each other without end. */
function GuardLine({ message, entering = false }) {
  const Icon = message.kind === "fork" ? GitBranch : CirclePause;
  return (
    <p role="status" className={entering ? "c-enter" : undefined} style={{ margin: "0", padding: "6px 0 6px 44px", display: "flex", alignItems: "flex-start", gap: "6px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text-2)" }}>
      <Icon size={14} strokeWidth={2.2} aria-hidden="true" style={{ flex: "none", marginTop: "2px", color: "var(--c-text-3)" }} />
      <span>{message.text}{message.at ? <span style={{ color: "var(--c-text-3)" }}>{" · " + time(message.at)}</span> : null}</span>
    </p>
  );
}

/** The room conversation: day separators, Tú / bot messages, plan, questions and deliverables. */
/** One line per run of actions; «Ver las N» unfolds them. The bot's name is not repeated. */
function ActivityLine({ run, bot }) {
  const [open, setOpen] = useState(false);
  const text = (m) => {
    const t = plain(m.text || "");
    return bot && t.startsWith(bot.name + " ") ? t.slice(bot.name.length + 1) : t;
  };
  const last = run[run.length - 1];
  const line = { margin: "0", padding: "4px 0 4px 44px", fontSize: "var(--t-meta)", lineHeight: "1.45", color: "var(--c-text-2)" };
  if (run.length === 1) {
    return (
      <p style={{ ...line, padding: "6px 0 6px 44px" }}>
        {bot ? <strong style={{ color: "var(--c-text)" }}>{bot.name + " "}</strong> : null}
        {text(last)}
        {last.at ? <span style={{ color: "var(--c-text-3)" }}>{" · " + time(last.at)}</span> : null}
        <NoteLink link={last.link} />
      </p>
    );
  }
  return (
    <div style={{ padding: "4px 0" }}>
      <p style={line}>
        {bot ? <strong style={{ color: "var(--c-text)" }}>{bot.name + " "}</strong> : null}
        {`hizo ${run.length} acciones · la última: ${text(last)}`}
        {last.at ? <span style={{ color: "var(--c-text-3)" }}>{" · " + time(last.at)}</span> : null}
        {" "}
        <button type="button" className="rm-focus" aria-expanded={open ? "true" : "false"} onClick={() => setOpen(!open)} style={{ padding: "0", background: "transparent", border: "0", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-accent-ink)" }}>{open ? "Ocultar" : `Ver las ${run.length}`}</button>
      </p>
      {open ? (
        <ol style={{ margin: "4px 0 0", padding: "0 0 0 62px", display: "flex", flexDirection: "column", gap: "2px", fontSize: "var(--t-meta)", color: "var(--c-text-2)" }}>
          {run.map((m, k) => <li key={m.id || k}>{text(m)}{m.at ? <span style={{ color: "var(--c-text-3)" }}>{" · " + time(m.at)}</span> : null}<NoteLink link={m.link} /></li>)}
        </ol>
      ) : null}
    </div>
  );
}

/**
 * `foreign(m)` says a row is not the sala's own (a message of the people of the room, a status
 * line about someone else's bot): `renderForeign(m, {continued, entering})` draws it, in its
 * place and grouped with its neighbours like any other row.
 */
export function RoomMessages({ mission, messages, thread, bots, approvals, artifacts, steps = [], onOpenArtifact, openArtifactId, threadOpen, onToggleThread, skip, padding, days = true, showThread = true, onOpenReplies = null, openRepliesId = null, foreign = null, renderForeign = null, shareSlot = null, talk = null, clashes = null }) {
  const isForeign = (m) => !!(foreign && renderForeign && foreign(m));
  const repliesOf = new Map();
  for (const m of messages) if (m.replyTo && !isForeign(m)) repliesOf.set(m.replyTo, [...(repliesOf.get(m.replyTo) || []), m]);
  const visible = messages.filter((m) => isForeign(m) || (!m.replyTo && !(skip && skip(m))));
  const fresh = freshness("room:" + (mission?.id || ""), visible.map((m) => m.id));
  // A message whose words were already on screen (live text, a part said) does not rise in.
  const isNew = (id) => fresh(id) && !wasLive(visible.find((m) => m.id === id)?.stepId);
  markLive(useLiveStepIds());
  // Interactive answers know what you replied after them (to show «Respondiste: …»).
  const interactive = useContext(InteractiveContext);
  const repliedAfter = (i) => visible.slice(i + 1).filter((x) => x.role === "user").map((x) => String(x.text || ""));
  // Slack grouping: the same author again within 5 minutes → no avatar or name again.
  // What a bot says while working groups with its answer, as consecutive messages do (lib/roomView.js).
  const continuedAt = (i) => {
    const prev = visible[i - 1];
    return continues(prev, visible[i], { bots, hasReplies: !!(prev && (repliesOf.get(prev.id)?.length || prev.replies?.count)) });
  };
  // Receipts of what you write while they work (lib/receipts.js).
  const working = ["running", "planning", "queued"].includes(mission?.status);
  const held = (approvals || []).some((a) => a.status === "pending" && !["question", "secret"].includes(a.kind));
  // A message's thread: its line in the room says who answered, what, and whether it needs you.
  const stepsOf = new Map();
  for (const s of steps) if (s.replyTo) stepsOf.set(s.replyTo, [...(stepsOf.get(s.replyTo) || []), s]);
  const infoOf = (m) => {
    const replies = repliesOf.get(m.id) || [];
    const own = stepsOf.get(m.id) || [];
    const peer = m.peer?.replies || (isForeign(m) ? m.replies : null);
    if (!replies.length && !own.length && !peer) return null;
    const info = threadInfo({ replies, steps: own, approvals: approvals || [], artifacts: artifacts || [], peerCount: peer?.count || 0, peerLast: peer?.lastAt || null });
    return info.count || info.working.length || info.needs ? info : null;
  };
  const threadProps = (m) => (onOpenReplies && m.id ? { replies: repliesOf.get(m.id) || null, thread: infoOf(m), onOpenArtifact, onReply: () => onOpenReplies(m.id), repliesOpen: openRepliesId === m.id } : {});
  const planIndex = (() => {
    for (let i = visible.length - 1; i >= 0; i--) if (visible[i].kind === "plan") return i;
    return -1;
  })();
  const firstPendingQuestion = visible.find((m) => m.kind === "question" && approvals.find((a) => a.id === m.approvalId)?.status === "pending");
  const threadButton = <ThreadSummary thread={thread} summary={mission?.threadSummary} bots={bots} pressed={threadOpen} onClick={onToggleThread} />;
  // «Deshacer cambios» after the last message of each turn that changed files.
  const undoAt = new Map(); // index → { cp, later }
  const points = Array.isArray(mission?.checkpoints) ? mission.checkpoints : [];
  if (points.length) {
    const byStep = new Map(points.map((cp, i) => [cp.stepId, { cp, later: points.length - i - 1 }]));
    for (let i = visible.length - 1; i >= 0; i--) {
      const found = visible[i].role === "assistant" && visible[i].stepId ? byStep.get(visible[i].stepId) : null;
      if (!found) continue;
      byStep.delete(visible[i].stepId);
      undoAt.set(i, found);
    }
  }
  const undoChip = (i, m) => {
    const u = undoAt.get(i);
    return u ? (
      <div key={"undo-" + u.cp.id} style={{ padding: "2px 0 8px 44px", display: "flex", flexDirection: "column", gap: "10px" }}>
        <ChangedFiles cp={u.cp} missionId={mission.id} />
        <UndoChanges cp={u.cp} missionId={mission.id} bot={findBot(bots, m.botId || u.cp.botId)} working={["running", "planning", "queued"].includes(mission?.status)} later={u.later} />
      </div>
    ) : null;
  };
  // «Aprobar» on a bot's latest answer while it has a red line waiting; «Responder» on the room's latest answer.
  const waitingOf = new Map();
  for (const a of approvals || []) if (a.status === "pending" && a.botId && !["question", "secret"].includes(a.kind) && !waitingOf.has(a.botId)) waitingOf.set(a.botId, a);
  const lastOfBot = new Map();
  let latestIndex = -1;
  visible.forEach((m, i) => {
    if (m.role !== "assistant" || isForeign(m) || !["message", "deliverable"].includes(m.kind || "message")) return;
    lastOfBot.set(m.botId || "atlas", i);
    latestIndex = i;
  });
  // Hand-offs between bots (lib/liveRoom.js › handoffs), each in its place in time.
  const talkQueue = [...(talk || [])];
  const out = [];
  const flushTalk = (until) => {
    while (talkQueue.length && (until == null || String(talkQueue[0].at || "") <= String(until || ""))) {
      const t = talkQueue.shift();
      out.push(<HandoffTalk key={"talk-" + t.id} item={t} bots={bots} inRoom />);
    }
  };
  let lastDay = null;
  visible.forEach((m, i) => {
    if (talkQueue.length && m.at) flushTalk(m.at);
    const day = m.at ? new Date(m.at).toDateString() : lastDay;
    if (days && day && day !== lastDay) {
      out.push(<DaySeparator key={`d-${day}-${i}`} label={dayLabel(m.at)} />);
      lastDay = day;
    }
    if (isForeign(m)) {
      // Another person's message your bots answer in its thread: its line says so (and replaces
      // the plain reply count of the conversation, so there is one line, not two).
      const info = onOpenReplies && (repliesOf.has(m.id) || stepsOf.has(m.id)) ? infoOf(m) : null;
      out.push(renderForeign(m, { continued: continuedAt(i), entering: isNew(m.id), thread: info }));
      if (info) out.push(<div key={"td-" + m.id} style={{ padding: "0 0 4px 44px", display: "flex" }}><ThreadDigest info={info} bots={bots} onOpen={() => onOpenReplies(m.id)} pressed={openRepliesId === m.id} onOpenArtifact={onOpenArtifact} /></div>);
    }
    else if (m.role === "user") out.push(<UserMessage key={m.id || i} message={m} padding={padding} bots={bots} continued={continuedAt(i)} entering={isNew(m.id) && !m.settled} receipt={receiptKey(receiptOf(m, { steps, working, held }))} {...threadProps(m)} />);
    else if (m.kind === "guard" || m.kind === "fork") out.push(<GuardLine key={m.id || i} message={m} entering={isNew(m.id)} />);
    else if (m.kind === "secret") out.push(<SecretLine key={m.id || i} message={m} approval={approvals.find((a) => a.id === m.approvalId)} bots={bots} />);
    else if (m.kind === "learned") out.push(<LearnedLine key={m.id || i} message={m} bot={m.botId ? findBot(bots, m.botId) : null} entering={isNew(m.id)} />);
    else if (m.kind === "block") out.push(<ChatBlock key={m.id || i} message={m} />); // a live block (server/blocks.mjs)
    else if (m.role === "system" || m.kind === "activity") {
      // Consecutive actions of the same bot (browser clicks, reads…) fold into one line.
      const prevItem = visible[i - 1];
      const isActivity = (x) => x && !["learned", "guard", "fork", "block"].includes(x.kind) && (x.role === "system" || x.kind === "activity");
      if (isActivity(prevItem) && prevItem.botId && prevItem.botId === m.botId) return;
      const run = [m];
      for (let j = i + 1; j < visible.length && isActivity(visible[j]) && m.botId && visible[j].botId === m.botId; j++) run.push(visible[j]);
      out.push(<ActivityLine key={m.id || i} run={run} bot={m.botId ? findBot(bots, m.botId) : null} />);
    } else {
      // A deliverable right after the same bot's answer belongs to that answer.
      const prev = visible[i - 1];
      if (m.kind === "deliverable" && prev && prev.role === "assistant" && prev.botId === m.botId && !["question", "plan"].includes(prev.kind)) {
        // Shown with the answer before it: the turn's «Deshacer cambios» goes right after that.
        if (undoAt.has(i)) out.push(undoChip(i, m));
        return;
      }
      const extraArtifacts = [];
      for (let j = i + 1; j < visible.length && visible[j].kind === "deliverable" && visible[j].botId === m.botId; j++) extraArtifacts.push(visible[j].artifactId);
      out.push(
        <InteractiveContext.Provider key={m.id || i} value={{ ...interactive, after: repliedAfter(i), botName: findBot(bots, m.botId || "atlas").name, entering: isNew(m.id) }}>
        {/* The last answer of a turn that changed files: the names of those files are links. */}
        <TurnFileLinks missionId={undoAt.has(i) ? mission.id : null} cp={undoAt.get(i)?.cp || null}>
        <BotMessage
          key={m.id || i}
          extraArtifacts={m.kind === "deliverable" ? extraArtifacts : ["question", "plan"].includes(m.kind) ? [] : extraArtifacts}
          mission={mission}
          message={m}
          bots={bots}
          approvals={approvals}
          artifacts={artifacts}
          steps={steps}
          onOpenArtifact={onOpenArtifact}
          openArtifactId={openArtifactId}
          questionAnchor={m === firstPendingQuestion}
          shareSlot={shareSlot}
          threadSlot={showThread && i === planIndex ? threadButton : null}
          padding={padding}
          continued={continuedAt(i)}
          entering={isNew(m.id)}
          latest={i === latestIndex}
          waitsFor={lastOfBot.get(m.botId || "atlas") === i ? waitingOf.get(m.botId || "atlas") || null : null}
          {...(["message", "deliverable"].includes(m.kind || "message") ? threadProps(m) : {})}
        />
        </TurnFileLinks>
        </InteractiveContext.Provider>,
      );
      if (undoAt.has(i)) out.push(undoChip(i, m));
    }
  });
  if (showThread && planIndex === -1 && thread.length) {
    out.push(<div key="thread" style={{ padding: "6px 0 6px 44px", display: "flex" }}>{threadButton}</div>);
  }
  flushTalk(null);
  // The bots at work, each in the place its answer will take.
  for (const s of steps.filter((x) => x.status === "running" && !x.stalled && !x.replyTo))
    out.push(<LiveTurnCard key={"live-" + s.id} step={s} bot={findBot(bots, s.botId || "atlas")} />);
  // Two bots changing the same file right now: said once, after who is at work.
  for (const c of (clashes || []).filter((x) => x.live)) out.push(<ClashTalk key={"clash-" + c.path} clash={c} bots={bots} inRoom />);
  return out;
}

/** Adds pending questions that have no message in the room yet, so they always get their highlighted card. */
export function withOrphanQuestions(messages, pending) {
  const orphans = pending
    .filter((a) => a.kind === "question" && !messages.some((m) => m.approvalId === a.id))
    .map((a) => ({ id: `ap-${a.id}`, role: "assistant", botId: a.botId, kind: "question", approvalId: a.id, at: a.createdAt, text: a.summary || a.title }));
  return orphans.length ? [...messages, ...orphans] : messages;
}

/* ───────────── typing line + composer ───────────── */

/** «Mensajes nuevos ↓» over the composer while you read further up (OpenClaw new-messages pill). */
export function NewBelow({ show, onClick }) {
  if (!show) return null;
  return (
    <button type="button" className="rm-focus c-new-below" onClick={onClick}
      style={{ position: "absolute", left: "50%", top: "-46px", transform: "translateX(-50%)", zIndex: 4, display: "flex", alignItems: "center", gap: "6px", height: "34px", padding: "0 14px", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "0", borderRadius: "var(--r-pill)", boxShadow: "var(--c-shadow-pop)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600", whiteSpace: "nowrap" }}>
      <ArrowDown size={15} strokeWidth={2.4} aria-hidden="true" />{"Mensajes nuevos"}
    </button>
  );
}

/**
 * «Sugerencias»: up to three replies the cheapest model proposes after a bot answers. A click
 * (or Tab in the empty box) fills the box; nothing is sent by itself.
 */
export function Suggestions({ list, onPick }) {
  if (!list?.length) return null;
  return (
    <div role="group" aria-label="Respuestas sugeridas" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", margin: "0 0 8px" }}>
      <Sparkles size={14} strokeWidth={2.2} aria-hidden="true" style={{ color: "var(--c-text-3)" }} />
      {list.map((t, i) => (
        <button key={i} type="button" className="rm-focus" onClick={() => onPick(t)} title={i === 0 ? "Tab para usarla" : undefined}
          style={{ height: "30px", padding: "0 12px", background: "var(--c-card)", border: "1px solid var(--c-line)", borderRadius: "var(--r-pill)", cursor: "pointer", fontSize: "var(--t-meta)", color: "var(--c-text)", maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {t}
        </button>
      ))}
    </div>
  );
}

/** What a message written while the bots work does (server QUEUE_MODES), in plain words. */
const QUEUE_OPTIONS = [
  { id: "steer", label: "les reorienta", detail: "Lo leen en su siguiente paso y rehacen lo que haga falta." },
  { id: "followup", label: "espera a que acaben", detail: "Te responden al terminar, mensaje a mensaje." },
  { id: "collect", label: "se junta", detail: "Todo lo que escribas se responde junto al terminar." },
  { id: "interrupt", label: "les interrumpe", detail: "Paran lo que hacen y te atienden ya." },
];
const WORKING = ["running", "planning", "queued"];

/** «Si escribes ahora, tu mensaje les reorienta ▾» — only while they work; saved per room. */
export function QueueModeHint({ mission }) {
  const [local, setLocal] = useState(null);
  if (!mission || !WORKING.includes(mission.status)) return null;
  const current = QUEUE_OPTIONS.find((o) => o.id === (local || mission.queueMode)) || QUEUE_OPTIONS[0];
  const pick = (id) => {
    setLocal(id);
    patch("/missions/" + mission.id, { queueMode: id }).catch(() => setLocal(null));
  };
  // A choice of one, as radio items of the app's one menu (components/Menu.js), each saying what it does.
  const items = QUEUE_OPTIONS.map((o) => ({ label: o.label[0].toUpperCase() + o.label.slice(1), hint: o.detail, radio: "queue", checked: o.id === current.id, onSelect: () => pick(o.id) }));
  return (
    <span style={{ position: "relative", marginLeft: "auto", display: "inline-flex", alignItems: "center", gap: "4px", fontSize: "var(--t-meta)", color: "var(--c-text-2)" }}>
      {"Si escribes ahora, tu mensaje"}
      <MenuButton className="rm-focus" title={current.detail} showTitle={false} menuLabel="Qué hace tu mensaje mientras trabajan" items={items} placement="top-end"
        style={{ display: "inline-flex", alignItems: "center", gap: "2px", height: "26px", padding: "0 6px", background: "transparent", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-text)" }}>
        {current.label}<ChevronDown size={14} strokeWidth={2.2} aria-hidden="true" />
      </MenuButton>
    </span>
  );
}

export function typingInfo({ mission, activity, live, bots, steps = [] }) {
  const running = ["running", "planning"].includes(mission?.status);
  const first = activity[0] || (live[0] ? { botId: live[0].botId, verb: "escribiendo" } : null);
  if (first) {
    const bot = findBot(bots, first.botId);
    // The bot's own line, when the narrator wrote one («Ya tengo dos tarifas…»).
    const narration = steps.find((s) => s.status === "running" && s.botId === first.botId)?.narration?.text || null;
    return { bot, name: bot.name, verb: first.verb || "trabajando", detail: first.detail || "", narration, rest: ` está ${first.verb || "trabajando"}${first.detail ? " · " + first.detail : ""}`, count: new Set([...activity.map((a) => a.botId), ...live.map((l) => l.botId)]).size };
  }
  if (running && mission?.activityLine) {
    const bot = bots.find((b) => mission.activityLine.startsWith(b.name + " "));
    return bot ? { bot, name: bot.name, rest: mission.activityLine.slice(bot.name.length), count: 1 } : { name: "", rest: mission.activityLine, count: 1 };
  }
  return null;
}

/** Composer of the room. variant "sala" (textarea + adjuntar + @) or "live" (single line, En directo). */
/** What a message sent now does while they work (the send button says it). */
const SEND_LABEL = { steer: "Reconducir", followup: "En cola", collect: "En cola", interrupt: "Interrumpir" };

// `tools` (the room's one «Solo para mí» toggle) goes first in the toolbar; `placeholder` replaces «Mensaje a #sala».
// `shared` ({roomId, view, onTyping, onSent(result), onFiles(FileList), disabled, typingLine}): the room has
// people. The message goes to `POST /api/rooms/:id/messages` with who «@» named (`to`, `mentions`,
// `people`); files travel sealed, each on its own (`onFiles`); `mission` may still be null.
export function RoomComposer({ mission, bots, memberIds, variant = "sala", typing, workingCount, onSent = null, messages = [], below = false, onJump = null, secrets = [], approvals = [], tools = null, aside = null, placeholder = null, shared = null, commands = null, think = false }) {
  const [text, setText] = useState("");
  // «/tarea», «/recordar», «/programar», «/encuesta», «/resumen» (RoomPlus.jsx): never sent as text.
  const [cmdIndex, setCmdIndex] = useState(0);
  const cmdList = commands ? roomCommandMatches(text, { shared: !!shared, mission: !!commands.missionId }) : null;
  const pickCommand = (c) => { const next = "/" + c.name + " "; setText(next); setCmdIndex(0); requestAnimationFrame(() => { inputRef.current?.focus(); inputRef.current?.setSelectionRange(next.length, next.length); }); };
  useWarmOnType(mission?.id, text);
  // «Nora está preparando el contexto» only when it lasts; her own line when she wrote one.
  const phase = useSlowPhase(typing?.verb || null);
  const typingLine = typing
    ? typing.narration ? "· " + typing.narration : typing.verb ? `está ${verbLabel(phase).toLowerCase()}${typing.detail ? " · " + typing.detail : ""}` : typing.rest
    : "";
  const [files, setFiles] = useState([]);
  const [fileError, setFileError] = useState(null);
  // «+»: files, and what the bots should use for this message (PlusMenu).
  const [plusOpen, setPlusOpen] = useState(false);
  const mirror = useRef(null);
  const pills = findMentions(text, bots).length > 0;
  const [chosen, setChosen] = useState([]);
  const toggleChosen = (key) => setChosen((list) => (list.includes(key) ? list.filter((k) => k !== key) : [...list, key]));
  // Parts of a page picked on the live panel's «Lienzo» (LivePanel.jsx): chips that go with the
  // message as refs the bot reads as context, with their capture as an attachment.
  const [regions, setRegions] = useState([]);
  const { act, busy, error } = useAction();
  const inputRef = useRef(null);
  const ordered = [...memberIds.map((id) => findBot(bots, id)), ...bots.filter((b) => b.enabled !== false && !memberIds.includes(b.id))];
  const mentions = useMentions({ value: text, setValue: setText, bots: ordered, inputRef, sources: mission?.id ? { missionId: mission.id } : null, room: shared?.view || null });
  const filePicker = useRef(null);
  const room = mission?.room || "sala";
  // «Aa»: the formatting bar (FormatBar.jsx), Markdown the bots read as is.
  const fmt = useFormatBar({ text, setText, inputRef });

  const [launched, setLaunched] = useState(0);
  // What you were writing in this room comes back; ↑ brings back what you sent before.
  useDraft(variant === "sala" && (shared?.roomId || mission?.id) ? "room:" + (shared?.roomId || mission.id) : null, text, setText);
  const historyKey = useInputHistory(messages, text, setText);
  const working = WORKING.includes(mission?.status);
  const roomMode = mission?.queueMode || "steer";
  // Ctrl+Enter: this one message with the other mode (reorient ⇄ wait for them).
  const otherMode = roomMode === "steer" ? "followup" : "steer";
  const send = async (e, { other = false } = {}) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || busy || shared?.disabled) return;
    if (commands && /^\/[a-zñ]+(\s|$)/i.test(body)) {
      await act(async () => { if (await runRoomCommand(body, commands)) setText(""); });
      return;
    }
    setLaunched((n) => n + 1);
    if (shared) {
      // With people: it leaves through the room (the mailbox), naming who «@» picked.
      const who = mentions.picks, pickedRefs = mentions.refs, kept = chosen, keptRegions = regions;
      const targets = mentionTargets(body, who);
      // A room with people carries no refs: a picked part goes as one line everyone can read.
      const said = keptRegions.length ? body + "\n\n" + keptRegions.map((r) => regionText(r.body)).join("\n") : body;
      setText("");
      setChosen([]);
      setRegions([]);
      mentions.clearRefs();
      mentions.clearPicks();
      onSent?.();
      await act(async () => {
        try {
          shared.onSent?.(await post(`/rooms/${encodeURIComponent(shared.roomId)}/messages`, { text: said, ...targets, ...(other && working ? { mode: otherMode } : {}), ...turnBody(kept), ...(pickedRefs.length ? { refs: mentions.refsBody().refs } : {}) }));
        } catch (error) {
          setText(body);
          setChosen(kept);
          setRegions(keptRegions);
          mentions.restoreRefs(pickedRefs);
          mentions.restorePicks(who);
          throw error;
        }
      });
      return;
    }
    // Shown at once and the box is free again. If it fails it stays, marked «No se envió»
    // with Reintentar (with attachments, they go back to the box).
    const keptRegions = regions;
    const shots = keptRegions.map((r) => r.image).filter(Boolean).map(({ preview: _p, ...f }) => f);
    const sent = [...files, ...shots].slice(0, 5);
    const path = `/missions/${mission.id}`;
    const temp = showSent(path, body, sent);
    const refs = [...(mentions.refsBody().refs || []), ...keptRegions.map((r) => r.body)].slice(0, 6);
    const extra = { ...turnBody(chosen), ...(refs.length ? { refs } : {}) };
    const picked = mentions.refs;
    setText("");
    setFiles([]);
    setChosen([]);
    setRegions([]);
    mentions.clearRefs();
    onSent?.();
    await act(async () => {
      try {
        await post(path + "/messages", { text: body, ...(sent.length ? { attachments: sent } : {}), ...(other && working ? { mode: otherMode } : {}), ...extra });
      } catch (error) {
        if (!sent.length && !picked.length && !keptRegions.length) return failSent(path, temp, error.message);
        unshowSent(path, temp);
        setText(body);
        setFiles(files);
        setRegions(keptRegions);
        mentions.restoreRefs(picked);
        throw error;
      }
    });
  };
  const stopAll = () => (mission?.id ? act(() => post(`/missions/${mission.id}/control`, { action: "pause" })) : undefined);
  // With people a file travels sealed, on its own (never as an attachment of the message).
  const shareFiles = (list) => { if (list?.length) shared?.onFiles?.([...list].slice(0, 5)); };
  const sharedDrop = shared ? {
    onDragOver: (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) e.preventDefault(); },
    onDrop: (e) => { if (!e.dataTransfer?.files?.length) return; e.preventDefault(); shareFiles(e.dataTransfer.files); },
  } : null;
  useEffect(() => {
    const onQuote = (e) => {
      if (e.detail?.missionId !== mission?.id) return;
      setText((t) => asQuote(e.detail.text) + t);
      requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
    };
    window.addEventListener("colmena:quote", onQuote);
    const onRegion = (e) => {
      if (!mission?.id || e.detail?.missionId !== mission.id || !e.detail.body) return;
      const key = e.detail.body.source + "|" + e.detail.body.selector + "|" + Date.now();
      setRegions((list) => [...list, { key, body: e.detail.body, image: e.detail.image || null }].slice(-3));
      requestAnimationFrame(() => inputRef.current?.focus());
    };
    window.addEventListener(CANVAS_EVENT, onRegion);
    return () => { window.removeEventListener("colmena:quote", onQuote); window.removeEventListener(CANVAS_EVENT, onRegion); };
  }, [mission?.id]);
  const addFiles = useCallback((picked) => { setFileError(null); setFiles((prev) => [...prev, ...picked].slice(0, 5)); }, []);
  const drop = useFileDrop(addFiles, setFileError, { pasteCards: true });
  const inlinePasted = (i) => {
    const f = files[i];
    setFiles(files.filter((_, j) => j !== i));
    setText((t) => (t.trim() ? t.replace(/\s*$/, "\n\n") : "") + f.content);
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const attach = async () => {
    setFileError(null);
    try {
      const picked = await pickFiles();
      setFiles((prev) => [...prev, ...picked].slice(0, 5));
    } catch (err) {
      setFileError(err.message);
    }
  };
  const suggestions = !text.trim() && !WORKING.includes(mission?.status) ? mission?.suggestions || [] : [];
  const pickSuggestion = (t) => {
    setText(t);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const onKeyDown = (e) => {
    if (cmdList?.length) {
      if (e.key === "ArrowDown") { e.preventDefault(); setCmdIndex((cmdIndex + 1) % cmdList.length); return; }
      if (e.key === "ArrowUp") { e.preventDefault(); setCmdIndex((cmdIndex - 1 + cmdList.length) % cmdList.length); return; }
      if (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey)) { e.preventDefault(); pickCommand(cmdList[cmdIndex] || cmdList[0]); return; }
    }
    if (mentions.handleKey(e)) return;
    if (fmt.onKey(e)) return;
    if (historyKey(e)) return;
    if (e.key === "Tab" && !e.shiftKey && !text && suggestions.length) {
      e.preventDefault();
      pickSuggestion(suggestions[0]);
      return;
    }
    // Esc in an empty box pauses the bots at work (nothing is lost; «Reanudar» goes on).
    if (e.key === "Escape" && working && !text.trim()) {
      e.preventDefault();
      stopAll();
      return;
    }
    // Any other Esc leaves the box for the messages (lib/messageKeys.js).
    if (leaveComposer(e)) return;
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (e.repeat) return; // holding Enter never sends twice
      send(e, { other: e.ctrlKey || e.metaKey });
    }
  };

  if (variant === "live") {
    return (
      <form onSubmit={send} style={{ position: "sticky", bottom: "0", padding: "4px clamp(16px, 3vw, 28px) 20px", background: "var(--c-card)" }}>
        <p style={{ margin: "0 0 8px", display: "flex", alignItems: "center", gap: "8px", fontSize: "var(--t-meta)", color: "var(--c-text-2)" }}>
          <Dots name="dots" />
          {`${workingCount} ${workingCount === 1 ? "bot trabajando" : "bots trabajando"}`}
          <QueueModeHint mission={mission} />
        </p>
        <div className="c-ring" style={{ position: "relative", border: "2px solid var(--c-text)", borderRadius: "var(--r-xl)", padding: "12px 12px 12px 16px", display: "flex", alignItems: "center", gap: "8px" }}>
          {mentions.menu}
          <label style={{ flex: "1", display: "flex" }}>
            <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Mensaje a la sala"}</span>
            <input className="c-bare" ref={inputRef} type="text" placeholder={`Mensaje a #${room}`} {...mentions.inputProps} onKeyDown={onKeyDown} style={{ flex: "1", minWidth: "0", height: "40px", border: "0", background: "transparent", fontSize: "var(--t-body)" }} />
          </label>
          <MicButton onText={appendDictation(setText)} target={inputRef} scope={mission?.id} />
          <button type="submit" aria-label="Enviar" title="Enviar (Enter)" disabled={busy} className="c-press" style={{ width: "48px", height: "44px", display: "grid", placeItems: "center", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "2px solid var(--c-text)", borderRadius: "var(--r-md)", cursor: "pointer" }}>
            <span key={launched} className={launched ? "c-launch" : undefined} style={{ display: "grid" }}><ArrowUp size={17} strokeWidth={2.4} aria-hidden="true" /></span>
          </button>
        </div>
        <ErrorLine style={{ marginTop: "8px" }}>{error}</ErrorLine>
      </form>
    );
  }

  // Who the message is for (design/v4 › the chip): the whole room, one of the bots here (an «@»
  // at the start, so the mention rules decide as always) or «Solo para mí» (the aside).
  const addressable = memberIds.map((id) => findBot(bots, id)).filter((b) => b && b.enabled !== false);
  const lead = /^@(\S+)\s/.exec(text);
  const addressed = lead ? addressable.find((b) => b.name.toLowerCase() === lead[1].toLowerCase()) || null : null;
  const addressTo = (bot) => {
    const rest = addressed ? text.slice(lead[0].length) : text;
    setText(bot ? `@${bot.name} ${rest}` : rest);
    if (bot) mentions.address?.(bot);
    requestAnimationFrame(() => { const el = inputRef.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  };
  const insertAtCaret = (s) => {
    const el = inputRef.current;
    const at = el?.selectionStart ?? text.length, end = el?.selectionEnd ?? at;
    setText(text.slice(0, at) + s + text.slice(end));
    requestAnimationFrame(() => { el?.focus(); el?.setSelectionRange(at + s.length, at + s.length); });
  };

  return (
    <form onSubmit={send} {...(sharedDrop || drop.props)} style={{ position: "sticky", bottom: "0", padding: "0 0 18px", background: "transparent" }}>
      {shared ? <input ref={filePicker} type="file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.xlsx,.pptx,.txt,.md,.csv" onChange={(e) => { shareFiles(e.target.files); e.target.value = ""; }} /> : null}
      <NewBelow show={below} onClick={onJump} />
      {secrets.map((a) => <SecretPrompt key={a.id} approval={a} bots={bots} />)}
      <InlineApprovals approvals={approvals} bots={bots} />
      <Suggestions list={suggestions} onPick={pickSuggestion} />
      {shared?.above || null}
      {plusOpen ? <div style={{ position: "relative" }}><PlusMenu open onClose={() => { setPlusOpen(false); requestAnimationFrame(() => inputRef.current?.focus()); }} onFiles={shared ? () => filePicker.current?.click() : attach} onCapture={shared ? null : (file) => addFiles([file])} onError={setFileError} chosen={chosen} onToggle={toggleChosen} text={text} botId={memberIds?.length === 1 ? memberIds[0] : null} /></div> : <div style={{ position: "relative" }}>{mentions.menu}</div>}
      <FormatBar bar={fmt} />
      {cmdList?.length ? <div style={{ position: "relative" }}><CommandList items={cmdList} index={Math.min(cmdIndex, cmdList.length - 1)} onPick={pickCommand} /></div> : null}
      {mentions.chips.length || chosen.length || files.length ? (
        <div style={{ display: "flex", flexWrap: "wrap", gap: "6px", margin: "0 0 8px" }}>
          {mentions.chips.map((ch) => (
            <span key={ch.key} className="c-pop" style={{ display: "inline-flex", alignItems: "center", gap: "7px", maxWidth: "100%", height: "30px", padding: "0 4px 0 8px", borderRadius: "var(--r-sm)", background: "var(--c-sunken)", border: "1px solid var(--c-line)", fontSize: "var(--t-meta)", fontWeight: 600 }}>
              {ch.icon}
              <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{ch.label}</span>
              <button type="button" onClick={() => mentions.removeRef(ch.key)} aria-label={"Quitar " + ch.label} className="c-hit" style={{ width: "24px", height: "24px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-xs)", background: "transparent", cursor: "pointer", color: "var(--c-text-3)" }}>
                <X size={12} strokeWidth={2.6} aria-hidden="true" />
              </button>
            </span>
          ))}
          {chosenChips(think ? chosen.filter((k) => k !== "deep") : chosen).map((ch) => (
            <span key={ch.key} className="c-pop" style={{ display: "inline-flex", alignItems: "center", gap: "4px", height: "30px", padding: "0 4px 0 10px", borderRadius: "var(--r-sm)", background: "var(--c-sunken)", border: "1px solid var(--c-line)", fontSize: "var(--t-meta)", fontWeight: 600 }}>
              {ch.label}
              <button type="button" onClick={() => setChosen((list) => list.filter((k) => k !== ch.key))} aria-label={"Quitar " + ch.label} className="c-hit" style={{ width: "24px", height: "24px", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-xs)", background: "transparent", cursor: "pointer", color: "var(--c-text-3)" }}>
                <X size={12} strokeWidth={2.6} aria-hidden="true" />
              </button>
            </span>
          ))}
          {files.map((f, i) => <span key={f.name + ":" + i} className="c-pop" style={{ display: "inline-flex", maxWidth: "100%" }}>{f.pasted ? <PastedCard file={f} onInline={() => inlinePasted(i)} onRemove={() => setFiles(files.filter((_, j) => j !== i))} /> : <FileChip file={f} onRemove={() => setFiles(files.filter((_, j) => j !== i))} />}</span>)}
        </div>
      ) : null}
      {/* One bar (design/v4 › .cbox): who it is for · attach, emoji · the text · dictation, send. */}
      <div className="v4-cbox c-composer-card" style={{ position: "relative" }}>{drop.dragging && !shared ? <div aria-hidden="true" style={{ ...dropOverlay, borderRadius: "var(--r-md)" }}>Suelta aquí para adjuntar</div> : null}
        {/* Parts picked on the canvas: inside the card, on their own row above the text. */}
        {regions.length ? <div className="sala-regions">
            {regions.map((r) => (
              <span key={r.key} className="sala-region c-pop" title={r.body.selector || r.body.label}>
                {r.image?.preview ? <img src={r.image.preview} alt="" /> : <BoundingBox size={15} aria-hidden="true" style={{ color: "var(--c-accent-ink)" }} />}
                <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.body.label}</span>
                <button type="button" onClick={() => setRegions((list) => list.filter((x) => x.key !== r.key))} aria-label={"Quitar la zona " + r.body.label} className="c-hit" style={{ width: "24px", height: "24px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-xs)", background: "transparent", cursor: "pointer", color: "var(--c-text-3)" }}>
                  <X size={12} strokeWidth={2.6} aria-hidden="true" />
                </button>
              </span>
            ))}
          </div> : null}
        <AddressChip bots={addressable} current={addressed} aside={aside} shared={!!shared} onAll={() => { if (aside?.on) aside.toggle(); addressTo(null); }} onBot={(b) => { if (aside?.on) aside.toggle(); addressTo(b); }} />
        {tools && !aside ? tools : null}
        <span className="v4-csep" aria-hidden="true" />
        <button type="button" className="v4-ib" data-plus-toggle="" aria-label={shared ? "Adjuntar o elegir herramientas" : "Adjuntar archivos, herramientas o apps"} aria-haspopup="menu" aria-expanded={plusOpen ? "true" : "false"} title={shared ? "Compartir un archivo, o elegir herramientas para tus bots" : "Añadir archivos, herramientas o apps"} onClick={() => setPlusOpen((v) => !v)}>
          <Paperclip size={18} />
        </button>
        <EmojiButton onPick={insertAtCaret} />
        <FormatToggle bar={fmt} />
        <label style={{ flex: "1 1 auto", display: "flex", position: "relative", minWidth: 0, alignSelf: "center" }}>
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{placeholder ? placeholder.split(" · ")[0] : "Mensaje a la sala"}</span>
          {/* «@Vera» as a pill while you write (MentionMirror behind the textarea). */}
          {pills ? <MentionMirror ref={mirror} value={text} bots={bots} style={{ padding: "5px 6px", fontSize: "var(--t-read)", lineHeight: "1.4" }} /> : null}
          <textarea className="c-bare" ref={inputRef} rows={1} enterKeyHint="send" autoCapitalize="sentences" placeholder={placeholder || `Mensaje en #${room} · @ para nombrar a alguien`} {...mentions.inputProps} onKeyDown={onKeyDown} disabled={shared?.disabled || undefined} maxLength={shared ? 8000 : undefined}
            onInput={shared?.onTyping ? () => shared.onTyping() : undefined}
            onScroll={(e) => { if (mirror.current) mirror.current.scrollTop = e.currentTarget.scrollTop; }}
            style={{ position: "relative", flex: "1", minWidth: 0, resize: "none", border: "0", fontSize: "var(--t-read)", lineHeight: "1.4", padding: "5px 6px", background: "transparent", color: "var(--c-text)", fieldSizing: "content", minHeight: "32px", maxHeight: "200px", ...(pills ? { color: "transparent", caretColor: "var(--c-text)" } : {}) }} />
        </label>
        {think ? (
          <MenuButton label={"Piensa: " + (chosen.includes("deep") ? "a fondo" : "normal") + ". Cambiar"} menuLabel="Cuánto piensa para este mensaje" placement="top-end" className="sala-think" buttonProps={{ "data-on": chosen.includes("deep") ? "true" : "false" }}
            items={() => [{ label: "Normal", hint: "Responde a su ritmo", radio: true, checked: !chosen.includes("deep"), onSelect: () => { if (chosen.includes("deep")) toggleChosen("deep"); } }, { label: "A fondo", hint: "Razona más antes de responder", radio: true, checked: chosen.includes("deep"), onSelect: () => { if (!chosen.includes("deep")) toggleChosen("deep"); } }]}>
            <Brain size={15} aria-hidden="true" /><span className="sala-think-l">{"Piensa:"}</span><span>{chosen.includes("deep") ? "a fondo" : "normal"}</span><ChevronDown size={12} aria-hidden="true" />
          </MenuButton>
        ) : null}
        <MicButton onText={appendDictation(setText)} target={inputRef} scope={mission?.id} size={32} style={{ borderRadius: "var(--r-sm)" }} />
        {/* Always the same square: what a message does while they work is said in the line below. */}
        <button type="submit" aria-label={working ? `Enviar: ${SEND_LABEL[roomMode].toLowerCase()}` : "Enviar"} title={working ? SEND_LABEL[roomMode] + " (Intro)" : "Enviar (Intro)"} disabled={busy || !text.trim()} className="v4-send c-press">
          <span key={launched} className={launched ? "c-launch" : undefined} style={{ display: "grid" }}><PaperPlaneRight size={18} weight="fill" /></span>
        </button>
      </div>
      {/* One line under the bar, always there (its height never changes): who is at work and
          what they do on the left; what Intro does, or how to pause them, on the right. */}
      <div className="room-status-line">
        {typing ? (
          <span role="status" style={{ display: "inline-flex", alignItems: "center", gap: "8px", minWidth: 0 }}>
            {/* V2Sala: a bot at work is its own small shape, breathing (dots are for people typing). */}
            {typing.bot ? <BotFace bot={typing.bot} size={16} state="work" decorative alive /> : <Dots />}
            {typing.name ? <span>{typing.name}</span> : null}
            <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{typingLine}</span>
          </span>
        ) : null}
        <span style={{ flex: "1" }} />
        {working ? <QueueModeHint mission={mission} /> : null}
        <span className="r-hide-touch" style={{ flex: "none", color: "var(--c-text-4)", whiteSpace: "nowrap" }}>
          {text.trim()
            ? working ? `Ctrl+Intro: ${SEND_LABEL[otherMode].toLowerCase()}` : "Mayús+Intro, nueva línea"
            : working ? "Esc para pausarlos" : ""}
        </span>
      </div>
      {shared && requestHint(text, mentions.picks) ? <p role="status" style={{ margin: "8px 4px 0", fontSize: "var(--t-meta)", color: "var(--c-text-3)" }}>{requestHint(text, mentions.picks) + "."}</p> : null}
      <ErrorLine style={{ marginTop: "8px" }}>{error || fileError}</ErrorLine>
    </form>
  );
}

/* ───────────── side panels ───────────── */

/** A side panel on its own (an <aside> with its edge) or as a tab of the SideDock («bare»). */
function PanelFrame({ bare, label, style, children }) {
  if (bare) return <div aria-label={label} style={{ flex: "1 1 auto", display: "flex", flexDirection: "column", minHeight: "100%" }}>{children}</div>;
  return <aside aria-label={label} className="c-slide-in" style={style}>{children}</aside>;
}

function PanelHead({ title, sub, onClose, closeLabel }) {
  return (
    <div style={{ minHeight: "60px", padding: "8px 10px 8px 20px", borderBottom: "1px solid var(--c-line)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: "10px" }}>
      {sub ? (
        <div style={{ display: "flex", flexDirection: "column", gap: "2px" }}>
          <strong style={{ font: "700 var(--t-lead)/1.1 'Bricolage Grotesque', sans-serif" }}>{title}</strong>
          <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{sub}</span>
        </div>
      ) : (
        <strong style={{ font: "700 var(--t-lead)/1.1 'Bricolage Grotesque', sans-serif" }}>{title}</strong>
      )}
      <button type="button" className="rm-focus" aria-label={closeLabel} onClick={onClose} style={{ width: "40px", height: "40px", display: "grid", placeItems: "center", background: "transparent", border: "0", borderRadius: "var(--r-md)", cursor: "pointer" }}>
        <X size={16} strokeWidth={2.2} aria-hidden="true" />
      </button>
    </div>
  );
}

/** «Hilo entre bots» panel + «Corrígeles o dales una pista…». */
/** A message's thread (Slack «Respuestas»): the message, its replies and a reply box. */
export function RepliesPanel({ mission, messages, steps = [], bots, parentId, onClose, bare = false }) {
  const resize = usePanelWidth("room");
  const [text, setText] = useState("");
  const { act, busy, error } = useAction();
  const parent = messages.find((m) => m.id === parentId);
  const replies = messages.filter((m) => m.replyTo === parentId);
  const writing = steps.filter((s) => s.replyTo === parentId && !["completed", "failed"].includes(s.status));
  const texts = useLiveSelector((live) => writing.map((s) => live[s.id]?.text || ""), (a, b) => a.length === b.length && a.every((t, i) => t === b[i]));
  const streaming = writing.map((s, i) => ({ step: s, text: texts[i] || "" }));
  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body || busy) return;
    await act(async () => {
      await post(`/missions/${mission.id}/messages`, { text: body, replyTo: parentId });
      setText("");
    });
  };
  const row = (m) => {
    const user = m.role === "user";
    const bot = user ? null : findBot(bots, m.botId || "atlas");
    return (
      <div key={m.id} style={{ display: "grid", gridTemplateColumns: "30px 1fr", gap: "10px" }}>
        {user ? <UserAvatar size={30} /> : <BotAvatar bot={bot} size={30} />}
        <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
          <span style={{ fontSize: "var(--t-meta)" }}><strong>{user ? "Tú" : bot.name}</strong>{" "}<span style={{ color: "var(--c-text-3)" }}>{m.at ? time(m.at) : ""}</span></span>
          {user ? <p style={{ margin: 0, fontSize: "var(--t-ui)", lineHeight: "1.5", whiteSpace: "pre-wrap" }}>{m.text}</p> : <Markdown text={m.text} size={14} mentions={bots.map((b) => b.name)} />}
        </div>
      </div>
    );
  };
  return (
    <PanelFrame bare={bare} label="Hilo de un mensaje" style={{ ...{ flex: "1 1 380px", minWidth: "0", background: "var(--c-sunken)", borderLeft: "1px solid var(--c-line)", display: "flex", flexDirection: "column" }, ...resize.style }}>
      {bare ? null : resize.handle}
      {bare ? null : <PanelHead title="Hilo" sub={`# ${mission?.room || "sala"}`} onClose={onClose} closeLabel="Cerrar el hilo" />}
      <div style={{ flex: "1", minHeight: "0", overflowY: "auto", padding: "16px 20px", display: "flex", flexDirection: "column", gap: "16px" }}>
        {parent ? row(parent) : <p style={{ margin: 0, fontSize: "var(--t-ui)", color: "var(--c-text-2)" }}>Este mensaje ya no está.</p>}
        <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>
          <span>{replies.length ? (replies.length === 1 ? "1 respuesta" : replies.length + " respuestas") : "Aún sin respuestas"}</span>
          <span style={{ flex: "1", height: "1px", background: "var(--c-line)" }} />
        </div>
        {replies.map(row)}
        {streaming.map(({ step, text: t }) => {
          const bot = findBot(bots, step.botId);
          return (
            <div key={step.id} style={{ display: "grid", gridTemplateColumns: "30px 1fr", gap: "10px" }}>
              <BotAvatar bot={bot} size={30} />
              <div style={{ minWidth: 0 }}>
                <span style={{ fontSize: "var(--t-meta)" }}><strong>{bot.name}</strong>{" "}<span style={{ color: "var(--c-text-3)" }}>{step.status === "running" ? "escribiendo…" : "responderá aquí en cuanto pueda"}</span></span>
                {t ? <Markdown text={t} size={14} /> : null}
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={send} style={{ padding: "12px 16px 20px", borderTop: "1px solid var(--c-line)", display: "flex", flexDirection: "column", gap: "8px", background: "var(--c-sunken)" }}>
        <label style={{ display: "flex", alignItems: "flex-end", gap: "8px", padding: "6px 6px 6px 12px", background: "var(--c-card)", border: "2px solid var(--c-text)", borderRadius: "var(--r-lg)" }}>
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Responder en el hilo"}</span>
          <textarea className="c-bare" rows="2" value={text} autoFocus onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) send(e); }} placeholder="Responder en el hilo…" style={{ flex: "1", minWidth: "0", resize: "none", border: "0", fontSize: "var(--t-ui)", lineHeight: "1.5", background: "transparent", padding: "4px 0" }} />
          <button type="submit" aria-label="Responder" disabled={busy || !text.trim()} style={{ width: "40px", height: "40px", flex: "none", display: "grid", placeItems: "center", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "2px solid var(--c-text)", borderRadius: "var(--r-md)", cursor: "pointer", opacity: busy || !text.trim() ? 0.55 : 1 }}>
            <ArrowUp size={16} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </label>
        {error ? <ErrorLine>{error}</ErrorLine> : <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{"La respuesta se queda en este hilo; no interrumpe la sala."}</span>}
      </form>
    </PanelFrame>
  );
}

export function ThreadPanel({ mission, thread, bots, onClose, bare = false }) {
  const resize = usePanelWidth("room");
  const [all, setAll] = useState(false);
  const [text, setText] = useState("");
  const { act, busy, error } = useAction();
  const shown = all ? thread : thread.slice(-5);
  const send = async (e) => {
    e.preventDefault();
    const body = text.trim();
    if (!body) return;
    await act(async () => {
      await post(`/missions/${mission.id}/thread`, { text: body });
      setText("");
    });
  };
  return (
    <PanelFrame bare={bare} label="Hilo entre bots" style={{ ...{ flex: "1 1 360px", minWidth: "0", background: "var(--c-sunken)", borderLeft: "1px solid var(--c-line)", display: "flex", flexDirection: "column" }, ...resize.style }}>
      {bare ? null : resize.handle}
      <div style={bare ? { display: "flex", flexDirection: "column", flex: "1 1 auto" } : { position: "sticky", top: "0", maxHeight: "100vh", overflowY: "auto", display: "flex", flexDirection: "column", flex: "0 1 auto" }}>
      {bare ? null : <PanelHead title="Hilo entre bots" sub={`# ${mission?.room || "sala"}`} onClose={onClose} closeLabel="Cerrar hilo" />}
      <div style={{ flex: "1", padding: "16px 20px", display: "flex", flexDirection: "column", gap: "16px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>
          <span>
            {thread.length === 0
              ? "Aún no han hablado entre ellos"
              : thread.length > 5 && !all
                ? `${thread.length} respuestas · se muestran las 5 últimas`
                : `${thread.length} ${thread.length === 1 ? "respuesta" : "respuestas"}`}
          </span>
          <span style={{ flex: "1", height: "1px", background: "var(--c-line)" }} />
          {thread.length > 5 ? (
            <button type="button" className="rm-focus" onClick={() => setAll(!all)} style={{ padding: "0", background: "transparent", border: "0", cursor: "pointer", fontSize: "var(--t-caption)", fontWeight: "600", color: "var(--c-accent-ink)" }}>{all ? "Ver las últimas" : "Ver todas"}</button>
          ) : null}
        </div>
        {shown.map((t, i) => {
          const user = t.from === "user";
          const bot = user ? null : findBot(bots, t.from);
          const to = t.to ? findBot(bots, t.to) : null;
          const body = to && !String(t.text || "").includes("@" + to.name) ? `@${to.name} ${t.text}` : t.text;
          return (
            <div key={t.id || i} style={{ display: "grid", gridTemplateColumns: "30px 1fr", gap: "10px" }}>
              {user ? <UserAvatar size={30} /> : <BotAvatar bot={bot} size={30} />}
              <div style={{ display: "flex", flexDirection: "column", gap: "4px", minWidth: "0" }}>
                <span style={{ fontSize: "var(--t-meta)" }}>
                  <strong>{user ? "Tú" : bot.name}</strong>
                  {" "}
                  <span style={{ color: "var(--c-text-3)" }}>{time(t.at)}</span>
                </span>
                <Markdown text={body} size={14} mentions={bots.map((b) => b.name)} />
              </div>
            </div>
          );
        })}
      </div>
      <form onSubmit={send} style={{ padding: "12px 16px 20px", borderTop: "1px solid var(--c-line)", display: "flex", flexDirection: "column", gap: "8px", position: "sticky", bottom: "0", background: "var(--c-sunken)" }}>
        <label style={{ display: "flex", alignItems: "center", gap: "8px", padding: "4px 4px 4px 12px", background: "var(--c-card)", border: "1.5px solid var(--c-line-strong)", borderRadius: "var(--r-md)" }}>
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Responder en el hilo"}</span>
          <input className="c-bare" type="text" value={text} onChange={(e) => setText(e.target.value)} placeholder="Corrígeles o dales una pista…" style={{ flex: "1", minWidth: "0", height: "40px", border: "0", background: "transparent", fontSize: "var(--t-ui)" }} />
          <button type="submit" aria-label="Enviar al hilo" disabled={busy} style={{ width: "40px", height: "40px", display: "grid", placeItems: "center", background: "var(--c-btn)", color: "var(--c-btn-text)", border: "0", borderRadius: "var(--r-sm)", cursor: "pointer" }}>
            <ArrowRight size={16} strokeWidth={2.4} aria-hidden="true" />
          </button>
        </label>
        {error ? <ErrorLine>{error}</ErrorLine> : <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{"Los bots leen el hilo y ajustan su trabajo."}</span>}
      </form>
      </div>
    </PanelFrame>
  );
}

/** Progress panel: one row per step and its state (Sala mockup «Progreso»). */
export function ProgressPanel({ mission, steps, pending, activity, bots, onClose, bare = false }) {
  const resize = usePanelWidth("room");
  const work = steps.filter((s) => s.kind !== "plan");
  const waitingBots = new Set(pending.map((a) => a.botId));
  return (
    <PanelFrame bare={bare} label="Progreso de la sala" style={{ ...{ flex: "1 1 360px", minWidth: "0", background: "var(--c-sunken)", borderLeft: "1px solid var(--c-line)", display: "flex", flexDirection: "column" }, ...resize.style }}>
      {bare ? null : resize.handle}
      <div style={bare ? { display: "flex", flexDirection: "column", flex: "1 1 auto" } : { position: "sticky", top: "0", maxHeight: "100vh", overflowY: "auto", display: "flex", flexDirection: "column", flex: "0 1 auto" }}>
      {bare ? null : <PanelHead title="Progreso" onClose={onClose} closeLabel="Cerrar progreso" />}
      <div style={{ padding: "16px 20px", display: "flex", flexDirection: "column", gap: "8px" }}>
        {work.length === 0 ? (
          <p style={{ margin: "0", fontSize: "var(--t-ui)", lineHeight: "1.5", color: "var(--c-text-2)" }}>{`${coordinatorName(bots)} aún no ha repartido el trabajo.`}</p>
        ) : null}
        {work.map((s) => {
          const bot = findBot(bots, s.botId);
          const avatar = <BotAvatar bot={bot} size={24} />;
          const title = <span style={{ flex: "1", minWidth: "0" }}>{s.title || bot.name}</span>;
          if (s.status === "waiting" || (waitingBots.has(s.botId) && !DONE_STEP.has(s.status))) {
            return (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "52px", padding: "0 12px", background: "var(--c-honey-soft)", border: "2px solid var(--c-text)", borderRadius: "var(--r-md)", fontSize: "var(--t-ui)" }}>
                {avatar}{title}<strong style={{ fontSize: "var(--t-meta)" }}>{"Te espera"}</strong>
              </div>
            );
          }
          if (DONE_STEP.has(s.status)) {
            return (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "52px", padding: "0 12px", background: "var(--c-card)", border: "1px solid var(--c-line)", borderRadius: "var(--r-md)", fontSize: "var(--t-ui)" }}>
                {avatar}{title}
                <span style={{ display: "flex", alignItems: "center", gap: "4px", fontSize: "var(--t-meta)", color: "var(--c-ok-ink)", fontWeight: "600" }}>
                  <Check size={14} strokeWidth={2.6} aria-hidden="true" />
                  {"Hecho"}
                </span>
              </div>
            );
          }
          if (BLOCKED_STEP.has(s.status)) {
            return (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "52px", padding: "0 12px", background: "var(--c-error-soft)", border: "1px solid var(--c-error)", borderRadius: "var(--r-md)", fontSize: "var(--t-ui)" }}>
                {avatar}{title}<strong style={{ fontSize: "var(--t-meta)", color: "var(--c-error)" }}>{"Bloqueado"}</strong>
              </div>
            );
          }
          if (ACTIVE_STEP.has(s.status)) {
            const now = activity.find((a) => a.botId === s.botId);
            const lastStepActivity = (s.activity || [])[s.activity?.length - 1];
            const detail = now?.detail || now?.verb || lastStepActivity?.text || "En marcha";
            return (
              <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "52px", padding: "0 12px", background: "var(--c-card)", border: "1px solid var(--c-line)", borderRadius: "var(--r-md)", fontSize: "var(--t-ui)" }}>
                {avatar}{title}<span style={{ fontSize: "var(--t-meta)", color: "var(--c-text-2)", textAlign: "right", maxWidth: "45%" }}>{detail}</span>
              </div>
            );
          }
          return (
            <div key={s.id} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "52px", padding: "0 12px", border: "1px dashed var(--c-line-strong)", borderRadius: "var(--r-md)", fontSize: "var(--t-ui)" }}>
              {avatar}{title}<span style={{ fontSize: "var(--t-meta)", color: "var(--c-text-2)" }}>{"Pendiente"}</span>
            </div>
          );
        })}
        <a href={`/encargo/${mission.id}`} style={{ marginTop: "8px", fontSize: "var(--t-ui)", fontWeight: "600", color: "var(--c-accent-ink)" }}>{"Ver la línea de tiempo completa"}</a>
      </div>
      </div>
    </PanelFrame>
  );
}

/** «Ver 240 mensajes anteriores»: loads the rest of a long room and keeps your reading place. */
export function OlderMessages({ count, onShow }) {
  const [busy, setBusy] = useState(false);
  if (!count) return null;
  const show = async () => {
    if (busy) return;
    setBusy(true);
    const root = document.scrollingElement || document.documentElement;
    const before = root.scrollHeight;
    try {
      await onShow();
      requestAnimationFrame(() => requestAnimationFrame(() => window.scrollBy(0, root.scrollHeight - before)));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div style={{ display: "flex", justifyContent: "center", padding: "4px 0 12px" }}>
      <button type="button" className="rm-focus" onClick={show} disabled={busy} aria-busy={busy ? "true" : undefined}
        style={{ height: "34px", padding: "0 14px", background: "var(--c-card)", border: "1px solid var(--c-line)", borderRadius: "var(--r-pill)", cursor: busy ? "wait" : "pointer", fontSize: "var(--t-meta)", fontWeight: "600", color: "var(--c-text)" }}>
        {busy ? "Cargando…" : count === 1 ? "Ver el mensaje anterior" : `Ver mensajes anteriores · quedan ${count.toLocaleString("es-ES")}`}
      </button>
    </div>
  );
}

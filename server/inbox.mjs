// The Bandeja: one place for everything that is for you (docs/SCREENS.md › Bandeja).
//
// Two kinds of item, read as one list:
//   - «Te necesita» (`need`): the one list of what waits for you (server/waiting.mjs), live:
//     approvals and red lines, questions of your bots, a plan or a choice, notes of the bot that
//     watches your apps, another person's request to your bot (an errand, a room request, «add
//     this person»), a teammate's routine whose red line you decide, a routine's red lines left
//     for later, and failed work. They leave when they are decided (approvals cannot be marked
//     done without a decision); failed work and a routine that cannot run can be marked done.
//   - «Menciones» and «Hilos» (`mention`, `thread`): kept here, one record each (`inbox`):
//     another person naming you in a room, a group or a direct message, and replies in a thread
//     you are in (you started it, you replied, you were named), including your bots' answers in
//     the thread of a message of yours (server/bot-threads.mjs). One record per thread: a new
//     reply brings it back to the top, unread, also after «Hecho».
//
// Paging thousands: each record sits in a bucket by state, kind and read mark, written in
// `shareId` («inbox:open:mention:u»), so a page and a count are one walk of the (kind,
// shareId, at) index (Store#ordered, Store#count), also in an encrypted database. `missionId`
// holds «inbox:<room>» for the room's index (marking a room read). The newest first; what needs
// you comes first in «Todo», the oldest first, as on Inicio.
//
// Only this computer's own items are here: the mentions of YOUR address, threads YOU are in,
// your bots' requests. Nothing of another person's Colmena is ever read or listed.
import { createHash } from "node:crypto";
import { now } from "./store.mjs";
import { waitingItems, needKey, heldInInbox } from "./waiting.mjs";
import { isSnoozed, snoozeProblem } from "./snooze.mjs";
import { isExternalApproval } from "./state.mjs";
import { missionHref, placeName } from "./mission-kind.mjs";

export const INBOX_PAGE = 50;
export const INBOX_MAX_PAGE = 200;
export const FILTERS = Object.freeze(["todo", "necesita", "menciones", "hilos"]);
// «result»: what a routine left in the Bandeja (its `output: "bandeja"`, server/routine-templates.mjs).
const KINDS = { menciones: ["mention"], hilos: ["thread"], todo: ["mention", "thread", "result"], necesita: [] };
const clip = (s, n) => { const t = String(s ?? "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t; };
// A routine's answer as the Bandeja shows it (plain text, line breaks kept): Markdown marks out.
const plainResult = (text) => {
  const t = String(text ?? "").replace(/\*\*|__|`/g, "").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*]\s+/gm, "• ").replace(/\n{3,}/g, "\n\n").trim();
  return t.length > 1200 ? t.slice(0, 1199).trimEnd() + "…" : t;
};
const first = (name) => String(name || "Alguien").trim().split(/\s+/)[0] || "Alguien";
const bucket = (state, kind, unread = false) => `inbox:${state}:${kind}:${unread ? "u" : "r"}`;
const roomIndex = (roomId) => "inbox:" + roomId;

export class InboxError extends Error {
  constructor(message, status = 400) { super(message); this.status = status; }
}

/** The cursor of a page: opaque to whoever pages ({n: needs already given, at, id}). */
export const encodeCursor = (c) => Buffer.from(JSON.stringify(c)).toString("base64url");
export function decodeCursor(text) {
  if (!text) return null;
  try {
    const c = JSON.parse(Buffer.from(String(text), "base64url").toString("utf8"));
    if (!c || typeof c !== "object" || (c.at !== undefined && typeof c.at !== "string")) throw Error("x");
    return { n: Number.isSafeInteger(c.n) ? c.n : 0, at: typeof c.at === "string" ? c.at : null, id: typeof c.id === "string" ? c.id : "" };
  } catch {
    throw new InboxError("Ese punto de la Bandeja no es válido.");
  }
}

export class Inbox {
  /** `rooms`: server/room.mjs (rooms of a sala or a share); `getPeers`: «Personas» or null. */
  constructor({ store, rooms = null, getPeers = () => null, clock = () => Date.now(), log = () => {} }) {
    this.store = store;
    this.rooms = rooms;
    this.getPeers = getPeers;
    this.clock = clock;
    this.log = log;
    this.attached = new WeakSet();
    this.timer = null;
    this.onChange = (change) => { try { this.changed(change); } catch (error) { this.log(error.message); } };
  }
  start() {
    this.store.listeners.add(this.onChange);
    this.attach(this.getPeers?.());
    this.schedule();
    return this;
  }
  stop() { this.store.listeners.delete(this.onChange); clearTimeout(this.timer); this.timer = null; }
  /** Listens to «Personas» once it exists: what other people write reaches here as it arrives. */
  attach(p) {
    if (!p || typeof p.on !== "function" || this.attached.has(p)) return;
    this.attached.add(p);
    p.on("posted", (event) => { try { this.posted(event); } catch (error) { this.log(error.message); } });
  }

  // ---------------------------------------------------------------- what arrives
  /** Your bot answered in the thread of a message of yours (bots answering in threads). */
  changed(change) {
    if (change?.type === "record" && change.kind === "missions" && change.op === "update") return this.routineResult(change.data);
    if (change?.type !== "record" || change.kind !== "messages" || change.op !== "insert") return;
    const m = change.data;
    if (!m || m.role !== "assistant" || (m.kind || "message") !== "message" || !m.replyTo || m.part > 1 || m.stall || m.aside) return;
    const root = this.store.get("messages", m.replyTo);
    if (!root || root.role !== "user" || root.author?.address || root.origin || root.missionId !== m.missionId) return;
    const room = this.rooms?.ofMission(m.missionId);
    if (!room) return; // a chat with one bot keeps its answers where you asked
    const bot = this.store.get("bots", m.botId);
    const title = this.roomTitle(room);
    this.thread({
      roomId: room.id, rootId: root.peerId || root.id, shown: root.id, messageId: m.id, at: m.at || now(),
      from: { name: bot?.name || "Un bot", botId: m.botId || null }, text: m.text, where: title, href: this.roomHref(room),
      quote: clip(root.text, 120),
    });
  }
  /** A routine whose result goes to the Bandeja finished a run: one item per run, with its answer. */
  routineResult(m) {
    if (!m?.automationId || m.status !== "completed" || this.store.get("inbox", "result:" + m.id)) return;
    const rule = this.store.get("automations", m.automationId);
    if (rule?.output !== "bandeja") return;
    const said = this.store.where("messages", "missionId", m.id).filter((x) => x.role === "assistant" && (x.kind || "message") === "message" && x.text).at(-1);
    const bot = this.store.get("bots", said?.botId || rule.botId);
    this.put({
      id: "result:" + m.id, kind: "result", roomId: m.id, runId: m.id, at: m.completedAt || now(),
      from: { name: bot?.name || "Un bot", botId: bot?.id || null }, title: rule.name || m.title || "Rutina",
      text: plainResult(said?.text || "Ha terminado sin nada que contar."), where: "",
      href: missionHref(m), test: /^Prueba · /.test(m.title || ""), count: 1,
    }, true);
  }
  /** A message of another person arrived (server/peers/service.mjs › onMessage). */
  posted({ share, message, mine } = {}) {
    if (mine || !share || !message || message.local || message.status !== "received") return;
    const p = this.getPeers?.();
    const me = p?.address;
    if (!me || message.from === me) return;
    if (message.part && message.part.n > 1) return;
    const named = Array.isArray(message.people) && message.people.includes(me);
    let root = message.thread ? this.store.get("peerMessages", message.thread) : null;
    if (root && root.shareId !== share.id) root = null;
    // A thread calls whoever is in it: who started it, who replied, who is named.
    const inThread = !!root && (share.kind === "dm" || root.from === me || this.store.where("peerMessages", "thread", root.id).some((r) => r.from === me && r.id !== message.id));
    if (!named && !inThread) return;
    if (share.muted && !named) return;
    const contact = p.contact?.(message.from);
    const person = contact?.name || "Alguien";
    const from = message.bot ? { name: message.bot.name || "Un bot", owner: person, address: message.from } : { name: person, address: message.from };
    const room = share.kind === "group" ? this.rooms?.ofShare(share.id) : null;
    const base = room ? this.roomHref(room) : "/con/" + encodeURIComponent(share.id);
    const where = room ? this.roomTitle(room) : "Mensaje directo con " + first(person);
    // In a room your message that woke your bots is shown by its sala row: the thread opens there.
    const shown = root && room?.missionId ? this.store.where("messages", "missionId", room.missionId).find((x) => x.peerId === root.id)?.id || root.id : root?.id || null;
    if (named) {
      const href = base + (root ? "?hilo=" + encodeURIComponent(shown) + "&m=" + encodeURIComponent(message.id) : "?m=" + encodeURIComponent(message.id));
      this.put({ id: "mention:" + message.id, kind: "mention", roomId: room?.id || share.id, rootId: root?.id || null, shown, messageId: message.id, at: message.at || now(), from, text: clip(message.text, 280), where, href, count: 1 }, true);
      return;
    }
    this.thread({ roomId: room?.id || share.id, rootId: root.id, shown, messageId: message.id, at: message.at || now(), from, text: message.text, where, href: base, quote: clip(root.text, 120) });
  }
  /** One record per thread: the newest reply, how many arrived unread, back to the top. */
  thread({ roomId, rootId, shown, messageId, at, from, text, where, href, quote }) {
    const id = "thread:" + createHash("sha256").update(roomId + "|" + rootId).digest("base64url").slice(0, 24);
    const old = this.store.get("inbox", id);
    const count = old?.state === "open" && old.unread ? (old.count || 1) + 1 : 1;
    this.put({
      id, kind: "thread", roomId, rootId, shown, messageId, at, from, text: clip(text, 280), where, quote: quote || old?.quote || "",
      href: href + "?hilo=" + encodeURIComponent(shown || rootId) + "&m=" + encodeURIComponent(messageId), count,
    }, true);
  }
  put(item, unread) {
    const at = item.at && !Number.isNaN(Date.parse(item.at)) ? new Date(Date.parse(item.at)).toISOString() : now();
    return this.store.put("inbox", { ...item, at, state: "open", unread: !!unread, snoozedUntil: null, doneAt: null, shareId: bucket("open", item.kind, unread), missionId: roomIndex(item.roomId) });
  }

  // ---------------------------------------------------------------- reading
  /**
   * A page: {items, cursor, counts}. `filter`: todo | necesita | menciones | hilos; `snoozed`:
   * what you put off instead (it comes back by itself at its time).
   */
  list({ filter = "todo", cursor = null, limit = INBOX_PAGE, snoozed = false } = {}) {
    if (!FILTERS.includes(filter)) throw new InboxError("Ese filtro no existe.");
    const size = Math.max(1, Math.min(INBOX_MAX_PAGE, Math.floor(limit) || INBOX_PAGE));
    const at = decodeCursor(cursor);
    const time = this.clock();
    if (snoozed) return { items: this.snoozedItems(time), cursor: null, counts: this.counts(time) };
    const items = [];
    let given = at?.n || 0;
    // What needs you first, the oldest first (paged by how many were already given).
    if ((filter === "todo" || filter === "necesita") && !at?.at) {
      const needs = this.needs(time);
      const slice = needs.slice(given, given + size);
      items.push(...slice);
      given += slice.length;
      if (given < needs.length) return { items, cursor: encodeCursor({ n: given }), counts: this.counts(time, needs.length) };
    }
    // Then mentions and threads, the newest first, from their buckets.
    const kinds = KINDS[filter];
    const need = size - items.length;
    let next = null;
    if (kinds.length && need > 0) {
      const before = at?.at ? { at: at.at, id: at.id } : null;
      const rows = [];
      for (const kind of kinds) for (const read of [true, false]) rows.push(...this.store.ordered("inbox", "shareId", bucket("open", kind, read), { before, limit: need + 1 }));
      rows.sort((a, b) => String(b.at).localeCompare(String(a.at)) || String(b.id).localeCompare(String(a.id)));
      const page = rows.slice(0, need);
      items.push(...page.map((r) => this.view(r)));
      if (rows.length > need && page.length) next = encodeCursor({ n: given, at: page.at(-1).at, id: page.at(-1).id });
    } else if (kinds.length && need <= 0) next = encodeCursor({ n: given, at: "￿", id: "" });
    return { items, cursor: next, counts: this.counts(time) };
  }
  /** How many: {needs, mentions, threads, unread} (mentions and threads unread); `snoozed` put off. */
  counts(time = this.clock(), needs = null) {
    const n = (kind, read) => this.store.count("inbox", "shareId", bucket("open", kind, read));
    const mentions = n("mention", true), threads = n("thread", true), results = n("result", true);
    let snoozed = 0;
    for (const kind of ["mention", "thread", "result"]) snoozed += this.store.count("inbox", "shareId", bucket("snoozed", kind));
    return { needs: needs ?? waitingItems(this.store, time).length, mentions, threads, results, unread: mentions + threads + results, snoozed };
  }
  /** The light counts for /api/state (the sidebar's one count; needs travel apart, in `waiting`). */
  stateCounts() {
    const n = (kind) => this.store.count("inbox", "shareId", bucket("open", kind, true));
    const mentions = n("mention"), threads = n("thread"), results = n("result");
    return { mentions, threads, results, unread: mentions + threads + results };
  }
  snoozedItems(time) {
    const rows = [];
    for (const kind of ["mention", "thread", "result"]) rows.push(...this.store.ordered("inbox", "shareId", bucket("snoozed", kind), { limit: INBOX_MAX_PAGE }));
    const approvals = this.store.list("approvals").filter((a) => isSnoozed(a, time));
    const held = heldInInbox(this.store, time);
    const views = [
      ...rows.map((r) => this.view(r)),
      ...approvals.map((a) => ({ ...this.needView({ kind: "approval", id: a.id, missionId: a.missionId ?? null, roomId: a.missionId ?? null, botId: a.botId ?? null, what: a.kind, at: a.createdAt }), snoozedUntil: a.snoozedUntil })),
      ...[...held.entries()].filter(([, h]) => h.snoozed).map(([key, h]) => ({ key, type: "need", needs: true, source: "other", title: "Pospuesto", text: "", at: h.snoozedUntil, snoozedUntil: h.snoozedUntil, href: null })),
    ];
    return views.sort((a, b) => String(a.snoozedUntil || "").localeCompare(String(b.snoozedUntil || "")));
  }
  needs(time = this.clock()) {
    return waitingItems(this.store, time).map((x) => this.needView(x));
  }
  /** One stored mention or thread as the screen gets it. */
  view(r) {
    // One of your bots is named as it is called now (it may have been renamed since).
    const own = r.from?.botId && !r.from.owner ? this.store.get("bots", r.from.botId) : null;
    const from = own ? { ...r.from, name: own.name || r.from.name } : r.from || null;
    return {
      key: r.id, type: r.kind, needs: false, unread: !!r.unread, at: r.at, title: this.titleOf({ ...r, from }), text: r.text || "", quote: r.quote || "",
      from, where: r.where || "", href: r.href || null, count: r.count || 1, roomId: r.roomId || null, root: r.shown || r.rootId || null,
      messageId: r.messageId || null, ...(r.kind === "result" ? { missionId: r.runId || null, test: !!r.test } : {}), ...(r.snoozedUntil ? { snoozedUntil: r.snoozedUntil } : {}), source: r.kind,
      canDone: true, canSnooze: true,
    };
  }
  titleOf(r) {
    const who = r.from?.owner ? `${r.from.name} (bot de ${first(r.from.owner)})` : r.from?.name || "Alguien";
    if (r.kind === "mention") return who + " te ha mencionado";
    if (r.kind === "result") return (r.test ? "Prueba de «" : "«") + (r.title || "Una rutina") + "» está lista";
    return r.count > 1 ? `${r.count} respuestas nuevas en un hilo` : who + " ha respondido en un hilo";
  }
  /** One thing that waits, in words, with where it is answered. */
  needView(x) {
    const s = this.store;
    const mission = x.missionId ? s.get("missions", x.missionId) : null;
    const bot = x.botId ? s.get("bots", x.botId) : null;
    const base = { key: needKey(x), type: "need", needs: true, unread: true, at: x.at, ref: { kind: x.kind, id: x.id }, botId: x.botId || null, missionId: x.missionId || null, where: mission ? placeName(mission) : "", canDone: false, canSnooze: true };
    const routineOf = (m) => (m?.automationId ? s.get("automations", m.automationId) : null);
    switch (x.kind) {
      case "approval": {
        const a = s.get("approvals", x.id) || {};
        const routine = routineOf(mission);
        const source = a.roomRequest || a.tool === "room_request" ? "request" : a.kind === "question" ? "question" : a.kind === "plan" ? "plan" : isExternalApproval(a) ? "redline" : "approval";
        const label = routine ? "Rutina «" + clip(routine.name || "sin nombre", 40) + "»" : null;
        return { ...base, room: !bot && !!mission, source, routine: label, title: clip(a.title || "Te espera", 140), text: clip(a.summary || "", 280), from: bot ? { name: bot.name, botId: bot.id } : null, href: this.approvalHref(a, mission), canSnooze: !!a.id };
      }
      case "mission": {
        const plan = x.what === "awaiting_plan";
        return { ...base, room: !bot, source: plan ? "plan" : "choice", title: plan ? `El plan de «${clip(mission?.title, 60)}» espera tu OK` : `Las propuestas de «${clip(mission?.title, 60)}» están listas`, text: "", from: bot ? { name: bot.name, botId: bot.id } : null, href: mission ? (plan ? missionHref(mission) : "/debate/" + mission.id) : "/" };
      }
      case "note": {
        const n = s.get("watchNotes", x.id) || {};
        return { ...base, source: "question", title: clip(n.question || n.title || "Tiene una pregunta para ti", 140), text: clip(n.text || "", 280), from: bot ? { name: bot.name, botId: bot.id } : null, href: mission ? missionHref(mission) : "/", canDone: true };
      }
      case "errand":
        return { ...base, source: "request", title: clip(x.title, 160), text: "", from: null, href: x.roomId ? "/con/" + encodeURIComponent(x.roomId) : "/equipo" };
      case "roomadd":
        return { ...base, source: "request", title: x.title, text: "", where: x.room ? "#" + x.room : "", from: null, href: "/sala/" + encodeURIComponent(x.roomId) };
      case "delegated":
        return { ...base, source: "delegated", title: x.title, text: clip(x.ask?.title || "", 200), where: x.ask?.routine ? "Rutina «" + clip(x.ask.routine, 40) + "»" : "", from: { name: x.ask?.from || "Alguien" }, href: null, canSnooze: true };
      case "failed": {
        const routine = routineOf(mission);
        return { ...base, source: "failed", title: `«${clip(mission?.title || "Un trabajo", 70)}» se ha parado`, text: clip(mission?.error || "Se ha parado por un error.", 240), routine: routine ? "Rutina «" + clip(routine.name || "sin nombre", 40) + "»" : null, from: bot ? { name: bot.name, botId: bot.id } : null, href: mission ? missionHref(mission) : "/", canDone: true };
      }
      case "routine": {
        const r = s.get("automations", x.id) || {};
        return { ...base, source: "failed", routine: "Rutina «" + clip(r.name || "sin nombre", 40) + "»", title: x.title, text: clip(r.error || "", 240), from: bot ? { name: bot.name, botId: bot.id } : null, href: "/trabajo/rutinas?id=" + encodeURIComponent(x.id), canDone: true };
      }
      default:
        return { ...base, source: "other", title: x.title || "Te espera", text: "", href: mission ? missionHref(mission) : "/" };
    }
  }
  /** Where an approval is answered: its card in the conversation (in its thread), or Revisar. */
  approvalHref(a, mission) {
    if (a.roomRequest || a.roomAnswer || a.roomShare) {
      const room = this.rooms?.resolveRoom?.(a.roomId || a.roomRequest?.roomId || a.missionId);
      return room ? this.roomHref(room) : mission ? missionHref(mission) : "/";
    }
    if (!mission) return "/revisar/" + encodeURIComponent(a.id);
    if (a.kind === "question" || a.kind === "plan" || a.kind === "secret") {
      const msgId = (a.kind === "plan" ? "plan:" : a.kind === "secret" ? "secret:" : "question:") + a.id;
      const msg = this.store.get("messages", msgId);
      const href = missionHref(mission);
      const sep = href.includes("?") ? "&" : "?";
      if (msg?.replyTo) return href + sep + "hilo=" + encodeURIComponent(msg.replyTo) + "&m=" + encodeURIComponent(msgId);
      return href + sep + "m=" + encodeURIComponent(msgId);
    }
    return "/revisar/" + encodeURIComponent(a.id);
  }
  roomHref(room) {
    try { return this.rooms.view(room).href; } catch { return "/sala/" + encodeURIComponent(room.id); }
  }
  roomTitle(room) {
    try { return "#" + (this.rooms.view(room).title || "sala"); } catch { return "#sala"; }
  }

  // ---------------------------------------------------------------- what you do
  /** Marks read: `keys`, a whole filter (`all`), or what belongs to a room (and one of its threads). */
  read({ keys = null, all = false, filter = "todo", room = null, thread = null } = {}) {
    let rows = [];
    if (Array.isArray(keys)) rows = keys.map((k) => this.store.get("inbox", k)).filter(Boolean);
    else if (all) for (const kind of KINDS[filter] || []) rows.push(...this.store.ordered("inbox", "shareId", bucket("open", kind, true)));
    else if (room) {
      rows = this.store.where("inbox", "missionId", roomIndex(room));
      if (thread) rows = rows.filter((r) => r.kind === "thread" && (r.rootId === thread || r.shown === thread));
    }
    let changed = 0;
    for (const r of rows) {
      if (!r.unread || r.state !== "open") continue;
      this.store.put("inbox", { ...r, unread: false, count: 0, shareId: bucket("open", r.kind, false) });
      changed++;
    }
    return { ok: true, changed };
  }
  /** «Hecho» (e): a mention or a thread leaves the list until something new; failed work, too. */
  done(key, on = true) {
    const r = this.store.get("inbox", key);
    if (r) {
      this.store.put("inbox", on
        ? { ...r, state: "done", unread: false, doneAt: now(), snoozedUntil: null, shareId: bucket("done", r.kind) }
        : { ...r, state: "open", doneAt: null, shareId: bucket("open", r.kind, false) });
      return { ok: true };
    }
    const item = this.findNeed(key);
    const state = this.store.get("inboxState", key);
    if (!on) { if (state) this.store.put("inboxState", { ...state, doneAt: null }); return { ok: true }; }
    if (!item) throw new InboxError("Ya no está en la Bandeja.", 404);
    if (!["failed", "routine", "note"].includes(item.kind)) throw new InboxError("Esto se quita de la Bandeja al decidirlo.", 409);
    if (item.kind === "note") {
      this.store.patch("watchNotes", item.id, { status: "dismissed", dismissedAt: now() });
      return { ok: true };
    }
    this.store.put("inboxState", { ...(state || {}), id: key, doneAt: now() });
    return { ok: true };
  }
  /** «Recordar después»: out of the list (and of every count) until `until`; null brings it back. */
  snooze(key, until = null) {
    const time = this.clock();
    const at = until ? Date.parse(until) : null;
    if (until && (Number.isNaN(at) || at <= time)) throw new InboxError("Elige un momento que aún no haya pasado.");
    const r = this.store.get("inbox", key);
    if (r) {
      this.store.put("inbox", at
        ? { ...r, state: "snoozed", snoozedUntil: new Date(at).toISOString(), shareId: bucket("snoozed", r.kind) }
        : { ...r, state: "open", snoozedUntil: null, unread: true, shareId: bucket("open", r.kind, true) });
      this.schedule();
      return { ok: true, snoozedUntil: at ? new Date(at).toISOString() : null };
    }
    const [, kind, ...rest] = String(key).split(":");
    const id = rest.join(":");
    if (kind === "approval") {
      const a = this.store.get("approvals", id);
      if (!a) throw new InboxError("Ya no está en la Bandeja.", 404);
      if (until) { const problem = snoozeProblem(a, until, time); if (problem) throw new InboxError(problem, 409); }
      this.store.patch("approvals", a.id, { snoozedUntil: at ? new Date(at).toISOString() : null });
      return { ok: true, snoozedUntil: at ? new Date(at).toISOString() : null, approval: a.id };
    }
    const state = this.store.get("inboxState", key);
    if (!at) { if (state) this.store.put("inboxState", { ...state, snoozedUntil: null }); return { ok: true, snoozedUntil: null }; }
    if (!this.findNeed(key)) throw new InboxError("Ya no está en la Bandeja.", 404);
    this.store.put("inboxState", { ...(state || {}), id: key, snoozedUntil: new Date(at).toISOString() });
    this.schedule();
    return { ok: true, snoozedUntil: new Date(at).toISOString() };
  }
  findNeed(key) {
    return waitingItems(this.store, this.clock()).find((x) => needKey(x) === key) || null;
  }
  /** Brings back what was put off when its time comes: at the top, unread. One timer for the next. */
  schedule() {
    clearTimeout(this.timer);
    this.timer = null;
    const time = this.clock();
    let next = Infinity;
    try {
      for (const kind of ["mention", "thread", "result"]) {
        for (const r of this.store.ordered("inbox", "shareId", bucket("snoozed", kind))) {
          const until = Date.parse(r.snoozedUntil || "");
          if (Number.isNaN(until) || until <= time) this.store.put("inbox", { ...r, state: "open", unread: true, snoozedUntil: null, at: new Date(time).toISOString(), shareId: bucket("open", r.kind, true) });
          else next = Math.min(next, until);
        }
      }
      for (const st of this.store.list("inboxState")) {
        const until = Date.parse(st.snoozedUntil || "");
        if (!Number.isNaN(until) && until > time) next = Math.min(next, until);
        else if (st.snoozedUntil) this.store.put("inboxState", { ...st, snoozedUntil: null });
      }
    } catch { return; } // the store is closed
    if (Number.isFinite(next)) {
      this.timer = setTimeout(() => this.schedule(), Math.min(Math.max(next - time, 0) + 50, 6 * 3600e3));
      this.timer.unref?.();
    }
  }
}

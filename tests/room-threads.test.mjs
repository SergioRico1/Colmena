// «Los bots contestan en un hilo» (server/bot-threads.mjs): where a bot's answer goes in a room,
// the setting's default, and the setting and the answers across the mailbox, also with a Colmena
// that does not know it. Private rooms run on the runtime fixture; rooms with people on real
// Colmenas over a local mailbox (relay/server.mjs), as tests/rooms.test.mjs does.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fixture, answer, call, outputs, settle } from "./fixtures/runtime-fixture.mjs";
import { Store } from "../server/store.mjs";
import { Runtime } from "../server/runtime.mjs";
import { Peers } from "../server/peers/service.mjs";
import { Teams } from "../server/peers/teams.mjs";
import { PeerBots } from "../server/peers/bots.mjs";
import { Rooms } from "../server/room.mjs";
import { roomTimeline } from "../server/room-timeline.mjs";
import { historyPage } from "../server/history.mjs";
import { threadFor } from "../server/bot-threads.mjs";
import { makeOrigin } from "../server/origin.mjs";
import { startRelay } from "../relay/server.mjs";

const until = async (fn, what = "condición", ms = 10000) => {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw Error("No llegó a cumplirse: " + what);
    await new Promise((r) => setTimeout(r, 30));
  }
};
const who = (instructions) => /Eres (\S+?)[,.]/.exec(instructions || "")?.[1];
const userText = (input) => input.filter((x) => x.role === "user").map((x) => (typeof x.content === "string" ? x.content : "")).join("\n");
const rows = (store, missionId) => store.where("messages", "missionId", missionId).sort((a, b) => String(a.at).localeCompare(String(b.at)));
const top = (store, missionId) => historyPage(rows(store, missionId), { limit: 200 }).messages.filter((m) => !m.replyTo && !m.inThread && m.kind !== "progress");

test("the rule: a person's message opens its thread when the room says so; a thread stays; nobody else's does", () => {
  assert.deepEqual(threadFor({ person: true, on: true, messageId: "m1" }), { root: "m1", opened: true });
  assert.deepEqual(threadFor({ thread: "r0", person: true, on: true, messageId: "m1" }), { root: "r0", opened: false });
  assert.deepEqual(threadFor({ person: false, on: true, messageId: "m1" }), { root: null, opened: false }, "a routine's message is a topic of its own");
  assert.deepEqual(threadFor({ person: true, on: false, messageId: "m1" }), { root: null, opened: false });
});

test("a private room with threads: the plan, a question, a deliverable and the synthesis go into the message's thread", async (t) => {
  const { store, runtime } = await fixture(t, async ({ input, instructions }) => {
    const bot = who(instructions);
    const out = outputs(input);
    if (bot === "Atlas") {
      if (!out.length && !/Integra el trabajo/.test(userText(input))) return call("propose_plan", { assignments: [{ botId: "nora", title: "Buscar", task: "Busca tiendas.", deliverable: "Lista" }, { botId: "tomas", title: "Calcular", task: "Compara.", deliverable: "Tabla" }], summary: "Nora busca y Tomás calcula." }, "p1");
      return answer(out.length ? "Plan en marcha" : "Todo integrado: tres tiendas y sus precios.");
    }
    if (bot === "Nora") {
      if (out.length === 0) return call("ask_user", { question: "¿En qué barrio?", options: ["Ruzafa", "Benimaclet"], blocks: 1 }, "q");
      if (out.length === 1) return call("create_deliverable", { title: "Lista de tiendas", kind: "table", format: "csv", content: "tienda\nBiciSol" }, "d");
      return answer("Lista hecha.");
    }
    return answer("Precios comparados.");
  });
  const rooms = new Rooms({ store, runtime, log: () => {} }).start();
  t.after(() => rooms.stop());
  store.patch("bots", "atlas", { autonomy: "solo" });
  // A new room says yes by default; its first message is the topic.
  const room = rooms.create({ title: "Bicis", botIds: ["nora", "tomas"], text: "Compara tiendas de bicis" });
  assert.equal(room.botThreads, true);
  const mission = room.missionId;
  await until(() => store.list("approvals").find((a) => a.missionId === mission && a.kind === "question" && a.status === "pending"), "Nora pregunta");
  const first = rows(store, mission).find((m) => m.role === "user");
  const question = store.list("approvals").find((a) => a.missionId === mission && a.kind === "question");
  assert.equal(store.get("messages", "question:" + question.id).replyTo, first.id, "the question is in the thread");
  assert.equal(store.get("messages", "plan:" + store.list("approvals").find((a) => a.kind === "plan").id).replyTo, first.id, "the plan too");
  runtime.answer(question.id, { optionId: question.options?.[0]?.id || "o1" });
  await settle(runtime);
  await until(() => store.get("missions", mission).status === "completed", "termina");
  const all = rows(store, mission);
  // Everything a bot said, the deliverable and your answer to the card hang from the message.
  for (const m of all.filter((x) => x.role === "assistant")) assert.equal(m.replyTo, first.id, m.kind + ": «" + m.text + "» in the thread");
  assert.ok(all.some((m) => m.kind === "deliverable" && m.replyTo === first.id));
  const mine = all.find((m) => m.role === "user" && m.approvalId === question.id);
  assert.deepEqual([mine.inThread, mine.replyTo], [first.id, undefined], "your answer is drawn in the thread, never read as a thread reply");
  assert.ok(runtime.steps(mission).filter((s) => ["work", "synthesis", "plan"].includes(s.kind)).every((s) => s.replyTo === first.id), "the plan's work is done in the thread");
  // The room keeps only the topic.
  assert.deepEqual(top(store, mission).map((m) => m.text), ["Compara tiendas de bicis"]);
});

test("in a room with threads every top-level message gets its own thread; a reply in a thread stays there; a routine's message is a topic", async (t) => {
  const { store, runtime } = await fixture(t, async ({ input }) => answer("Respuesta a: " + userText(input).split("\n").pop().slice(-40)));
  const rooms = new Rooms({ store, runtime, log: () => {} }).start();
  t.after(() => rooms.stop());
  const room = rooms.create({ title: "Ventas", botIds: ["vera"] });
  const a = (await rooms.send(room.id, { text: "@Vera ¿cómo va enero?" })).message;
  await settle(runtime);
  const b = (await rooms.send(room.id, { text: "@Vera ¿y febrero?" })).message;
  await settle(runtime);
  const answers = rows(store, room.missionId).filter((m) => m.role === "assistant");
  assert.deepEqual(answers.map((m) => m.replyTo), [a.id, b.id], "each answer under its own message");
  // A reply in the thread of the first is answered there.
  const r = (await rooms.send(room.id, { text: "@Vera más detalle", thread: a.id })).message;
  assert.equal(r.replyTo, a.id);
  await settle(runtime);
  assert.equal(rows(store, room.missionId).filter((m) => m.role === "assistant").at(-1).replyTo, a.id);
  // What a routine writes in the room is a topic of its own: answered in the room.
  runtime.addMessage(room.missionId, "Informe semanal de la rutina", [], { origin: makeOrigin({ type: "automation", id: "r1" }), route: false });
  await settle(runtime);
  const last = rows(store, room.missionId).filter((m) => m.role === "assistant").at(-1);
  assert.equal(last.replyTo, undefined, "a routine's turn answers in the room");
  assert.deepEqual(top(store, room.missionId).map((m) => m.text).filter((x) => !/Respuesta/.test(x)), ["@Vera ¿cómo va enero?", "@Vera ¿y febrero?", "Informe semanal de la rutina"]);
});

test("the default: new rooms answer in threads, rooms from before do not until turned on; a chat with a bot never", async (t) => {
  const { store, runtime } = await fixture(t, async () => answer("Hecho."));
  // A sala from before rooms knew the setting.
  store.put("missions", { id: "old-room", title: "Antigua", room: "antigua", prompt: "", mode: "equipo", kind: "sala", kindBy: "created", botIds: ["vera"], conversation: false, status: "completed", createdAt: new Date(Date.now() - 864e5).toISOString(), steps: [] });
  const rooms = new Rooms({ store, runtime, log: () => {} }).start();
  t.after(() => rooms.stop());
  assert.equal(rooms.view(rooms.must("old-room")).botThreads, false, "an older room keeps today's behaviour");
  const sent = (await rooms.send("old-room", { text: "@Vera hola" })).message;
  await settle(runtime);
  assert.equal(rows(store, "old-room").find((m) => m.role === "assistant").replyTo, undefined);
  // Turned on: from the next message on.
  assert.equal(rooms.patch("old-room", { botThreads: true }).botThreads, true);
  const next = (await rooms.send("old-room", { text: "@Vera otra" })).message;
  await settle(runtime);
  assert.equal(rows(store, "old-room").filter((m) => m.role === "assistant").at(-1).replyTo, next.id);
  assert.notEqual(sent.id, next.id);
  // The one-time suggestion is answered once.
  assert.equal(rooms.view(rooms.must("old-room")).threadHint, "answered");
  rooms.patch("old-room", { threadHint: false });
  assert.equal(rooms.view(rooms.must("old-room")).threadHint, "dismissed");
  // A room made through the missions route (Runtime#create) is a new room too.
  const made = runtime.create({ prompt: "Empezamos", title: "Nueva", mode: "equipo", botIds: ["nora"], kind: "sala" });
  assert.equal(made.botThreads, true);
  assert.equal(rooms.view(rooms.must(made.id)).botThreads, true);
  // A chat with one bot is unchanged.
  const chat = runtime.create({ prompt: "Hola", mode: "solo", botIds: ["nora"], conversation: true });
  await runtime.launch(chat.id);
  runtime.addMessage(chat.id, "¿Y mañana?");
  await settle(runtime);
  assert.ok(rows(store, chat.id).every((m) => !m.replyTo), "a 1:1 chat keeps its answers in line");
  assert.equal(chat.botThreads, undefined);
});

// ---- rooms with people, over a local mailbox

async function world(t, people, { old = [] } = {}) {
  const base = await mkdtemp(path.join(os.tmpdir(), "colmena-threads-"));
  const relay = await startRelay({ port: 0, directory: path.join(base, "relay") });
  const made = [];
  for (const name of people) {
    const store = new Store(path.join(base, name.split(" ")[0]));
    store.patch("settings", "main", { model: "fixture", learning: false, userName: name });
    const p = { name, store, out: [], reply: () => answer("Hecho.") };
    p.runtime = new Runtime(store, { respond: async (params) => p.reply(params) });
    p.peers = new Peers({ store, vault: null, relayUrl: relay.url, nameOf: () => name, notifier: { notify: () => {} }, log: () => {} });
    const enqueue = p.peers.enqueue.bind(p.peers);
    p.peers.enqueue = (to, body, options) => { p.out.push({ to, body }); return enqueue(to, body, options); };
    if (old.includes(name)) {
      // A Colmena from before the setting: rooms and teams it does not speak, and a roster field it does not keep.
      const dispatch = p.peers.dispatch.bind(p.peers);
      p.peers.dispatch = (c, body) => (/^(team|room)\./.test(String(body.type)) ? undefined : dispatch(c, body));
      const onRoster = p.peers.onRoster.bind(p.peers);
      p.peers.onRoster = (c, roster) => { onRoster(c, roster); const s = store.get("peerShares", roster?.id); if (s && "botThreads" in s) { const { botThreads: _b, ...rest } = s; store.put("peerShares", rest); } };
      const roster = p.peers.roster.bind(p.peers);
      p.peers.roster = (s, changes) => { const { botThreads: _b, ...rest } = s; return roster(rest, changes); };
      const create = p.peers.createGroup.bind(p.peers);
      p.peers.createGroup = (title, ids, options = {}) => { const v = create(title, ids, options); const s = store.get("peerShares", v.id); const { botThreads: _b, ...rest } = s; store.put("peerShares", rest); return v; };
    } else p.teams = new Teams({ peers: p.peers }).start();
    p.rooms = new Rooms({ store, runtime: p.runtime, getPeers: () => p.peers, log: () => {} }).start();
    p.rooms.attach(p.peers);
    p.bots = new PeerBots({ peers: p.peers, store, runtime: p.runtime, log: () => {} }).start();
    await p.peers.start();
    await until(() => p.peers.relayStatus.status === "online", name + " conectado");
    made.push(p);
  }
  t.after(async () => {
    for (const p of made) { p.rooms.stop(); p.bots.stop(); p.peers.stop(); }
    await new Promise((r) => setTimeout(r, 300));
    for (const p of made) { await p.runtime.shutdown(); p.store.close(); }
    await relay.close();
    await rm(base, { recursive: true, force: true });
  });
  return made;
}
const addr = (p) => p.peers.address;
async function friends(a, b) {
  const inv = await a.peers.createInvite(b.name);
  await b.peers.acceptInvite(inv.code);
  await until(() => a.peers.contact(addr(b))?.status === "active" && b.peers.contact(addr(a))?.status === "active", a.name + " y " + b.name);
  await until(() => b.peers.contact(addr(a))?.bots?.length && a.peers.contact(addr(b))?.bots?.length, "los bots");
}
const peerRows = (p, shareId) => p.store.ordered("peerMessages", "shareId", shareId, { asc: true });
const messageView = (m) => ({ id: m.id, role: m.role, botId: m.botId ?? null, text: m.text || "", at: m.at, kind: m.kind || "message", replyTo: m.replyTo ?? m.inThread ?? null });
const timeline = (p, id) => roomTimeline({ store: p.store, room: p.rooms.must(id), peers: p.rooms.peers, me: p.rooms.me(), messageView, stepView: (s) => ({ id: s.id }), work: p.rooms.work });

test("across the mailbox: the owner's setting travels in the roster, only the owner changes it, and the answer goes in the asker's thread", async (t) => {
  const [sergio, marta] = await world(t, ["Sergio Rico", "Marta Ruiz"]);
  await friends(sergio, marta);
  const room = sergio.rooms.create({ title: "Informe", botIds: ["vera"], people: [addr(marta)] });
  assert.equal(room.botThreads, true, "a new room with people starts with threads");
  await until(() => marta.rooms.resolveRoom(room.id), "Marta tiene la sala");
  assert.equal(marta.rooms.detail(room.id).botThreads, true, "Marta reads the owner's word");
  assert.throws(() => marta.rooms.patch(room.id, { botThreads: false }), (e) => e.status === 403 && /Lo decide Sergio/.test(e.message));
  // Sergio asks his bot: its answer travels in the thread of his message (and still answers it).
  sergio.reply = () => answer("Resumen listo.");
  const asked = await sergio.rooms.send(room.id, { text: "@Vera resume", to: ["vera"] });
  await settle(sergio.runtime);
  const got = await until(() => peerRows(marta, room.id).find((m) => m.bot?.id === "vera"), "Marta recibe la respuesta");
  assert.deepEqual([got.thread, got.replyTo], [asked.message.id, asked.message.id]);
  const sent = sergio.out.find((o) => o.body.type === "msg" && o.body.bot?.id === "vera");
  assert.deepEqual([sent.body.thread, sent.body.replyTo], [asked.message.id, asked.message.id], "on the wire: the thread and the parent it answers");
  // Marta's room shows the topic with one reply under it; Sergio's, the answer hanging from his message.
  const hers = timeline(marta, room.id);
  assert.deepEqual(hers.items.map((x) => x.text), ["@Vera resume"]);
  assert.equal(hers.items[0].replies.count, 1);
  const his = timeline(sergio, room.id);
  assert.deepEqual(his.items.map((x) => x.text), ["@Vera resume"]);
  assert.ok(his.attached.some((x) => x.text === "Resumen listo." && x.replyTo === his.items[0].id));
  // Turned off by the owner: the next roster says so, and the next answer goes to the room.
  sergio.rooms.patch(room.id, { botThreads: false });
  await until(() => marta.rooms.detail(room.id).botThreads === false, "Marta ve el cambio");
  sergio.reply = () => answer("En la sala.");
  await sergio.rooms.send(room.id, { text: "@Vera otra", to: ["vera"] });
  await settle(sergio.runtime);
  const plain = await until(() => peerRows(marta, room.id).find((m) => m.text === "En la sala."), "Marta recibe la segunda");
  assert.equal(plain.thread, undefined);
});

test("another person's request to your bot is answered in the thread of their message, on both sides", async (t) => {
  const [sergio, marta] = await world(t, ["Sergio Rico", "Marta Ruiz"]);
  await friends(sergio, marta);
  sergio.peers.updateContact(addr(marta), { asks: { encargos: "siempre" } });
  const room = sergio.rooms.create({ title: "Obra", botIds: ["vera"], people: [addr(marta)] });
  await until(() => marta.rooms.resolveRoom(room.id), "Marta tiene la sala");
  sergio.reply = () => answer("Te lo resumo, Marta.");
  const hers = await marta.rooms.send(room.id, { text: "@Vera ¿qué falta?", mentions: [{ owner: addr(sergio), bot: "vera" }] });
  const got = await until(() => peerRows(marta, room.id).find((m) => m.bot?.id === "vera"), "la respuesta llega", 15000);
  assert.equal(got.thread, hers.message.id);
  // On Sergio's side the answer hangs from Marta's message as it arrived (the row his bot read never shows).
  const his = timeline(sergio, room.id);
  assert.deepEqual(his.items.filter((x) => x.engine !== "line").map((x) => x.text), ["@Vera ¿qué falta?"]);
  assert.ok(his.attached.some((x) => x.text === "Te lo resumo, Marta." && x.replyTo === hers.message.id));
});

test("with a Colmena that does not know the setting: its rooms stay as they were, and it still gets the answers linked to their parent", async (t) => {
  const [sergio, luis] = await world(t, ["Sergio Rico", "Luis Gómez"], { old: ["Luis Gómez"] });
  await friends(sergio, luis);
  // Luis's room: his roster says nothing of threads, so Sergio's bots answer in the room.
  const group = luis.peers.createGroup("obra", [addr(sergio)]);
  await until(() => sergio.rooms.resolveRoom(group.id), "Sergio tiene la sala de Luis");
  assert.equal(sergio.rooms.view(sergio.rooms.must(group.id)).botThreads, false);
  sergio.reply = () => answer("En la sala de Luis.");
  await sergio.rooms.send(group.id, { text: "@Vera dilo aquí", to: ["vera"] });
  await settle(sergio.runtime);
  const inRoom = await until(() => peerRows(luis, group.id).find((m) => m.bot?.id === "vera"), "Luis recibe");
  assert.equal(inRoom.thread, undefined);
  // Sergio's room with threads: Luis's Colmena keeps no setting, and the answer reaches it with its parent.
  const room = sergio.rooms.create({ title: "Mía", botIds: ["vera"], people: [addr(luis)] });
  await until(() => luis.store.get("peerShares", room.id), "Luis tiene la sala de Sergio");
  assert.equal(luis.store.get("peerShares", room.id).botThreads, undefined, "an older Colmena ignores the field");
  sergio.reply = () => answer("En el hilo.");
  const asked = await sergio.rooms.send(room.id, { text: "@Vera en hilo", to: ["vera"] });
  await settle(sergio.runtime);
  const got = await until(() => peerRows(luis, room.id).find((m) => m.text === "En el hilo."), "Luis recibe la respuesta");
  assert.deepEqual([got.replyTo, got.thread], [asked.message.id, asked.message.id], "linked to its parent, in its thread");
});

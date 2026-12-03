// The Bandeja (server/inbox.mjs): what needs you, mentions and threads as one list; its filters,
// «Hecho», «Recordar después», reading, counts and pages; and that it only ever holds what is
// yours. Mentions and threads on real Colmenas over a local mailbox (relay/server.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fixture, answer, settle } from "./fixtures/runtime-fixture.mjs";
import { Store } from "../server/store.mjs";
import { Runtime } from "../server/runtime.mjs";
import { createApp } from "../server/app.mjs";
import { Peers } from "../server/peers/service.mjs";
import { Teams } from "../server/peers/teams.mjs";
import { PeerBots } from "../server/peers/bots.mjs";
import { Rooms } from "../server/room.mjs";
import { Inbox, decodeCursor } from "../server/inbox.mjs";
import { waitingItems } from "../server/waiting.mjs";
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
const NOW = Date.now();
const ago = (min) => new Date(NOW - min * 60000).toISOString();
const later = (min) => new Date(NOW + min * 60000).toISOString();

function seed(store) {
  const mission = (id, status, extra = {}) => store.put("missions", { id, title: id, room: id, prompt: "x", mode: "equipo", botIds: ["atlas", "vera"], conversation: false, status, createdAt: ago(300), updatedAt: ago(100), ...extra });
  const ask = (id, missionId, botId, kind, extra = {}) => store.put("approvals", { id, missionId, botId, kind, status: "pending", title: id, summary: "Detalle de " + id, createdAt: ago(20), ...extra });
  mission("m-task", "waiting");
  ask("a-perm", "m-task", "vera", "permission", { tool: "write_file", createdAt: ago(50) });
  ask("a-q", "m-task", "vera", "question", { tool: "ask_user", options: [{ id: "o1", label: "Sí" }], createdAt: ago(40) });
  store.put("messages", { id: "question:a-q", missionId: "m-task", role: "assistant", kind: "question", botId: "vera", text: "¿Sí?", approvalId: "a-q", replyTo: "root-1", at: ago(40) });
  ask("a-send", "m-task", "vera", "send", { tool: "qa_send", email: { to: ["a@x.com"], subject: "S", body: "B" }, createdAt: ago(10) });
  mission("m-plan", "awaiting_plan", { updatedAt: ago(90) });
  // A routine's red line left for later.
  store.put("automations", { id: "r-1", name: "Facturas", botId: "vera", enabled: true, state: "idle" });
  mission("m-rout", "waiting", { automationId: "r-1" });
  ask("a-rout", "m-rout", "vera", "send", { tool: "qa_send", email: { to: ["b@x.com"], subject: "F", body: "B" }, createdAt: ago(5) });
  // Another person's request to your bot in a room, and an errand.
  ask("a-req", "m-task", "vera", "question", { tool: "room_request", roomRequest: { roomId: "m-task", from: "lucia" }, createdAt: ago(25) });
  store.put("peerErrands", { id: "e-in", dir: "in", from: "lucia", fromName: "Lucía Paz", bot: { id: "vera", name: "Vera" }, text: "Resume el acta", state: "asked", shareId: "dm-lucia", at: ago(15) });
  // A teammate's routine whose red line you decide.
  store.put("peerApprovalAsks", { id: "d-1", fromName: "Marta Ruiz", title: "Enviar facturas", routine: "Facturas de Marta", state: "asked", at: ago(12), expiresAt: later(600) });
  // Failed work, and a routine that cannot run.
  mission("m-fail", "blocked", { error: "El proveedor no respondió.", updatedAt: ago(8) });
  mission("m-oldfail", "blocked", { error: "Hace mucho", updatedAt: ago(60 * 24 * 30) });
  store.put("automations", { id: "r-2", name: "Resumen diario", botId: "nora", enabled: true, state: "blocked", blockedBy: "run", error: "Falta la carpeta.", lastRun: ago(3) });
}

test("«Te necesita»: every source in one list, the oldest first, with where each is answered", async (t) => {
  const { store } = await fixture(t, async () => answer("x"));
  seed(store);
  const inbox = new Inbox({ store });
  const page = inbox.list({ filter: "necesita" });
  const by = Object.fromEntries(page.items.map((x) => [x.ref.id, x]));
  assert.deepEqual(Object.keys(by).sort(), ["a-perm", "a-q", "a-req", "a-rout", "a-send", "d-1", "e-in", "m-fail", "m-plan", "r-2"].sort());
  assert.ok(page.items.every((x) => x.needs && x.type === "need"));
  assert.deepEqual([by["a-send"].source, by["a-q"].source, by["a-perm"].source, by["m-plan"].source, by["a-req"].source, by["e-in"].source, by["d-1"].source, by["m-fail"].source, by["r-2"].source],
    ["redline", "question", "approval", "plan", "request", "request", "delegated", "failed", "failed"]);
  assert.equal(by["a-rout"].routine, "Rutina «Facturas»", "a routine's pending red line says whose it is");
  assert.equal(by["a-q"].href, "/sala/m-task?hilo=root-1&m=question%3Aa-q", "a question in a thread opens that thread at the card");
  assert.equal(by["a-perm"].href, "/revisar/a-perm");
  assert.equal(by["m-fail"].text, "El proveedor no respondió.");
  // The oldest first, and the count every surface shows is this list's length.
  assert.deepEqual(page.items.map((x) => x.at), [...page.items.map((x) => x.at)].sort());
  assert.equal(page.counts.needs, page.items.length);
  assert.equal(waitingItems(store).length, page.items.length);
});

test("«Hecho» and «Recordar después»: failed work can be marked done, a decision cannot; put off leaves every count until its time", async (t) => {
  const { store } = await fixture(t, async () => answer("x"));
  seed(store);
  let clock = NOW;
  const inbox = new Inbox({ store, clock: () => clock });
  const before = inbox.counts().needs;
  assert.throws(() => inbox.done("need:approval:a-perm"), (e) => e.status === 409 && /al decidirlo/.test(e.message));
  inbox.done("need:failed:m-fail");
  assert.equal(inbox.counts().needs, before - 1);
  assert.ok(!waitingItems(store).some((x) => x.id === "m-fail"), "the one list agrees");
  // It fails again later: it comes back.
  store.put("missions", { ...store.get("missions", "m-fail"), updatedAt: new Date(Date.now() + 60000).toISOString() });
  assert.ok(waitingItems(store, Date.now() + 120000).some((x) => x.id === "m-fail"));
  // Put off: an approval through its own mark, anything else through the Bandeja's.
  inbox.snooze("need:approval:a-perm", later(60));
  assert.ok(store.get("approvals", "a-perm").snoozedUntil);
  inbox.snooze("need:errand:e-in", later(60));
  assert.ok(!waitingItems(store).some((x) => x.id === "e-in" || x.id === "a-perm"));
  assert.deepEqual(inbox.list({ snoozed: true }).items.map((x) => x.key).sort(), ["need:approval:a-perm", "need:errand:e-in"]);
  // A send that leaves on its own cannot be put off past that.
  store.patch("approvals", "a-send", { autoSendAt: later(5) });
  assert.throws(() => inbox.snooze("need:approval:a-send", later(60)), (e) => e.status === 409);
  // Its time comes: back.
  clock = NOW + 61 * 60000;
  assert.ok(waitingItems(store, clock).some((x) => x.id === "e-in"));
  inbox.stop();
});

test("pages: thousands of mentions and threads read newest first by cursor, each item once, counts without reading them", async (t) => {
  const { store } = await fixture(t, async () => answer("x"));
  const inbox = new Inbox({ store });
  const at = (i) => new Date(Date.UTC(2026, 10, 1) + i * 1000).toISOString();
  store.tx(() => {
    for (let i = 0; i < 1500; i++) inbox.put({ id: (i % 3 ? "mention:" : "thread:") + i, kind: i % 3 ? "mention" : "thread", roomId: "sala-" + (i % 7), at: at(i), text: "m" + i, from: { name: "Lucía" }, where: "#sala", href: "/sala/x", count: 1 }, i % 2 === 0);
  });
  const t0 = performance.now();
  const counts = inbox.counts();
  assert.deepEqual([counts.mentions + counts.threads, counts.unread], [750, 750]);
  const seen = [];
  let cursor = null, pages = 0;
  do {
    const page = inbox.list({ filter: "menciones", cursor, limit: 100 });
    seen.push(...page.items);
    cursor = page.cursor;
    pages++;
  } while (cursor && pages < 50);
  const ms = performance.now() - t0;
  assert.equal(seen.length, 1000);
  assert.equal(new Set(seen.map((x) => x.key)).size, 1000);
  assert.deepEqual(seen.map((x) => x.at), [...seen.map((x) => x.at)].sort().reverse());
  assert.ok(ms < 3000, "a thousand items in pages stay fast: " + Math.round(ms) + " ms");
  assert.equal(inbox.list({ filter: "hilos", limit: 20 }).items.length, 20);
  assert.throws(() => decodeCursor("no-es-un-cursor"), (e) => e.status === 400);
  // «Todo» puts what needs you first, then the rest.
  inbox.read({ all: true, filter: "todo" });
  assert.equal(inbox.counts().unread, 0);
});

// ---- mentions and threads between Colmenas

async function world(t, people) {
  const base = await mkdtemp(path.join(os.tmpdir(), "colmena-inbox-"));
  const relay = await startRelay({ port: 0, directory: path.join(base, "relay") });
  const made = [];
  for (const name of people) {
    const store = new Store(path.join(base, name.split(" ")[0]));
    store.patch("settings", "main", { model: "fixture", learning: false, userName: name });
    const p = { name, store, reply: () => answer("Hecho.") };
    p.runtime = new Runtime(store, { respond: async (params) => p.reply(params) });
    p.peers = new Peers({ store, vault: null, relayUrl: relay.url, nameOf: () => name, notifier: { notify: () => {} }, log: () => {} });
    p.teams = new Teams({ peers: p.peers }).start();
    p.rooms = new Rooms({ store, runtime: p.runtime, getPeers: () => p.peers, log: () => {} }).start();
    p.inbox = new Inbox({ store, rooms: p.rooms, getPeers: () => p.peers }).start();
    p.rooms.inbox = p.inbox;
    p.rooms.attach(p.peers);
    p.bots = new PeerBots({ peers: p.peers, store, runtime: p.runtime, log: () => {} }).start();
    await p.peers.start();
    await until(() => p.peers.relayStatus.status === "online", name + " conectado");
    made.push(p);
  }
  t.after(async () => {
    for (const p of made) { p.inbox.stop(); p.rooms.stop(); p.bots.stop(); p.peers.stop(); }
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
}
const items = (p, filter = "todo") => p.inbox.list({ filter }).items;

test("mentions of you and replies in threads you are in reach your Bandeja; nobody else's ever does", async (t) => {
  const [sergio, marta, luis] = await world(t, ["Sergio Rico", "Marta Ruiz", "Luis Gómez"]);
  await friends(sergio, marta);
  await friends(sergio, luis);
  const room = sergio.rooms.create({ title: "Obra", botThreads: false, people: [addr(marta), addr(luis)] });
  await until(() => marta.rooms.resolveRoom(room.id) && luis.rooms.resolveRoom(room.id), "todos en la sala");
  // Marta names Sergio: a mention for him, for nobody else.
  const m1 = await marta.rooms.send(room.id, { text: "@Sergio mira esto", people: [addr(sergio)] });
  const mention = await until(() => items(sergio, "menciones").find((x) => x.messageId === m1.message.id), "Sergio tiene la mención");
  assert.deepEqual([mention.type, mention.unread, mention.title, mention.where], ["mention", true, "Marta Ruiz te ha mencionado", "#Obra"]);
  assert.equal(mention.href, "/sala/" + room.id + "?m=" + encodeURIComponent(m1.message.id));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(items(luis, "menciones").length, 0, "Luis was not named");
  assert.equal(items(marta).filter((x) => !x.needs).length, 0, "what you write yourself is not for you");
  // Sergio starts a thread; Luis replies in it: Sergio is in it, Marta is not.
  const root = await sergio.rooms.send(room.id, { text: "¿Quién va el lunes?" });
  await until(() => luis.store.get("peerMessages", root.message.id), "Luis lo tiene");
  await luis.rooms.send(room.id, { text: "Voy yo", thread: root.message.id });
  const thread = await until(() => items(sergio, "hilos")[0], "Sergio tiene el hilo");
  assert.deepEqual([thread.type, thread.count, thread.text, thread.root], ["thread", 1, "Voy yo", root.message.id]);
  assert.match(thread.href, new RegExp("hilo=" + root.message.id));
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(items(marta, "hilos").length, 0, "Marta is not in that thread");
  // A second reply: one record, two new, back to the top.
  await marta.rooms.send(room.id, { text: "Y yo", thread: root.message.id });
  await until(() => items(sergio, "hilos")[0]?.count === 2, "dos respuestas nuevas");
  assert.equal(items(sergio, "hilos").length, 1);
  assert.equal(sergio.inbox.counts().unread, 2, "one mention and one thread");
  // «Hecho»: gone until something new; a new reply brings it back, unread.
  sergio.inbox.done(thread.key);
  assert.equal(items(sergio, "hilos").length, 0);
  await luis.rooms.send(room.id, { text: "Confirmado", thread: root.message.id });
  await until(() => items(sergio, "hilos")[0]?.text === "Confirmado", "vuelve con lo nuevo");
  // Seeing the room reads what it had.
  sergio.rooms.seen(room.id);
  assert.equal(sergio.inbox.counts().unread, 0);
  // Marta's own Colmena: her bots' questions are hers alone.
  marta.store.put("missions", { id: "m-hers", title: "Suya", room: "suya", prompt: "x", mode: "equipo", botIds: ["vera"], conversation: false, status: "waiting", createdAt: ago(5) });
  marta.store.put("approvals", { id: "a-hers", missionId: "m-hers", botId: "vera", kind: "question", tool: "ask_user", status: "pending", title: "¿Lo mando?", createdAt: ago(1) });
  assert.ok(items(marta, "necesita").some((x) => x.ref.id === "a-hers"));
  assert.ok(!items(sergio).some((x) => x.ref?.id === "a-hers" || /Lo mando/.test(x.title)), "never another person's private items");
});

test("your bot's answer in the thread of your message is a thread of yours; the room in view reads it", async (t) => {
  const [sergio] = await world(t, ["Sergio Rico"]);
  sergio.reply = () => answer("El informe está listo.");
  const room = sergio.rooms.create({ title: "Informe", botIds: ["vera"] });
  const asked = await sergio.rooms.send(room.id, { text: "@Vera prepara el informe" });
  await settle(sergio.runtime);
  const thread = await until(() => items(sergio, "hilos")[0], "el hilo con la respuesta");
  assert.deepEqual([thread.from.name, thread.text, thread.root, thread.where], ["Vera", "El informe está listo.", asked.message.id, "#informe"]);
  assert.equal(sergio.inbox.read({ room: room.id, thread: asked.message.id }).changed, 1);
  assert.equal(sergio.inbox.counts().threads, 0);
});

test("the API: /api/inbox with its filters, done and snooze, and the one count in /api/state", async (t) => {
  const { store, runtime } = await fixture(t, async () => answer("x"));
  seed(store);
  let origin;
  const app = createApp({ store, runtime, session: { status: () => null, models: [] }, getOrigin: () => origin });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(async () => { app.locals.inbox?.stop(); server.closeAllConnections(); await new Promise((r) => server.close(r)); });
  origin = "http://127.0.0.1:" + server.address().port;
  const csrf = (await (await fetch(origin + "/api/bootstrap")).json()).csrf;
  const call = async (method, route, body) => {
    const res = await fetch(origin + "/api" + route, { method, headers: { "Content-Type": "application/json", "X-Colmena-Token": csrf }, ...(method === "GET" ? {} : { body: JSON.stringify(body ?? {}) }) });
    return { status: res.status, json: await res.json() };
  };
  app.locals.inbox.put({ id: "mention:x1", kind: "mention", roomId: "m-task", at: ago(1), text: "Hola", from: { name: "Lucía" }, where: "#m-task", href: "/sala/m-task?m=x1", count: 1 }, true);
  const all = (await call("GET", "/inbox")).json;
  assert.equal(all.items.length, 11);
  assert.equal(all.items.at(-1).key, "mention:x1", "what needs you first, then the rest");
  assert.deepEqual((await call("GET", "/inbox?filter=menciones")).json.items.map((x) => x.key), ["mention:x1"]);
  assert.equal((await call("GET", "/inbox?filter=hilos")).json.items.length, 0);
  assert.equal((await call("GET", "/inbox?filter=nada")).status, 400);
  const state = (await call("GET", "/state")).json;
  assert.deepEqual(state.inbox, { mentions: 1, threads: 0, results: 0, unread: 1 });
  assert.equal(state.waiting.length, 10);
  assert.equal((await call("POST", "/inbox/done", { key: "need:approval:a-perm" })).status, 409);
  assert.equal((await call("POST", "/inbox/done", { key: "mention:x1" })).status, 200);
  assert.deepEqual((await call("GET", "/state")).json.inbox, { mentions: 0, threads: 0, results: 0, unread: 0 });
  assert.equal((await call("POST", "/inbox/done", { key: "mention:x1", done: false })).status, 200);
  assert.equal((await call("POST", "/inbox/snooze", { key: "need:errand:e-in", until: later(30) })).status, 200);
  assert.equal((await call("GET", "/state")).json.waiting.length, 9);
  assert.equal((await call("POST", "/inbox/read", { keys: ["mention:x1"] })).json.changed, 0, "undone, it came back read");
  assert.equal((await call("POST", "/inbox/read", {})).status, 400);
});

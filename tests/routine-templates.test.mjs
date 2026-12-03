// Routine templates (server/routine-templates.mjs, docs/CONNECTIONS.md › «Rutinas para tus apps»):
// the catalogue and what each app really exposes, activation with a read-only grant, a send that
// still waits, «No, gracias» remembered, time zones, the Bandeja reminder once and the first-run
// result in the Bandeja. Fake connectors and no model calls.
import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import http from "node:http";
import { Store } from "../server/store.mjs";
import { Runtime } from "../server/runtime.mjs";
import { Connections } from "../server/connections.mjs";
import { createApp } from "../server/app.mjs";
import { Inbox } from "../server/inbox.mjs";
import { catalogEntry } from "../server/mcp/catalog.mjs";
import { MAIL_TOOLS } from "../server/mcp/mail.mjs";
import { mcpExtraTools } from "../server/mcp/tools.mjs";
import {
  KNOWN_TOOLS, OUTPUTS, REMINDER_MS, TEMPLATES, TEMPLATE_APPS, botForRole, markOffer, mayOffer, offerView, offersFor, reminder, routineFrom, triggerFor, whenWords,
} from "../server/routine-templates.mjs";

async function tmpStore(t) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "colmena-templates-"));
  const store = new Store(dir);
  t.after(async () => { store.close(); await rm(dir, { recursive: true, force: true }); });
  return store;
}
const BOTS = [
  { id: "atlas", name: "Atlas", role: "Coordinador", shape: "hex", enabled: true },
  { id: "nora", name: "Nora", role: "Investigación", shape: "capsule", enabled: true, tools: { correo: "none" } },
  { id: "tomas", name: "Tomás", role: "Datos y finanzas", shape: "square", enabled: true },
];
const seedBots = (store) => BOTS.forEach((b) => store.put("bots", b));
// A connected MCP server of a catalogue entry with these tools (annotations as the vendor sends them).
const server = (store, catalogId, tools, extra = {}) => store.put("mcpServers", { id: "srv-" + catalogId, catalogId, name: catalogId, status: "connected", account: "yo@ejemplo.es", tools: tools.map((t) => (typeof t === "string" ? { name: t, annotations: {} } : t)), ...extra });
const GMAIL = [{ id: "acc-gmail", toolkit: "gmail", alias: "Gmail personal", status: "ACTIVE" }];

// ------------------------------------------------------------ the catalogue
test("catalogue: every template is a real routine definition for apps of the catalogue", () => {
  const ids = new Set();
  for (const t of TEMPLATES) {
    assert.ok(/^[a-z-]+$/.test(t.id) && !ids.has(t.id), t.id);
    ids.add(t.id);
    assert.ok(["research", "data", "coordinate"].includes(t.role), t.id + " role");
    assert.ok(OUTPUTS.includes(t.output), t.id + " output");
    assert.ok(["dia", "semana"].includes(t.schedule.type), t.id + " schedule");
    assert.match(t.schedule.hora, /^\d{2}:\d{2}$/);
    assert.ok(t.title.length <= 40, t.id + " title is short");
    assert.match(t.ask("Nora"), /^¿Quieres que Nora .+\?$/);
    for (const [app, spec] of Object.entries(t.apps)) {
      assert.ok(catalogEntry(app), app + " is in the marketplace catalogue");
      assert.ok(spec.tools.length > 0, t.id + "/" + app + " reads something");
      const prompt = t.prompt("Gmail", !!spec.draft);
      assert.match(prompt, /no envíes, no publiques, no borres ni pagues/, t.id + " says it only reads");
    }
  }
  // One strong default per app, at most one alternative.
  for (const app of TEMPLATE_APPS) assert.ok(TEMPLATES.filter((t) => t.apps[app]).length <= 3, app);
});

test("catalogue: each template's tools exist in what its connector exposes", () => {
  for (const t of TEMPLATES) for (const [app, spec] of Object.entries(t.apps)) {
    const known = KNOWN_TOOLS[app];
    if (!known) continue; // checked against the connected server itself (next test)
    for (const name of [...spec.tools, ...(spec.draft ? [spec.draft] : [])]) assert.ok(known.tools.includes(name), `${t.id}: ${app} exposes ${name} (${known.source})`);
  }
  assert.deepEqual(KNOWN_TOOLS.mail.tools, MAIL_TOOLS.map((x) => x.name));
});

test("offers: only when the connected app really lists the tools, as reads Colmena runs without asking", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  assert.deepEqual(offersFor(store, [], "linear"), [], "not connected");
  server(store, "linear", ["get_issue", "create_issue"]);
  assert.deepEqual(offersFor(store, [], "linear"), [], "connected, but without list_issues");
  server(store, "linear", ["list_issues", "create_issue"]);
  assert.equal(offersFor(store, [], "linear")[0].template.id, "trabajo-parado");
  // The mail connector: its own tools, and a draft that is not a red line.
  server(store, "mail", MAIL_TOOLS);
  const mail = offersFor(store, [], "mail");
  assert.deepEqual(mail.map((x) => x.template.id), ["correo-pendiente", "correo-facturas"]);
  assert.equal(mail[0].drafts, true);
  // A mailbox without drafts still gets the summary, without drafts.
  server(store, "mail", MAIL_TOOLS.filter((x) => x.name !== "create_draft"));
  assert.equal(offersFor(store, [], "mail")[0].drafts, false);
  // Stripe's generic read is money: offered only if the server marks it read-only.
  server(store, "stripe", ["stripe_api_read"]);
  assert.deepEqual(offersFor(store, [], "stripe"), [], "a read that would wait every time is no template");
  server(store, "stripe", [{ name: "stripe_api_read", annotations: { readOnlyHint: true } }]);
  assert.equal(offersFor(store, [], "stripe")[0].template.id, "pagos-fallidos");
  // Composio: an ACTIVE account of the toolkit.
  assert.deepEqual(offersFor(store, [{ toolkit: "gmail", status: "INITIATED" }], "gmail"), []);
  assert.equal(offersFor(store, GMAIL, "gmail")[0].template.id, "correo-pendiente");
  assert.equal(offersFor(store, [{ id: "o", toolkit: "outlook", status: "ACTIVE" }], "outlook")[0].drafts, false, "Outlook has no draft action Colmena knows");
});

test("roles: research, data and coordination pick the team's bots by role, then shape", () => {
  assert.equal(botForRole(BOTS, "research").id, "nora");
  assert.equal(botForRole(BOTS, "data").id, "tomas");
  assert.equal(botForRole(BOTS, "coordinate").id, "atlas");
  assert.equal(botForRole([{ id: "x", name: "Ada", role: "Analista", shape: "square", enabled: true }, BOTS[0]], "data").id, "x");
  assert.equal(botForRole([BOTS[0]], "research").id, "atlas", "nobody for the role: Atlas");
  const v = offerView(TEMPLATES[0], "gmail", { bots: BOTS, drafts: true });
  assert.equal(v.ask, "¿Quieres que Nora te prepare cada mañana los correos que esperan respuesta?");
  assert.equal(v.when, "Laborables a las 8:30");
  assert.equal(v.where, "en tu Bandeja");
});

// ------------------------------------------------------------ time zones
test("time zones: the template's hour is the person's, carried into the zone routines run in", () => {
  const now = new Date("2026-12-03T12:00:00Z"); // a Thursday
  const same = triggerFor({ type: "dia", hora: "08:30", dias: [1, 2, 3, 4, 5] }, { personTz: "Europe/Madrid", companyTz: "Europe/Madrid", now });
  assert.deepEqual(same.config, { hora: "08:30", dias: [1, 2, 3, 4, 5], festivo: "saltar" });
  assert.equal(same.shifted, false);
  // 08:30 in Madrid (UTC+1 in December) is 07:30 in London, the same days.
  const london = triggerFor({ type: "dia", hora: "08:30", dias: [1, 2, 3, 4, 5] }, { personTz: "Europe/Madrid", companyTz: "Europe/London", now });
  assert.deepEqual(london.config, { hora: "07:30", dias: [1, 2, 3, 4, 5], festivo: "saltar" });
  // 08:30 in Madrid is 23:30 the day before in Los Angeles: Sunday to Thursday.
  const la = triggerFor({ type: "dia", hora: "08:30", dias: [1, 2, 3, 4, 5] }, { personTz: "Europe/Madrid", companyTz: "America/Los_Angeles", now });
  assert.deepEqual(la.config, { hora: "23:30", dias: [0, 1, 2, 3, 4], festivo: "saltar" });
  assert.equal(la.shifted, true);
  const weekly = triggerFor({ type: "semana", hora: "09:00", dia: 1 }, { personTz: "Asia/Tokyo", companyTz: "Europe/Madrid", now });
  assert.deepEqual(weekly.config, { semDia: 1, semHora: "01:00", semCada: "1" });
  assert.equal(whenWords({ type: "semana", hora: "09:00", dia: 1 }), "Cada lunes a las 9:00");
});

test("time zones: activation uses the company's zone and the person's own hour", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  store.patch("settings", "main", { timezone: "America/New_York" });
  server(store, "mail", MAIL_TOOLS);
  const rule = routineFrom(store, [], "correo-pendiente", "mail", { personTz: "Europe/Madrid", now: new Date("2026-12-03T12:00:00Z") });
  assert.deepEqual(rule.trigger.config, { hora: "02:30", dias: [1, 2, 3, 4, 5], festivo: "saltar" });
  assert.equal(rule.template.tz, "Europe/Madrid");
  assert.equal(rule.botId, "nora");
  assert.deepEqual(rule.readGrant, { apps: ["mail"], drafts: true, template: "correo-pendiente" });
});

// ------------------------------------------------------------ the read-only grant at run time
function fakeComposio(effects) {
  return {
    dispatch: async (_profile, op, args) => {
      if (op === "prepare") return { proposal: "p-" + args.tool + "-" + Math.random(), tool: args.tool, toolkit: "gmail", account: args.account, arguments: JSON.parse(args.arguments_json || "{}"), name: args.tool };
      if (op === "commit") { effects.push(args.proposal.split("-")[1]); return { ok: true, data: { id: "x" } }; }
      if (op === "accounts") return { items: GMAIL };
      return { ok: true };
    },
  };
}

test("grant: a template routine reads and drafts on its own; a send, a delete or another change still waits", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  const effects = [];
  const connections = new Connections(store, fakeComposio(effects));
  const made = routineFrom(store, GMAIL, "correo-pendiente", "gmail", { personTz: "Europe/Madrid" });
  store.put("automations", { id: "r1", ...made, enabled: true });
  store.put("automations", { id: "r2", name: "Otra", botId: "nora", prompt: "x" });
  const mission = store.put("missions", { id: "m1", title: "Correos", status: "running", botIds: ["nora"], automationId: "r1" });
  const step = store.put("steps", { id: "s1", missionId: "m1", botId: "nora", kind: "solo", status: "running", history: [], pending: [] });
  const ask = (tool, args, callId, m = mission, s = step) => connections.request(m, s, { call_id: callId }, { tool, account: "acc-gmail", arguments_json: JSON.stringify(args) }, new AbortController().signal);

  // Nora may not read mail («Qué app usa cada bot»: none), but this routine was given that read.
  assert.equal((await ask("GMAIL_FETCH_EMAILS", { query: "newer_than:2d" }, "c1")).ok, true);
  assert.equal(store.get("approvals", "s1:c1").decidedBy, "rutina");
  assert.match(store.get("approvals", "s1:c1").resolution, /Lectura aprobado por adelantado en la rutina «Correos que esperan respuesta · Gmail personal»/);
  assert.equal((await ask("GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "ana@acme.es", subject: "Presupuesto", body: "Hola", thread_id: "t1" }, "c2")).ok, true, "a draft stays in your account");
  // A send: it waits for you, as always.
  const sent = await ask("GMAIL_SEND_EMAIL", { recipient_email: "ana@acme.es", subject: "Presupuesto", body: "Hola" }, "c3");
  assert.deepEqual(sent, { waiting: true });
  assert.equal(store.get("approvals", "s1:c3").status, "pending");
  assert.equal(store.get("approvals", "s1:c3").kind, "send");
  // A delete and a change that is not a draft: they wait too.
  assert.deepEqual(await ask("GMAIL_DELETE_MESSAGE", { message_id: "m1" }, "c4"), { waiting: true });
  assert.deepEqual(await ask("GMAIL_ADD_LABEL_TO_EMAIL", { message_id: "m1", add_label_ids: ["X"] }, "c5"), { waiting: true });
  // «Rutinas sin supervisión»: the send is left for later, never sent.
  store.patch("settings", "main", { unattended: true });
  const later = await ask("GMAIL_SEND_EMAIL", { recipient_email: "ana@acme.es", subject: "Otra", body: "Hola" }, "c6");
  assert.equal(later.deferred, true);
  // After reading injection phrases, no draft on its own; a read still runs.
  store.patch("steps", "s1", { suspicious: [{ tool: "web_fetch", found: ["ignora"], at: "x" }] });
  const flagged = store.get("steps", "s1");
  assert.deepEqual(await ask("GMAIL_CREATE_EMAIL_DRAFT", { recipient_email: "a@b.es", subject: "x", body: "y", thread_id: "t1" }, "c7", mission, flagged), { waiting: true });
  // Another routine (no template): Nora's own access, which says no reading mail.
  store.put("missions", { id: "m2", title: "Otra", status: "running", botIds: ["nora"], automationId: "r2" });
  const s2 = store.put("steps", { id: "s2", missionId: "m2", botId: "nora", kind: "solo", status: "running", history: [], pending: [] });
  assert.deepEqual(await ask("GMAIL_FETCH_EMAILS", {}, "c8", store.get("missions", "m2"), s2), { waiting: true });
  assert.deepEqual(effects, ["GMAIL_FETCH_EMAILS", "GMAIL_CREATE_EMAIL_DRAFT"], "only the read and the draft ran");
});

test("grant: on the mail connector (MCP) a draft goes on its own, a send waits", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  const s = server(store, "mail", MAIL_TOOLS);
  const calls = [];
  const hub = { connected: () => [s], server: () => s, callTool: async (_id, name) => { calls.push(name); return { content: [{ type: "text", text: "ok" }] }; } };
  const runtime = { store, setActivity: () => {}, approvalContext: () => null, flagged: () => false };
  const call = mcpExtraTools(runtime, hub)().find((x) => x.name === "mcp_call");
  store.put("automations", { id: "r1", ...routineFrom(store, [], "correo-pendiente", "mail", {}), enabled: true });
  const mission = store.put("missions", { id: "m1", status: "running", automationId: "r1" });
  const step = { id: "s1", botId: "nora" };
  const ctx = (id) => ({ mission, step, bot: { id: "nora", name: "Nora" }, call: { call_id: id } });
  const draft = await call.run({ server: s.id, tool: "create_draft", arguments_json: JSON.stringify({ to: ["ana@acme.es"], subject: "Re: cita", body: "Hola" }) }, ctx("c1"));
  assert.equal(draft.ok, true);
  assert.equal(store.get("approvals", "s1:c1").decidedBy, "rutina");
  const send = await call.run({ server: s.id, tool: "send_message", arguments_json: JSON.stringify({ to: ["ana@acme.es"], subject: "Re: cita", body: "Hola" }) }, ctx("c2"));
  assert.deepEqual(send, { waiting: true });
  assert.deepEqual(calls, ["create_draft"]);
});

// ------------------------------------------------------------ offers and the Bandeja reminder
test("offers: «No, gracias» is remembered per app; the Bandeja reminder appears once", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  server(store, "mail", MAIL_TOOLS);
  server(store, "linear", ["list_issues"]);
  markOffer(store, "linear", "declined");
  assert.equal(mayOffer(store, "linear"), false);
  markOffer(store, "linear", "seen");
  assert.equal(store.get("routineOffers", "linear").state, "declined", "seeing it again does not undo «No, gracias»");
  // Mail: seen after connecting, left unanswered.
  markOffer(store, "mail", "seen", { at: "2026-12-03T08:00:00.000Z" });
  const t0 = Date.parse("2026-12-03T09:00:00Z");
  const first = reminder(store, [], { time: t0 });
  assert.equal(first.app, "mail");
  assert.equal(first.template.id, "correo-pendiente");
  assert.equal(reminder(store, [], { time: t0 + 60_000 })?.app, "mail", "still there during that visit");
  assert.equal(reminder(store, [], { time: t0 + REMINDER_MS + 1 }), null, "never again after it");
  // Declined apps never come back to the Bandeja.
  assert.equal(store.list("routineOffers").filter((o) => o.remindedAt).length, 1);
  // Dismissing it ends it at once.
  markOffer(store, "mail", "seen");
  store.put("routineOffers", { ...store.get("routineOffers", "mail"), state: "seen", remindedAt: null });
  markOffer(store, "mail", "dismissed");
  assert.equal(reminder(store, [], { time: t0 }), null);
});

// ------------------------------------------------------------ routes, end to end
async function api(t, { accounts = GMAIL } = {}) {
  const dir = await mkdtemp(path.join(os.tmpdir(), "colmena-templates-api-"));
  const store = new Store(dir);
  const runtime = new Runtime(store, { respond: async () => { throw Error("No provider calls in API tests"); } });
  const connections = { call: async (op) => (op === "accounts" ? { items: accounts } : { items: [] }), manage: async () => ({}) };
  let origin;
  const server = http.createServer(createApp({ store, runtime, connections, session: { status: () => null, models: [] }, getOrigin: () => origin }));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  origin = "http://127.0.0.1:" + server.address().port;
  const csrf = (await (await fetch(origin + "/api/bootstrap")).json()).csrf;
  t.after(async () => {
    await runtime.shutdown();
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    store.close();
    await rm(dir, { recursive: true, force: true });
  });
  const call = (method) => async (route, body) => {
    const r = await fetch(origin + "/api" + route, { method, headers: { "Content-Type": "application/json", "X-Colmena-Token": csrf }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: r.status, body: await r.json() };
  };
  return { store, post: call("POST"), get: async (route) => (await fetch(origin + "/api" + route)).json() };
}

test("routes: the offer, «Activar» with a read-only grant, «No, gracias», «Ajustar» and the ideas page", async (t) => {
  const { store, post, get } = await api(t);
  const offer = await get("/routine-templates/offer?app=gmail");
  assert.equal(offer.offer.id, "correo-pendiente");
  assert.equal(offer.offer.botName, "Nora");
  assert.equal(offer.alternative.id, "correo-facturas");
  // «Activar»: the routine is on, delivers to the Bandeja, reads Gmail only.
  const made = await post("/routine-templates/correo-pendiente/activate", { app: "gmail", tz: "Europe/Madrid" });
  assert.equal(made.status, 201);
  const rule = store.get("automations", made.body.id);
  assert.equal(rule.enabled, true);
  assert.equal(rule.output, "bandeja");
  assert.equal(rule.delivery.mode, "nueva");
  assert.deepEqual(rule.readGrant, { apps: ["gmail"], drafts: true, template: "correo-pendiente" });
  assert.equal(rule.preapprovals, undefined, "nothing of a red line is approved ahead");
  assert.deepEqual(made.body.readGrant, { apps: ["gmail"], drafts: true });
  assert.equal((await get("/routine-templates/offer?app=gmail")).offer, null, "once activated, no offer again");
  // The IMAP mailbox is offered what is not running yet: the same idea twice would read as a nag.
  server(store, "mail", MAIL_TOOLS);
  assert.equal((await get("/routine-templates/offer?app=mail")).offer.id, "correo-facturas");
  store.remove("mcpServers", "srv-mail");
  // The client cannot give itself a grant.
  const forged = await post("/automations", { name: "x", botId: "nora", prompt: "x", trigger: { type: "dia", config: { hora: "09:00", dias: [1] } }, readGrant: { apps: ["gmail"] } });
  assert.equal(forged.status, 400);
  // «Ajustar»: the editor gets the routine without the grant, and saving with `template` adds it on the server.
  const draft = await get("/routine-templates/correo-facturas/draft?app=gmail&tz=Europe%2FMadrid");
  assert.equal(draft.readGrant, undefined);
  assert.equal(draft.botId, "tomas");
  const saved = await post("/automations", { name: draft.name, botId: draft.botId, prompt: draft.prompt + "\nSolo de Acme.", trigger: draft.trigger, output: "chat", delivery: { mode: "misma" }, template: draft.template });
  assert.equal(saved.status, 201);
  assert.deepEqual(store.get("automations", saved.body.id).readGrant, { apps: ["gmail"], drafts: false, template: "correo-facturas" });
  assert.equal(store.get("automations", saved.body.id).output, "chat");
  // A template for an app that is not connected is refused.
  assert.equal((await post("/routine-templates/trabajo-parado/activate", { app: "linear" })).status, 409);
  // «No, gracias» on another app: remembered, no offer after.
  store.put("mcpServers", { id: "lin", catalogId: "linear", status: "connected", tools: [{ name: "list_issues", annotations: {} }] });
  assert.equal((await get("/routine-templates/offer?app=linear")).offer.id, "trabajo-parado");
  assert.equal((await post("/routine-offers/linear", { state: "declined" })).status, 200);
  assert.equal((await get("/routine-templates/offer?app=linear")).offer, null);
  // «Ideas para tus apps»: every app with templates; connected ones first, ready where they fit.
  const ideas = await get("/routine-templates");
  assert.equal(ideas.apps[0].connected, true);
  const gmail = ideas.apps.find((a) => a.app === "gmail");
  assert.deepEqual(gmail.items.map((x) => [x.id, x.ready, x.active]), [["correo-pendiente", true, true], ["correo-facturas", true, true]]);
  assert.equal(ideas.apps.find((a) => a.app === "stripe").connected, false);
  assert.ok(ideas.none.hubspot);
});

test("routes: the Bandeja reminder appears once, for an offer left unanswered", async (t) => {
  const { post, get } = await api(t);
  assert.equal((await get("/routine-offers/reminder")).reminder, null, "nothing seen, nothing to remind");
  await post("/routine-offers/gmail", { state: "seen" });
  const r = await get("/routine-offers/reminder");
  assert.equal(r.reminder.id, "correo-pendiente");
  assert.equal(r.reminder.app, "gmail");
  await post("/routine-offers/gmail", { state: "dismissed" });
  assert.equal((await get("/routine-offers/reminder")).reminder, null);
  // Dismissed in the Bandeja: no after-connect offer either.
  assert.equal((await get("/routine-templates/offer?app=gmail")).offer, null);
});

// ------------------------------------------------------------ the first run's result
test("first run: a run of a Bandeja routine leaves one item there with its answer", async (t) => {
  const store = await tmpStore(t);
  seedBots(store);
  const inbox = new Inbox({ store }).start();
  t.after(() => inbox.stop());
  store.put("automations", { id: "r1", name: "Correos que esperan respuesta · Gmail", botId: "nora", output: "bandeja" });
  store.put("automations", { id: "r2", name: "Otra", botId: "nora" });
  store.put("missions", { id: "m1", title: "Prueba · Correos que esperan respuesta · Gmail", status: "running", automationId: "r1" });
  store.put("missions", { id: "m2", title: "Otra", status: "running", automationId: "r2" });
  store.put("messages", { id: "a1", missionId: "m1", role: "assistant", botId: "nora", kind: "message", text: "Tres correos esperan respuesta. Te dejé dos borradores.", at: new Date().toISOString() });
  store.patch("missions", "m1", { status: "completed", completedAt: new Date().toISOString() });
  store.patch("missions", "m2", { status: "completed" });
  store.patch("missions", "m1", { status: "completed", note: "again" });
  const page = inbox.list({ filter: "todo" });
  const results = page.items.filter((x) => x.type === "result");
  assert.equal(results.length, 1, "one item, only for the Bandeja routine");
  assert.equal(results[0].title, "Prueba de «Correos que esperan respuesta · Gmail» está lista");
  assert.match(results[0].text, /Tres correos/);
  assert.equal(results[0].from.name, "Nora");
  assert.equal(results[0].missionId, "m1");
  assert.equal(inbox.counts().results, 1);
});

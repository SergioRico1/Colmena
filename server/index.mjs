import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import { ChatGPTSession } from "./nexo/oauth.mjs";
import * as providers from "./provider.mjs";
import { Runtime } from "./runtime.mjs";
import { Scheduler } from "./scheduler.mjs";
import { SiteVault } from "./vault.mjs";
import { PasswordManagers } from "./managers/index.mjs";
import { BrowserSessions } from "./computer/sessions.mjs";
import { SecretStore, secretsExtraTools } from "./secrets.mjs";
import { importNexoComposio } from "./nexo/import.mjs";
import { McpHub } from "./mcp/hub.mjs";
import { googleClient } from "./mcp/google.mjs";
import { mcpExtraTools } from "./mcp/tools.mjs";
import { CuaDesktop, desktopExtraTools } from "./computer/desktop.mjs";
import { createApp } from "./app.mjs";
import { computer } from "./computer/bridge.mjs";
import { computerExtraTools } from "./computer/wire.mjs";
import { Sandbox } from "./computer/sandbox.mjs";
import { lockInstance } from "./instance.mjs";
import { ComposioHub } from "./nexo/composio.mjs";
import { windowsVault } from "./nexo/credential-vault.mjs";
import { applyPendingRestore } from "./backup.mjs";
import { databaseKeys } from "./db-key.mjs";
import { applyPendingEncryption, openStore } from "./encryption.mjs";
import { startHistoryMigration } from "./histories.mjs";
import { Connections } from "./connections.mjs";
import { AppTools } from "./apptools.mjs";
import { Projects } from "./projects/tools.mjs";
import { CodeService } from "./code/service.mjs";
import { pendingCount, workingBots } from "./notifications.mjs";
import { watchStalls } from "./stalls.mjs";
import { DEFAULT_RELAY, Peers } from "./peers/service.mjs";
import { PeerBots } from "./peers/bots.mjs";
import { Meetings } from "./peers/meetings.mjs";
import { connectedCalendar } from "./peers/calendar.mjs";
import { CodeShare } from "./peers/codeshare.mjs";
import { PeerFiles, artifactSource } from "./peers/files.mjs";
import { Errands } from "./peers/errands.mjs";
import { Delegation } from "./peers/delegation.mjs";
import { decideApproval } from "./approval-decide.mjs";
import { Teams } from "./peers/teams.mjs";
import { ensureBotLooks } from "./bot-looks.mjs";
import { Webhooks } from "./webhooks.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
// The installed app runs this server on Electron's Node (desktop/main.cjs); the programs it
// starts (Claude Code, Codex, a project's npm…) must not inherit that switch.
delete process.env.ELECTRON_RUN_AS_NODE;
const directory =
  process.env.COLMENA_DATA_DIR ||
  path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"), "Colmena");
// A promise nobody awaited that fails (a record deleted under a background job, a tool that
// went away) is written down; it must not take the server, and with it the app, down.
process.on("unhandledRejection", (error) => console.error("Colmena: error en segundo plano: " + (error?.stack || error)));
const instance = await lockInstance(directory);
// The database key's slots (DPAPI / Keychain, db-key.mjs).
const dbKeys = databaseKeys(directory);
// A backup staged in Ajustes › Privacidad y datos goes into place before the store opens.
try {
  const restored = await applyPendingRestore(directory, { vault: windowsVault(path.join(directory, "peers")), keys: dbKeys });
  if (restored?.applied) console.log("Colmena: copia restaurada; lo anterior está en " + path.basename(restored.aside));
} catch (error) {
  console.warn("No se pudo aplicar la copia restaurada: " + error.message);
}
// «Cifrar este ordenador», when it was prepared: before the store opens, with all its checks.
const encrypted = await applyPendingEncryption(directory, dbKeys);
if (encrypted?.done) console.log(`Colmena: base de datos cifrada en ${encrypted.ms} ms.`);
if (encrypted?.failed) console.warn("No se pudo cifrar la base de datos (sigue como estaba): " + encrypted.error);
// Encrypted: opened with its key; without one, that database is set aside and Colmena still starts.
const { store, locked } = await openStore(directory, dbKeys);
if (locked) console.warn("Colmena: falta la clave de la base de datos cifrada; está apartada en " + locked.folder);
// Steps written by earlier versions carry their provider conversation inline: moved to their
// own records in short batches while the server already answers (histories.mjs).
void startHistoryMigration(store).then((moved) => { if (moved) console.log(`Colmena: ${moved} conversaciones de pasos movidas a su propio registro.`); });
const session = new ChatGPTSession({ directory: path.join(directory, "auth") });
await session.init();
try {
  await session.restore();
} catch (error) {
  console.warn("No se pudo restaurar la sesion: " + error.message);
}
const connections = new Connections(store, new ComposioHub({ vault: windowsVault(path.join(directory, "connections")) }));
// The Composio account already set up in NEXO, imported once (real data only, never QA).
if (!process.env.COLMENA_DATA_DIR)
  importNexoComposio({ store, directory })
    .then((r) => r.imported && console.log("Colmena: cuenta de Composio importada de NEXO."))
    .catch(() => {});
// Provisioned by the operator, never by the app UI or by an agent tool.
if (process.env.COLMENA_COMPOSIO_KEY) {
  try {
    await connections.manage("configure", { key: process.env.COLMENA_COMPOSIO_KEY });
  } catch {
    console.warn("No se pudo provisionar el servicio de conexiones.");
  } finally {
    delete process.env.COLMENA_COMPOSIO_KEY;
  }
}
// ChatGPT (session, API key or local model), Claude and OpenCode Go behind one provider;
// falls back to the plain ChatGPT provider while ProviderHub is unavailable.
let provider;
try {
  provider = typeof providers.ProviderHub === "function" ? new providers.ProviderHub({ session, store }) : null;
} catch (error) {
  console.warn("Proveedor multiple no disponible: " + error.message);
}
provider ??= new providers.OpenAIProvider(session);
const runtime = new Runtime(store, provider, connections);
const aiConnected = () => {
  const status = provider.status?.();
  if (status && "kind" in status) return !!status.kind;
  return !!session.status() && !!store.get("settings", "main").model;
};
const scheduler = new Scheduler(store, runtime, aiConnected, { connections });
// A bot's question whose wait ended (also across a restart): its mission goes on with the
// prudent option and the question stays open (Runtime#sweepQuestions).
setInterval(() => { if (aiConnected()) try { runtime.sweepQuestions(); } catch {} }, 60000).unref();
let origin = "http://127.0.0.1:4317";
runtime.vault = new SiteVault(store); // site passwords for browser_sign_in (DPAPI)
runtime.managers = new PasswordManagers(store); // 1Password (op) and Bitwarden (bw) logins, read at fill time
runtime.browserSessions = new BrowserSessions(store, { computer }); // «Sesiones del navegador»
// MCP connections (the marketplace in Ajustes › Apps): Colmena's own Google client for the desktop
// when it is configured (COLMENA_GOOGLE_DESKTOP_CLIENT_ID/SECRET), official local servers as
// children of this computer, mail over node:tls.
runtime.mcp = new McpHub(store, { google: { desktop: googleClient(process.env, "desktop") } });
// Composio with the person's own key (the marketplace's «Conectar con tu cuenta de Composio»).
runtime.composioKey = {
  status: async () => { const { configured } = await connections.call("status"); return { configured: !!configured, mine: !!configured, company: false, canRemove: false }; },
  setKey: (key) => connections.manage("configure", { key }),
};
// Commands and project scripts bots run go through a process sandbox when this computer has
// one (Codex CLI on Windows, sandbox-exec on macOS, bwrap on Linux); bot-written code without
// one waits for your OK (server/computer/sandbox.mjs).
runtime.sandbox = new Sandbox({ directory });
const computerTools = computerExtraTools(runtime, { computer });
// Projects (custom development): files, npm/node, a dev server and its preview.
runtime.projects = new Projects({ store, runtime, computer });
// «Código»: projects and tasks worked by Claude Code of this computer (server/code/).
// Its OpenCode engine uses your OpenCode Go key from the vault, only in that process's memory.
// A task that ends or waits for you says so like a mission does (Ajustes › Avisos).
runtime.code = new CodeService({ store, directory, goKey: () => provider.secret?.("opencode-apikey"), notifier: scheduler.notifier, computer });
const mcpTools = mcpExtraTools(runtime, runtime.mcp);
// Desktop apps through Cua Driver, when it is installed (started on demand, no admin).
const desktop = new CuaDesktop();
const desktopTools = desktopExtraTools(runtime, desktop);
runtime.secrets = new SecretStore(store); // API keys for api_request (DPAPI), asked with request_secret
const secretTools = secretsExtraTools(runtime, runtime.secrets);
// The main actions of your connected apps, ready to call (one round instead of four).
runtime.appTools = new AppTools(connections);
// Right away: the first chat after a restart should already have its direct app tools.
setTimeout(() => runtime.appTools.refresh(), 0).unref?.();
runtime.extraTools = (bot, mission) => [...computerTools(bot, mission), ...runtime.projects.extraTools(bot, mission), ...desktopTools(bot, mission), ...mcpTools(bot, mission), ...secretTools(bot, mission), ...runtime.appTools.list(bot, mission, runtime)];
runtime.accountEmail = () => session.status()?.email || null;
// Windows notifications through the desktop shell (Electron) for «Una novedad».
if (typeof process.send === "function") {
  // «presence» feeds the tray icon's face: working, waiting for you, paused, just finished.
  let presenceTimer = null, lastPresence = "";
  const sendPresence = () => {
    presenceTimer = null;
    const missions = store.list("missions");
    // Everything that waits for you: the one count every surface shows (waiting.mjs). The tray's
    // line («3 te esperan») and the taskbar badge read the same number.
    const waiting = pendingCount(store);
    const presence = {
      // Bots at work, as the sidebar's foot counts them (not rooms: three bots in one room are three).
      working: workingBots(store),
      waiting,
      paused: !!store.get("settings", "main")?.paused,
      finished: missions.filter((m) => m.status === "completed").length,
      pending: waiting,
    };
    const key = JSON.stringify(presence);
    if (key === lastPresence) return;
    lastPresence = key;
    try { process.send({ type: "presence", ...presence }); } catch {}
  };
  store.listeners.add((event) => {
    if (event?.type === "notify") process.send({ type: "notify", kind: event.kind || null, title: event.title, text: event.text, url: event.url || "/", tag: event.tag || null, toast: event.toast !== false, sound: event.sound || null, ...(event.quick ? { quick: event.quick } : {}) });
    if (event?.type === "record" && ["missions", "approvals", "settings", "watchNotes", "peerErrands", "peerApprovalAsks", "steps", "bots"].includes(event.kind) && !presenceTimer) presenceTimer = setTimeout(sendPresence, 400);
  });
  setTimeout(sendPresence, 1500).unref();
}
const app = createApp({ store, runtime, session, scheduler, connections, getOrigin: () => origin, computer, dbKeys });
// «Personas»: talking to other people's Colmenas through the mailbox (server/peers/). The
// mailbox address comes from Ajustes › Personas (or COLMENA_RELAY_URL); without one nothing
// leaves this computer.
const ownName = () => {
  const s = store.get("settings", "main") || {};
  const account = session.status?.() || null;
  return (s.userName && s.userName !== "Tu cuenta" ? s.userName : account?.name) || String(account?.email || "").split("@")[0] || "";
};
// COLMENA_RELAY_URL=off: no mailbox at all (tests and smoke runs never touch the real one).
const relayEnv = process.env.COLMENA_RELAY_URL;
// A data folder given by COLMENA_DATA_DIR is QA or test data (the app itself never sets it):
// it never talks to the real mailbox unless COLMENA_RELAY_URL names one on purpose.
const defaultRelay = process.env.COLMENA_DATA_DIR ? null : DEFAULT_RELAY;
const peers = new Peers({ store, directory, relayUrl: relayEnv === "off" ? null : relayEnv || defaultRelay, nameOf: ownName, notifier: scheduler.notifier });
app.locals.peers = peers;
// «Cuando avisa otra app»: webhook triggers. A service posts to a secret address at the same
// mailbox; what arrives is sealed to this Colmena, delivered when it is on, and goes through
// the brakes of self-started work like any other trigger (server/webhooks.mjs).
const webhooks = new Webhooks({ store, peers, secrets: runtime.secrets, enqueue: (ruleId, event) => scheduler.enqueue(ruleId, event) });
app.locals.webhooks = webhooks;
// Teams: a roster of people signed by whoever created it, with a room of everyone. Listening
// before the mailbox connects, so teammates who are not contacts hear «online» too.
peers.teams = new Teams({ peers, store }).start();
// Rooms listen to «Personas» from the start: a roster that arrives, a «please add», a roommate's bots.
app.locals.rooms.attach(peers);
// Bots unique per person (server/bot-looks.mjs): seeded by the identity loaded here, or by an
// install id when it could not be loaded. Applied once; before the profile is announced.
const looks = (key) => { try { ensureBotLooks(store, key); } catch (error) { console.warn("Colmena: no se pudieron preparar los colores de tus bots: " + error.message); } };
peers.start().then(() => { looks(peers.address); webhooks.start(); return peers.announceProfile(); }).catch((error) => { looks(null); console.warn("«Personas» no pudo arrancar: " + error.message); });
// Your bots answer when they are mentioned in a conversation with people (no tools, no memory),
// and agree meetings with other people's Colmenas looking only at free/busy.
peers.meetings = new Meetings({ peers, store, calendar: connectedCalendar(connections) }).start();
new PeerBots({ peers, store, runtime }).start();
// A Código task shared with people: they see what it is doing; it always runs here.
peers.codeShare = new CodeShare({ peers, store, code: runtime.code, runtime }).start();
// Files and deliverables shared with people: sealed here, opened only in their Colmenas.
peers.files = new PeerFiles({ peers, store, artifactFile: artifactSource({ store, rootOf: (id) => runtime.root(id) }) }).start();
// Errands: your bots can ask the bots of people you talk to (their owner approves), and theirs
// yours. An errand never asks for another errand.
peers.errands = new Errands({ peers, store, runtime }).start();
// «Delegar aprobaciones»: a person of your team decides a routine's red lines too, through the
// same decision path as your own card (approval-decide.mjs); and you decide theirs.
peers.delegation = new Delegation({ peers, store, decide: (a, options) => decideApproval({ store, runtime, connection: () => connections }, a, options) }).start();
const extraBeforeErrands = runtime.extraTools;
runtime.extraTools = (bot, mission) => [...extraBeforeErrands(bot, mission), ...(mission?.peerErrand || !peers.contacts?.().some((c) => c.status === "active" && c.bots?.length) ? [] : [peers.errands.tool()])];
store.listeners.add((event) => {
  // Your name or your bots changed: your contacts learn it (announceProfile does nothing if not).
  if (event?.type === "record" && ["settings", "bots"].includes(event.kind) && peers.identity) setTimeout(() => peers.announceProfile(), 0);
});
// What was cut by the last close goes on by itself once the AI account is ready.
setTimeout(() => {
  try { if (aiConnected()) runtime.resumeInterrupted(); } catch {}
  // Código tasks run on their own engines' sign-in (Claude Code, Codex, OpenCode), not the AI account.
  try { runtime.code.resumeInterrupted(); } catch (error) { console.warn("Código: no se pudo retomar lo cortado: " + error.message); }
}, 2000).unref();
const server = http.createServer(app);
let vite;
if (process.argv.includes("--production")) {
  // The SPA in dist/ is the whole frontend: no eval, no legacy /screens or /connections pages.
  const csp =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; connect-src 'self'; frame-src 'self' http://127.0.0.1:* http://localhost:*; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'";
  const legacy = /^\/(screens|connections|design-reference)(\/|$)/;
  const assets = express.static(path.join(root, "dist"), { index: false });
  app.use((req, res, next) => {
    res.set("Content-Security-Policy", csp);
    if (legacy.test(req.path)) return next();
    assets(req, res, next);
  });
  app.get("/{*path}", (_req, res) => res.sendFile(path.join(root, "dist", "index.html")));
} else {
  const { createServer } = await import("vite");
  vite = await createServer({ root, server: { middlewareMode: true, hmr: { server } }, appType: "spa" });
  app.use(vite.middlewares);
}
server.requestTimeout = 20000;
const requested = Number(process.env.COLMENA_PORT ?? process.env.PORT ?? 4317);
await new Promise((resolve, reject) => {
  server.once("error", (error) => {
    if (error.code === "EADDRINUSE" && requested !== 0) {
      server.listen(0, "127.0.0.1", resolve);
    } else reject(error);
  });
  server.listen(requested, "127.0.0.1", resolve);
});
origin = "http://127.0.0.1:" + server.address().port;
runtime.code.excludePorts = [server.address().port];
runtime.code.apiBase = "http://127.0.0.1:" + server.address().port + "/api"; // Bruno's preview-cli.mjs
instance.ready(origin);
scheduler.start();
// Long pauses of the server are written down (and shown in /api/health).
app.locals.stalls = watchStalls();
app.locals.watcher?.start();
app.locals.backups?.start(); // automatic encrypted backups, when you turned them on
console.log("COLMENA_READY " + origin);
// Windows ends this process without a clean exit: write the compiled-code cache now that
// every module is loaded (T3 Code flushes it once the server is ready).
try { (await import("node:module")).flushCompileCache?.(); } catch {}
// Prewarm (OpenClaw gateway prewarm): the access token and the model list are fresh before
// the first message, so the first answer does not wait for them.
setTimeout(() => {
  void (async () => {
    try {
      if (!aiConnected()) return;
      if (provider.kind === "chatgpt") await session.accessToken?.();
      await provider.models?.();
    } catch {}
  })();
}, 300).unref();
let closing = false;
async function close() {
  if (closing) return;
  closing = true;
  scheduler.stop();
  app.locals.watcher?.stop();
  webhooks.stop();
  peers.stop();
  desktop.close();
  runtime.projects?.servers.shutdown();
  runtime.projects?.canvas?.shutdown();
  runtime.code?.shutdown();
  provider.close?.(); // Claude Code processes of the «Claude Code de este ordenador» engine
  session.closePending();
  await runtime.shutdown();
  session.dispose();
  await vite?.close();
  server.closeAllConnections();
  await new Promise((resolve) => server.close(resolve));
  store.close();
  instance.release();
  process.exit(0);
}
process.on("SIGINT", close);
process.on("SIGTERM", close);
process.on("disconnect", close);

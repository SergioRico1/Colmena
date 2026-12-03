// Routine templates: when a person connects an app, Colmena offers one routine that fits it,
// ready to switch on (docs/CONNECTIONS.md › «Rutinas para tus apps»).
//
// A template is a real routine definition: when it runs (a time trigger, in the person's own
// time), which bot does it (by role: research, data, coordination), what it is asked to do, and
// where the result goes (the Bandeja, one chat with that bot, or a room). Each template names, per
// app, the exact tools it reads with; it is offered only when the connected app really exposes
// them (`offersFor`): the tool list of the connected MCP server, or the Composio actions Colmena
// already uses for that app. A guess that does not match fails closed: the template is not shown.
//
// Safe by default: a routine made from a template carries `readGrant: {apps, drafts}`, a grant of
// that one routine to READ those apps (and, where the app has a draft action, to leave drafts in
// your own account). It never covers a red line (send, publish, pay, delete, invite…), a change
// that is not a draft, a step that read injection phrases, a turn for another person or an
// incognito chat: those keep their usual path (asking you, «Aprobado por adelantado», or «Rutinas
// sin supervisión»), which this module never widens. The grant comes from the template on the
// server, never from what the client sends.
//
// Pure apart from the store it is given: no runtime, no network.
import { MAIL_TOOLS } from "./mcp/mail.mjs";
import { CURATED } from "./apptools.mjs";
import { catalogEntry } from "./mcp/catalog.mjs";
import { cleanTimeZone, zoned } from "./timezone.mjs";
import { mcpPolicy } from "./mcp/tools.mjs";

export const OUTPUTS = Object.freeze(["bandeja", "chat", "sala"]);
export const OFFER_STATES = Object.freeze(["seen", "declined", "activated", "dismissed"]);
// The Bandeja reminder stays during the visit it first appears in, then never again.
export const REMINDER_MS = 12 * 3600e3;

const WEEKDAYS = [1, 2, 3, 4, 5];
const ALL_DAYS = [0, 1, 2, 3, 4, 5, 6];

/**
 * The tools Colmena knows each app exposes, and where that was checked. Composio apps: the actions
 * Colmena already calls for them (server/apptools.mjs › CURATED). The mail connector: its own tool
 * list. Vendors' MCP servers: the tool names their documentation publishes (checked 2026-12-03).
 * Apps missing here (Linear, Jira, Notion) publish no tool names: their templates are offered
 * only when the connected server itself lists the tools.
 */
export const KNOWN_TOOLS = Object.freeze({
  mail: { tools: MAIL_TOOLS.map((t) => t.name), source: "server/mcp/mail.mjs › MAIL_TOOLS" },
  gmail: { tools: CURATED.gmail, source: "server/apptools.mjs › CURATED.gmail" },
  googlecalendar: { tools: CURATED.googlecalendar, source: "server/apptools.mjs › CURATED.googlecalendar" },
  googledrive: { tools: CURATED.googledrive, source: "server/apptools.mjs › CURATED.googledrive" },
  outlook: { tools: CURATED.outlook, source: "server/apptools.mjs › CURATED.outlook" },
  stripe: { tools: ["stripe_api_search", "stripe_api_details", "stripe_api_read", "stripe_api_write", "get_stripe_account_info", "search_stripe_documentation"], source: "https://docs.stripe.com/mcp (Herramientas, 2026-12-03)" },
  github: { tools: ["search_issues", "list_issues"], source: "https://github.com/github/github-mcp-server (README, 2026-12-03)" },
});

// Who does it, by role: the first enabled bot whose role says so, then by shape, then the seed.
const ROLES = {
  research: { words: /investig/i, shape: "capsule", seed: "nora" },
  data: { words: /datos|finanz/i, shape: "square", seed: "tomas" },
  coordinate: { words: /coordin/i, shape: "hex", seed: "atlas" },
};

const SAFE = "Solo lees y preparas: no envíes, no publiques, no borres ni pagues nada. Si algo de eso hace falta, dilo en el resumen y déjalo para mí.";
const SHORT = "Si no hay nada, dilo en una línea.";

/**
 * The catalogue. Per app, the first template whose tools the app exposes is its offer; the
 * second, if any, its alternative. `apps[app].tools` are the reads it needs; `draft` the action
 * that leaves a draft in your account (only where the app has one).
 */
export const TEMPLATES = Object.freeze([
  {
    id: "correo-pendiente", role: "research", output: "bandeja",
    title: "Correos que esperan respuesta",
    ask: (bot) => `¿Quieres que ${bot} te prepare cada mañana los correos que esperan respuesta?`,
    does: "te prepara",
    what: (drafts) => (drafts ? "los correos que esperan tu respuesta, con borradores listos para revisar" : "los correos que esperan tu respuesta"),
    schedule: { type: "dia", hora: "08:30", dias: WEEKDAYS },
    apps: {
      mail: { tools: ["search_messages", "read_message"], draft: "create_draft" },
      gmail: { tools: ["GMAIL_FETCH_EMAILS", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID"], draft: "GMAIL_CREATE_EMAIL_DRAFT" },
      outlook: { tools: ["OUTLOOK_OUTLOOK_LIST_MESSAGES"] },
    },
    prompt: (app, drafts) => [
      `Revisa los correos de ${app} de los últimos dos días y quédate con los que esperan una respuesta mía: me preguntan algo, me piden algo o tienen un plazo.`,
      "Deja fuera boletines, avisos automáticos, publicidad y lo que ya contesté.",
      drafts ? "Para cada uno, prepara un borrador de respuesta en mi cuenta, dentro de su conversación, para que yo lo revise y lo envíe." : "Para cada uno, escribe en dos líneas qué me piden y qué respondería.",
      "Termina con una lista breve: de quién, qué pide y para cuándo. " + SHORT,
      SAFE,
    ].join("\n"),
  },
  {
    id: "correo-facturas", role: "data", output: "bandeja",
    title: "Facturas y recibos de la semana",
    ask: (bot) => `¿Quieres que ${bot} te reúna cada lunes las facturas y recibos que te llegaron?`,
    does: "te reúne",
    what: () => "las facturas y recibos de la semana, con importes y vencimientos",
    schedule: { type: "semana", hora: "09:00", dia: 1 },
    apps: {
      mail: { tools: ["search_messages", "read_message"] },
      gmail: { tools: ["GMAIL_FETCH_EMAILS", "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID"] },
      outlook: { tools: ["OUTLOOK_OUTLOOK_LIST_MESSAGES"] },
    },
    prompt: (app) => [
      `Busca en ${app} las facturas, recibos y cargos que llegaron en los últimos siete días.`,
      "Haz una tabla: de quién, concepto, importe con su moneda, fecha y vencimiento si lo dice. Comprueba cada cifra en el correo; no inventes las que falten.",
      "Señala lo que vence esta semana y lo que parece repetido. " + SHORT,
      SAFE,
    ].join("\n"),
  },
  {
    id: "agenda-manana", role: "coordinate", output: "bandeja",
    title: "Tu día de mañana",
    ask: (bot) => `¿Quieres que ${bot} te resuma cada tarde el día de mañana y lo que necesitas preparar?`,
    does: "te resume",
    what: () => "tu día de mañana y lo que necesitas preparar",
    schedule: { type: "dia", hora: "18:00", dias: WEEKDAYS },
    apps: {
      googlecalendar: { tools: ["GOOGLECALENDAR_EVENTS_LIST"] },
      outlook: { tools: ["OUTLOOK_OUTLOOK_LIST_EVENTS"] },
    },
    prompt: (app) => [
      `Mira en ${app} lo que tengo el próximo día laborable.`,
      "Para cada reunión: hora, con quién y qué conviene llevar preparado (documentos, cifras, una decisión pendiente). Avisa de solapes y de huecos de menos de 15 minutos entre reuniones.",
      "Termina con lo primero que debería preparar. " + SHORT,
      SAFE,
    ].join("\n"),
  },
  {
    id: "documentos-semana", role: "research", output: "bandeja",
    title: "Documentos cambiados esta semana",
    ask: (bot) => `¿Quieres que ${bot} te cuente cada viernes qué documentos cambiaron y cuáles te afectan?`,
    does: "te cuenta",
    what: () => "los documentos que cambiaron esta semana y te afectan",
    schedule: { type: "semana", hora: "16:00", dia: 5 },
    apps: {
      googledrive: { tools: ["GOOGLEDRIVE_FIND_FILE"] },
      notion: { tools: ["notion-search", "notion-fetch"] },
    },
    prompt: (app) => [
      `Busca en ${app} los documentos que cambiaron en los últimos siete días.`,
      "Quédate con los que me afectan: me nombran, me los compartieron, son míos o tocan un plazo. Para cada uno: qué cambió, quién y por qué me importa.",
      SHORT,
      SAFE,
    ].join("\n"),
  },
  {
    id: "trabajo-parado", role: "coordinate", output: "bandeja",
    title: "Lo que se ha atascado",
    ask: (bot) => `¿Quieres que ${bot} te diga cada mañana qué está bloqueado o lleva días sin moverse?`,
    does: "te dice",
    what: () => "lo que se ha bloqueado o lleva días sin moverse",
    schedule: { type: "dia", hora: "09:00", dias: WEEKDAYS },
    apps: {
      linear: { tools: ["list_issues"] },
      atlassian: { tools: ["searchJiraIssuesUsingJql"] },
      github: { tools: ["search_issues"] },
    },
    prompt: (app) => [
      `Revisa en ${app} las tareas abiertas en las que estoy (asignadas, creadas por mí o donde me nombran).`,
      "Quédate con las bloqueadas y con las que llevan más de cinco días sin cambios. Para cada una: título, estado, desde cuándo está parada y quién podría moverla.",
      "Ordénalas por lo que más frena al resto. " + SHORT,
      SAFE,
    ].join("\n"),
  },
  {
    id: "pagos-fallidos", role: "data", output: "bandeja",
    title: "Pagos fallidos y reembolsos del día",
    ask: (bot) => `¿Quieres que ${bot} te avise cada tarde de los pagos fallidos y reembolsos del día?`,
    does: "te avisa de",
    what: () => "los pagos fallidos, disputas y reembolsos del día",
    schedule: { type: "dia", hora: "19:00", dias: ALL_DAYS },
    apps: {
      stripe: { tools: ["stripe_api_read"] },
    },
    prompt: (app) => [
      `Consulta en ${app}, solo leyendo, los pagos de las últimas 24 horas que fallaron, las disputas abiertas y los reembolsos.`,
      "Para cada uno: cliente, importe con su moneda, motivo y qué se podría hacer. Suma los importes por moneda. No inventes cifras.",
      SHORT,
      "Nunca cobres, reembolses ni cambies nada en " + app + ": solo lees. " + SAFE,
    ].join("\n"),
  },
]);

export const templateById = (id) => TEMPLATES.find((t) => t.id === id) || null;
/** Every app that has at least one template (catalogue ids). */
export const TEMPLATE_APPS = Object.freeze([...new Set(TEMPLATES.flatMap((t) => Object.keys(t.apps)))]);
/** Apps of the marketplace with no template, and why (for docs and the ideas page). */
export const NO_TEMPLATE = Object.freeze({
  hubspot: "Colmena aún no usa ninguna acción de HubSpot en Composio que haya podido comprobar.",
  calendly: "Calendly no publica los nombres de las herramientas de su servidor MCP.",
  slack: "Leer canales ajenos cada día cuesta mucho y aporta poco sin que digas qué canales.",
});

// ---------------------------------------------------------------- what an app exposes

const COMPOSIO = new Set(["gmail", "googlecalendar", "googledrive", "googlesheets", "outlook", "slack", "asana", "hubspot"]);
const isComposio = (app) => catalogEntry(app)?.auth === "composio" || COMPOSIO.has(app);

/**
 * What a connected app gives here: {connected, tools: Set, account}. Composio apps: an ACTIVE
 * account of that toolkit, and the actions Colmena knows for it. MCP apps (the mail connector and
 * the vendors' servers): a connected server of that catalogue entry, with the tools it listed.
 */
export function appState(store, accounts, app) {
  if (isComposio(app)) {
    const account = (accounts || []).find((a) => String(a.toolkit || "").toLowerCase() === app && (a.status || "ACTIVE") === "ACTIVE") || null;
    return { connected: !!account, tools: new Set(account ? KNOWN_TOOLS[app]?.tools || [] : []), account: account ? { id: account.id, alias: account.alias || null } : null };
  }
  // A tool counts only as what Colmena's own rules make of it (server/mcp/tools.mjs › mcpPolicy):
  // a read must run without asking («free»), a draft must not be a red line. A server that does not
  // mark a read as read-only (Stripe's money tools, say) gets no template: it would wait every time.
  const servers = store.list("mcpServers").filter((s) => s.catalogId === app && s.status === "connected");
  const tools = new Set();
  for (const s of servers) for (const t of s.tools || []) {
    const policy = mcpPolicy(t, s.catalogId || s.id);
    if (policy === "free") tools.add(t.name);
    else if (policy === "approval") tools.add("draft:" + t.name);
  }
  return { connected: servers.length > 0, tools, account: servers[0] ? { id: servers[0].id, alias: servers[0].account || null } : null };
}

/** Whether `template` fits `app` given the tools it exposes: {ok, drafts, missing}. */
export function fits(template, app, tools) {
  const spec = template?.apps?.[app];
  if (!spec) return { ok: false, drafts: false, missing: [] };
  const missing = spec.tools.filter((t) => !tools.has(t));
  // Composio apps list plain names; MCP servers mark a change that is not a red line «draft:».
  return { ok: missing.length === 0, drafts: !!spec.draft && (tools.has(spec.draft) || tools.has("draft:" + spec.draft)), missing };
}

/** The templates `app` can run now, its offer first: [{template, drafts}] (at most two). */
export function offersFor(store, accounts, app, { fresh = false } = {}) {
  const state = appState(store, accounts, app);
  if (!state.connected) return [];
  // `fresh`: an offer, not the ideas page: a template already running (for this app or another
  // account of the same kind, Gmail and IMAP mail say) is not offered again.
  const running = fresh ? new Set(store.list("automations").map((r) => r.template?.id).filter(Boolean)) : new Set();
  return TEMPLATES.filter((t) => !running.has(t.id)).map((t) => ({ template: t, ...fits(t, app, state.tools) })).filter((x) => x.ok).slice(0, 2).map(({ template, drafts }) => ({ template, drafts }));
}

// ---------------------------------------------------------------- bots, time and words

/** The bot of a role: by its role's words, then its shape, then the seed bot; Atlas at last. */
export function botForRole(bots, role) {
  const r = ROLES[role] || ROLES.coordinate;
  const live = (bots || []).filter((b) => b.enabled !== false && !b.archived && b.audience !== "yo");
  return live.find((b) => r.words.test(b.role || "")) || live.find((b) => b.shape === r.shape) || live.find((b) => b.id === r.seed) || live.find((b) => b.id === "atlas") || live[0] || null;
}

const pad = (n) => String(n).padStart(2, "0");
const localZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || null; } catch { return null; } };

/**
 * The template's time, said in the person's zone, as the routine's trigger in the zone routines
 * run in (the company's `settings.timezone`, else this computer's). When both are the same
 * nothing moves; otherwise each day and the hour are carried over (a day may change: 08:30 in
 * Madrid is 23:30 the day before in Los Angeles). → {type, config, shifted}.
 */
export function triggerFor(schedule, { personTz = null, companyTz = null, now = new Date() } = {}) {
  const person = cleanTimeZone(personTz);
  const rule = cleanTimeZone(companyTz) || localZone();
  const days = schedule.type === "semana" ? [schedule.dia] : schedule.dias;
  const [h, m] = schedule.hora.split(":").map(Number);
  let hora = schedule.hora;
  let mapped = days;
  if (person && rule && person !== rule) {
    const P = zoned(person), R = zoned(rule);
    const today = P.parts(now);
    mapped = days.map((d) => {
      // The next date that is weekday `d` in the person's zone, at the template's hour there.
      const ahead = (d - today.weekday + 7) % 7;
      const at = P.make(today.year, today.month, today.day + ahead, h, m);
      const p = R.parts(at);
      hora = pad(p.hours) + ":" + pad(p.minutes);
      return p.weekday;
    });
    mapped = [...new Set(mapped)].sort((a, b) => a - b);
  }
  const shifted = hora !== schedule.hora || mapped.join() !== days.join();
  if (schedule.type === "semana") return { type: "semana", config: { semDia: mapped[0], semHora: hora, semCada: "1" }, shifted };
  return { type: "dia", config: { hora, dias: mapped, festivo: "saltar" }, shifted };
}

const DAY = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const hourWords = (h) => h.replace(/^0/, "");
/** «Laborables a las 8:30», «Cada lunes a las 9:00», «Cada día a las 19:00» (the person's time). */
export function whenWords(schedule) {
  if (schedule.type === "semana") return `Cada ${DAY[schedule.dia]} a las ${hourWords(schedule.hora)}`;
  const d = [...schedule.dias].sort().join();
  return `${d === "1,2,3,4,5" ? "Laborables" : d === "0,1,2,3,4,5,6" ? "Cada día" : "Algunos días"} a las ${hourWords(schedule.hora)}`;
}
export const OUTPUT_WORDS = { bandeja: "en tu Bandeja", chat: "en un chat con {bot}", sala: "en la sala que elijas" };
export const outputWords = (output, bot) => (OUTPUT_WORDS[output] || OUTPUT_WORDS.bandeja).replace("{bot}", bot || "el bot");

/** «Gmail», «Correo», «Jira y Confluence»: the app as a label. */
const appLabel = (app) => (catalogEntry(app)?.name || app).replace(/\s*\(.*\)$/, "");
const appName = (app) => {
  const e = catalogEntry(app);
  if (!e) return app;
  return app === "mail" ? "tu correo" : e.name.replace(/\s*\(.*\)$/, "");
};

/** One offer as the screens get it. */
export function offerView(template, app, { bots = [], drafts = false, alt = false } = {}) {
  const bot = botForRole(bots, template.role);
  const name = bot?.name || "Atlas";
  return {
    id: template.id, app, appName: appName(app), appLabel: appLabel(app), title: template.title, alt,
    ask: template.ask(name), what: template.what(drafts), drafts,
    when: whenWords(template.schedule), schedule: { ...template.schedule }, output: template.output,
    where: outputWords(template.output, name),
    botId: bot?.id || "atlas", botName: name, role: template.role,
  };
}

// ---------------------------------------------------------------- the routine itself

/**
 * The routine a template makes for `app`: what POST /api/automations would create, plus the
 * server-side fields (`output`, `template`, `readGrant`). Throws when the app is not connected
 * or does not expose the template's tools.
 */
export function routineFrom(store, accounts, templateId, app, { personTz = null, output = null, roomId = null, botId = null, now = new Date() } = {}) {
  const template = templateById(templateId);
  if (!template || !template.apps[app]) throw Object.assign(Error("Esa idea no existe para esta app."), { status: 404 });
  const state = appState(store, accounts, app);
  if (!state.connected) throw Object.assign(Error(`Conecta ${appName(app)} antes de activar esta rutina.`), { status: 409 });
  const fit = fits(template, app, state.tools);
  if (!fit.ok) throw Object.assign(Error(`${appName(app)} no ofrece lo que esta rutina necesita para leer.`), { status: 409 });
  const bots = store.list("bots");
  const bot = (botId && bots.find((b) => b.id === botId && b.enabled !== false)) || botForRole(bots, template.role);
  const out = OUTPUTS.includes(output) ? output : template.output;
  const trigger = triggerFor(template.schedule, { personTz, companyTz: store.get("settings", "main")?.timezone || null, now });
  const delivery = out === "sala" ? { mode: "sala", missionId: roomId || null } : out === "chat" ? { mode: "misma" } : { mode: "nueva" };
  return {
    // «Correos que esperan respuesta · Gmail personal»: the account's name tells two apart.
    name: (template.title + " · " + (state.account?.alias || appName(app))).slice(0, 100),
    what: template.does + " " + template.what(fit.drafts),
    botId: bot?.id || "atlas",
    prompt: template.prompt(appName(app), fit.drafts) + (state.account?.alias ? `\n(Cuenta: ${state.account.alias}.)` : ""),
    trigger: { type: trigger.type, config: trigger.config, sentence: whenWords(template.schedule).toLowerCase() },
    notify: "resultado", needs: [], delivery, output: out,
    template: { id: template.id, app, tz: cleanTimeZone(personTz) },
    readGrant: grantFor(template, app, fit.drafts),
  };
}

/** The read grant of a template's routine: the app it reads, and whether it may leave drafts. */
export const grantFor = (template, app, drafts) => ({ apps: [app], drafts: !!drafts, template: template.id });

// The grant at run time lives in ./routine-grant.mjs (the apps and MCP paths import it alone).
export { isDraftTool, routineGrant } from "./routine-grant.mjs";

// ---------------------------------------------------------------- offers: once, never nagging

/** The offer state of an app: {id, state, seenAt, remindedAt, decidedAt, templateId}. */
export const offerOf = (store, app) => store.get("routineOffers", app) || null;

/** Records what the person did with an app's offer. «declined» and «activated» are final. */
export function markOffer(store, app, state, { templateId = null, at = new Date().toISOString() } = {}) {
  if (!OFFER_STATES.includes(state)) throw Object.assign(Error("Ese estado no existe."), { status: 400 });
  const old = offerOf(store, app);
  if (old && ["declined", "activated"].includes(old.state) && state === "seen") return old;
  return store.put("routineOffers", {
    ...(old || {}), id: app, state, templateId: templateId || old?.templateId || null,
    ...(state === "seen" ? { seenAt: old?.seenAt || at } : { decidedAt: at }),
  });
}

/** Whether the after-connect card may show for an app (never after «No, gracias» or once activated). */
export const mayOffer = (store, app) => !["declined", "activated", "dismissed"].includes(offerOf(store, app)?.state);

/**
 * The one Bandeja reminder: an app whose offer you saw and left unanswered, still connected and
 * still fitting. It appears in one visit (REMINDER_MS from the first time it is read) and never
 * again; answering or dismissing it ends it at once. → {app, offer} or null.
 */
export function reminder(store, accounts, { time = Date.now(), mark = true } = {}) {
  const seen = store.list("routineOffers").filter((o) => o.state === "seen").sort((a, b) => String(b.seenAt || "").localeCompare(String(a.seenAt || "")));
  for (const o of seen) {
    if (o.remindedAt && time - Date.parse(o.remindedAt) > REMINDER_MS) continue;
    const offers = offersFor(store, accounts, o.id, { fresh: true });
    if (!offers.length) continue;
    if (!o.remindedAt && mark) store.put("routineOffers", { ...o, remindedAt: new Date(time).toISOString() });
    return { app: o.id, ...offers[0] };
  }
  return null;
}

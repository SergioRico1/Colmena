// What a room's live panel shows (components/room/LivePanel.jsx, docs/SCREENS.md › Sala): the
// things the bots are building, newest first; what one of them is doing right now (the status
// pill); and how they talk to each other (hand-offs and two bots on the same file). Pure: the
// room passes records in, nothing here fetches or subscribes.

export const LIVE_TABS = Object.freeze([
  { id: "vista", label: "Vista previa" },
  { id: "lienzo", label: "Lienzo" },
  { id: "vivo", label: "En vivo" },
]);

// Device sizes of a web preview: the frame's CSS width (null = the panel's width).
export const DEVICES = Object.freeze([
  { id: "movil", label: "Móvil", width: 390 },
  { id: "tableta", label: "Tableta", width: 820 },
  { id: "ordenador", label: "Ordenador", width: null },
]);

const fmt = (a) => String(a?.format || "").toLowerCase();
const time = (iso) => { const t = Date.parse(iso || ""); return Number.isFinite(t) ? t : 0; };

/** The kind of preview an artifact gets, or null when there is nothing to look at beyond its text card. */
export function artifactPreview(a) {
  if (!a?.id) return null;
  if (fmt(a) === "pptx" && Number(a.slides) > 0) return "deck";
  if (/\.html?$/i.test(a.workFile || "") || fmt(a) === "html") return "page";
  if (fmt(a) === "docx" && a.paged) return "doc";
  if (fmt(a) === "xlsx" && Array.isArray(a.sheets) && a.sheets.length) return "sheet";
  if (fmt(a) === "png" || fmt(a) === "svg") return "image";
  if (fmt(a) === "pdf") return "pdf";
  return null;
}

/** Can the canvas point at parts of it? Web pages, decks and running dev servers. */
export const canvasable = (source) => !!source && (source.kind === "page" || source.kind === "deck" || (source.kind === "server" && source.running));

/**
 * Everything the panel can show, newest first: the room's dev servers (running, or a static one
 * that can be started) and the deliverables with a preview.
 * `projects`: [{project, kind, server}] (GET /missions/:id/canvas/projects).
 */
export function liveSources({ artifacts = [], projects = [] } = {}) {
  const out = [];
  for (const p of projects || []) {
    const s = p.server;
    const running = s?.status === "running";
    if (!running && p.kind !== "static" && s?.status !== "starting") continue;
    out.push({ key: "server:" + p.project, kind: "server", project: p.project, title: p.project, running, starting: s?.status === "starting", startable: !running && p.kind === "static", at: time(s?.startedAt) || 1 });
  }
  for (const a of artifacts || []) {
    const kind = artifactPreview(a);
    if (!kind) continue;
    out.push({ key: "art:" + a.id, kind, artifactId: a.id, title: a.title || "Entregable", botId: a.botId || null, slides: Number(a.slides) || 0, at: time(a.updatedAt || a.createdAt) });
  }
  // A running server is the work in progress: it leads; then the newest deliverable.
  return out.sort((x, y) => Number(!!y.running) - Number(!!x.running) || y.at - x.at);
}

const cap = (s) => { const t = String(s || "").trim(); return t ? t[0].toUpperCase() + t.slice(1) : t; };

/**
 * The status pill: the bot whose work changed last and what it is doing, in one line
 * («Nora · Programando src/lib/goals.ts»). From the live activity first; a running step's last
 * recorded action after a reload; a bot writing its answer otherwise. Null when nobody works.
 */
export function liveStatus({ activity = [], live = [], steps = [], findBot = () => null } = {}) {
  const now = [...(activity || [])].filter((a) => a?.botId && a.verb).sort((x, y) => (y.at || 0) - (x.at || 0))[0];
  if (now) return { bot: findBot(now.botId), botId: now.botId, text: [cap(now.verb), now.detail].filter(Boolean).join(" ") };
  const running = (steps || []).filter((s) => s.status === "running" && s.botId && !s.stalled).sort((x, y) => time(y.startedAt) - time(x.startedAt));
  for (const s of running) {
    const last = (s.activity || []).filter((e) => e?.verb).at(-1);
    if (last) return { bot: findBot(s.botId), botId: s.botId, text: [cap(last.verb), last.detail].filter(Boolean).join(" ") };
  }
  const writing = (live || []).find((l) => l?.botId);
  if (writing) return { bot: findBot(writing.botId), botId: writing.botId, text: "Escribiendo la respuesta" };
  if (running[0]) return { bot: findBot(running[0].botId), botId: running[0].botId, text: "Trabajando" };
  return null;
}

const WRITES = new Set(["programando", "escribiendo", "calculando", "creando imagen", "editando", "guardando"]);
const PATHLIKE = /^[\w@.\-/ ]{1,160}\.[A-Za-z0-9]{1,8}$/;
const CLASH_MS = 15 * 60 * 1000;

/**
 * Two (or more) bots changing the same file: [{path, botIds, at, live}]. A file counts when a
 * step that is running, or ended in the last 15 minutes, wrote it; `live` when one still runs.
 */
export function botClashes(steps = [], { now = Date.now() } = {}) {
  const by = new Map(); // path → Map(botId → {at, running})
  for (const s of steps || []) {
    if (!s?.botId) continue;
    const running = s.status === "running";
    const ended = time(s.completedAt);
    if (!running && !(ended && now - ended < CLASH_MS)) continue;
    for (const e of s.activity || []) {
      const path = String(e?.detail || "").trim();
      if (!WRITES.has(String(e?.verb || "")) || !PATHLIKE.test(path)) continue;
      const bots = by.get(path) || new Map();
      const prev = bots.get(s.botId);
      const at = time(e.at) || ended || time(s.startedAt);
      bots.set(s.botId, { at: Math.max(prev?.at || 0, at), running: running || !!prev?.running });
      by.set(path, bots);
    }
  }
  const out = [];
  for (const [path, bots] of by) {
    if (bots.size < 2) continue;
    const list = [...bots.entries()].sort((a, b) => a[1].at - b[1].at);
    out.push({ path, botIds: list.map(([id]) => id), at: Math.max(...list.map(([, v]) => v.at)), live: list.some(([, v]) => v.running) });
  }
  return out.sort((a, b) => b.at - a.at);
}

/** Hand-offs between bots from the room's bot-to-bot thread: one bot to another, newest last. */
export function handoffs(thread = [], { limit = 8 } = {}) {
  return (thread || []).filter((t) => t?.from && t.to && t.from !== "user" && t.to !== "user" && t.from !== t.to)
    .sort((a, b) => time(a.at) - time(b.at)).slice(-limit)
    .map((t) => ({ id: t.id, from: t.from, to: t.to, text: String(t.text || "").replace(/\s+/g, " ").trim(), at: t.at || null }));
}

// A bot's role as the short verb of the pill on its messages («hecho · coordina»).
const ROLE_VERB = [
  [/coordin/i, "coordina"], [/investig|research/i, "investiga"], [/dato|anal[ií]/i, "analiza"], [/dise[nñ]/i, "diseña"],
  [/redac|escrit|texto/i, "redacta"], [/c[oó]digo|program|desarroll/i, "programa"], [/legal|contrat/i, "revisa"],
];
export function roleVerb(role) {
  const r = String(role || "");
  for (const [re, verb] of ROLE_VERB) if (re.test(r)) return verb;
  return r ? r.toLowerCase() : "";
}

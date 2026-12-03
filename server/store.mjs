import { randomUUID } from "node:crypto";
import { checkKey, eventAad, initEncrypted, isMetaField, metaOf, recordAad, recordCipher } from "./db-crypto.mjs";
import { defaultDriver } from "./store-driver.mjs";

export const now = () => new Date().toISOString();
export const id = () => randomUUID();

// Access levels per tool: 'none' | 'lee' | 'escribe' | 'pide' (reads, asks to write).
export const TOOL_KEYS = ["correo", "calendario", "carpeta", "hojas", "chat", "erp"];
const tools = (correo, calendario, carpeta, hojas, chat, erp = "none") => ({ correo, calendario, carpeta, hojas, chat, erp });
export const NO_TOOLS = tools("none", "none", "none", "none", "none");

export const BOT_DEFAULTS = Object.freeze({
  enabled: true,
  audience: "equipo",
  autonomy: "avisa",
  thinking: "equilibrado",
  location: "local",
  personality: { tono: 50, detalle: 50, riesgo: 30 },
  helpers: [],
  delegateFreely: false,
  channels: { colmena: true, correo: false, chat: false, movil: false },
  usesChatGPT: true,
});

// Seeds follow design/Bienvenida + design/Ajustes (matrix «Quién usa qué»).
const SEEDS = [
  ["atlas", "Atlas", "Coordinador", "Convierte objetivos en pasos claros. Reparte responsabilidades y entrega una síntesis respaldada por el trabajo del equipo.", "#12131A", "hex", tools("escribe", "escribe", "escribe", "escribe", "escribe")],
  ["nora", "Nora", "Investigación", "Contrasta datos, identifica lagunas y cita las fuentes realmente consultadas. Curiosa, rigurosa y directa.", "#2F6BFF", "capsule", tools("none", "none", "escribe", "escribe", "escribe")],
  ["tomas", "Tomás", "Datos y finanzas", "Analiza datos y supuestos. Comprueba cifras y unidades; nunca inventes datos ausentes. Metódico y preciso.", "#0B8A5F", "square", tools("escribe", "none", "pide", "escribe", "escribe")],
  ["iris", "Iris", "Diseño", "Propone direcciones visuales y especificaciones concretas. No afirmes generar imágenes sin una herramienta disponible. Imaginativa y exigente.", "#FF5CA8", "diamond", tools("none", "none", "escribe", "escribe", "escribe")],
  ["vera", "Vera", "Redacción", "Redacta con voz humana, estructura clara y precisión. Adapta el tono al público. Cercana y con criterio.", "#7B4DFF", "leaf", tools("escribe", "escribe", "escribe", "none", "escribe")],
  ["bruno", "Bruno", "Código", "Resuelve problemas técnicos, produce código revisable y distingue pruebas ejecutadas de recomendaciones. Pragmático y cuidadoso.", "#FF7A1A", "arch", tools("none", "none", "escribe", "escribe", "escribe")],
];
// Roles written by earlier versions; migrated to the approved design names.
// Instructions of earlier seeds (without accents), replaced only if never edited.
const LEGACY_INSTRUCTIONS = {
  atlas: "Convierte objetivos en pasos claros. Reparte responsabilidades y entrega una sintesis respaldada por el trabajo del equipo.",
  nora: "Contrasta datos, identifica lagunas y cita las fuentes realmente consultadas. Curiosa, rigurosa y directa.",
  tomas: "Analiza datos y supuestos. Comprueba cifras y unidades; nunca inventes datos ausentes. Metodico y preciso.",
  iris: "Propone direcciones visuales y especificaciones concretas. No afirmes generar imagenes sin una herramienta disponible. Imaginativa y exigente.",
  vera: "Redacta con voz humana, estructura clara y precision. Adapta el tono al publico. Cercana y con criterio.",
  bruno: "Resuelve problemas tecnicos, produce codigo revisable y distingue pruebas ejecutadas de recomendaciones. Pragmatico y cuidadoso.",
};
const LEGACY_ROLES = { "Investigacion": "Investigación", "Diseno y creatividad": "Diseño", "Comunicacion": "Redacción", "Codigo y sistemas": "Código" };

export const LEO = {
  id: "leo",
  name: "Leo",
  role: "Asistente legal",
  instructions:
    "Revisas los contratos con proveedores. Señalas renovaciones automáticas, penalizaciones, permanencias y cambios de precio, citando la página. Llevas un calendario de renovaciones y avisas 30 días antes de cada preaviso. No das consejo legal definitivo: si algo es dudoso, lo dices y propones consultarlo con tu asesoría.",
  color: "#0E7C86",
  shape: "capsule",
  autonomy: "sugiere",
  tools: tools("none", "escribe", "lee", "none", "escribe"),
};

export const BOT_SEEDS = SEEDS.map(([botId, name, role, instructions, color, shape, botTools]) => ({
  ...structuredClone(BOT_DEFAULTS),
  id: botId,
  name,
  role,
  instructions,
  color,
  shape,
  tools: botTools,
  builtin: true,
  createdAt: now(),
}));
export const SEED_TOOLS = Object.fromEntries([...SEEDS.map((s) => [s[0], s[6]]), ["leo", LEO.tools]]);

export const SETTINGS_DEFAULTS = Object.freeze({
  model: "",
  spaceName: "Mi espacio",
  userName: "Tu cuenta",
  userRole: "Administrador",
  onboarded: false,
  learning: true,
  limits: { monthlyTokens: null, pauseAtLimit: true, warnAt80: true },
  fallback: "none",
  paused: false,
});

/** Bot with every contract field present; existing values always win. */
export function withBotDefaults(bot) {
  const d = structuredClone(BOT_DEFAULTS);
  return {
    ...d,
    ...bot,
    personality: { ...d.personality, ...(bot.personality || {}) },
    channels: { ...d.channels, ...(bot.channels || {}) },
    tools: { ...(SEED_TOOLS[bot.id] && bot.builtin !== false ? SEED_TOOLS[bot.id] : NO_TOOLS), ...(bot.tools || {}) },
    helpers: Array.isArray(bot.helpers) ? bot.helpers : [],
  };
}

const EVENT_RETENTION_DAYS = 30;
// Tool bodies older than this keep a preview only (pruneReceipts).
// Durable Object rows hold 2 MB at most: bigger bodies go into pieces (Store#spill).
const SPILL_AT = 1800 * 1024, SPILL_PART = 1024 * 1024, SPILL_BYTE = 0xfe;
const SLIM_AFTER_DAYS = 7, SLIM_MAX = 32 * 1024, PREVIEW_CHARS = 4000;

/** The database is encrypted and its key is missing or wrong (db-key.mjs, db-crypto.mjs). */
export class StoreKeyError extends Error {
  constructor(message) { super(message); this.code = "COLMENA_DB_KEY"; }
}

export class Store {
  /**
   * `key`: the 32-byte key of an encrypted database (ignored for a plain one).
   * `keyProvider`: () => that key, for a host whose key is a secret of its own (the cloud: one per
   * workspace, no DPAPI). With it a new database is created encrypted, and a plain one refuses to open.
   * `driver`: the SQL driver (store-driver.mjs); by default node:sqlite on `directory`. With a
   * driver of its own, `directory` may be null (a Durable Object has no data folder).
   */
  constructor(directory, { key = null, keyProvider = null, driver = null } = {}) {
    this.directory = directory ?? null;
    this.db = driver || defaultDriver(directory);
    // Encrypted (db-crypto.mjs): every record's data and every event is AES-256-GCM; kind, id
    // and a few index fields (`meta`) stay readable.
    this.cipher = null;
    let marked = this.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='colmena_meta'").get() &&
      this.db.prepare("SELECT value FROM colmena_meta WHERE key='encryption'").get()?.value;
    // New = no `records` yet (every store has it from its first open). Not «no table at all»: a
    // Durable Object's database is never empty, the platform keeps tables of its own there.
    const fresh = !this.db.prepare("SELECT 1 AS x FROM sqlite_master WHERE type='table' AND name='records'").get();
    if (keyProvider) {
      key = keyProvider();
      if (fresh) {
        this.db.transaction(() => initEncrypted(this.db, recordCipher(key)));
        marked = true;
      } else if (!marked) {
        this.db.close();
        throw new StoreKeyError("This database is not encrypted, and its host requires encryption.");
      }
    }
    if (marked) {
      if (!key) { this.db.close(); throw new StoreKeyError("La base de datos de Colmena está cifrada y no encuentro su clave en este ordenador. Restaura una copia de seguridad para recuperar tus datos."); }
      const cipher = recordCipher(key);
      if (!checkKey(this.db, cipher)) { this.db.close(); throw new StoreKeyError("La clave guardada no abre la base de datos de Colmena. Restaura una copia de seguridad para recuperar tus datos."); }
      this.cipher = cipher;
    }
    this.encrypted = !!this.cipher;
    // WAL and friends on the desktop (store-driver.mjs › NodeDriver.setup); nothing on a DO.
    this.db.setup({ fresh });
    this.db.exec(
      "CREATE TABLE IF NOT EXISTS records (kind TEXT NOT NULL,id TEXT NOT NULL,data TEXT NOT NULL, PRIMARY KEY(kind,id));" +
        "CREATE TABLE IF NOT EXISTS events (seq INTEGER PRIMARY KEY AUTOINCREMENT,mission TEXT,data TEXT NOT NULL);" +
        "CREATE INDEX IF NOT EXISTS events_mission ON events(mission, seq);" +
        "CREATE INDEX IF NOT EXISTS records_mission ON records(kind, json_extract(data,'$.missionId'));",
    );
    // Conversations with people are read by pages: (kind, shareId, at) walks one conversation in
    // order without touching the rest. Encrypted, the index reads the readable `meta` (db-crypto.mjs).
    // Made here for databases of any age; an older Colmena keeps it up to date without using it.
    if (this.db.kind === "do") this.db.exec("CREATE TABLE IF NOT EXISTS colmena_spill (kind TEXT NOT NULL, id TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(kind, id, part))");
    const src = this.cipher ? "meta" : "data";
    this.db.exec(`CREATE INDEX IF NOT EXISTS records_share ON records(kind, json_extract(${src},'$.shareId'), json_extract(${src},'$.at'));`);
    this.listeners = new Set();
    // Per-person fields of a hosted workspace (server/identity.mjs › personalFields); none on the desktop.
    this.personal = null;
    this.depth = 0;
    this.queued = [];
    this.statements = new Map();
    this.migrate();
    this.purgeEvents();
  }
  sql(text) {
    let s = this.statements.get(text);
    if (!s) this.statements.set(text, (s = this.db.prepare(text)));
    return s;
  }
  migrate() {
    this.tx(() => {
      const fresh = !this.get("settings", "main");
      if (fresh) for (const b of BOT_SEEDS) this.put("bots", b);
      const settings = this.get("settings", "main") || { id: "main" };
      const merged = {
        ...structuredClone(SETTINGS_DEFAULTS),
        ...settings,
        limits: { ...SETTINGS_DEFAULTS.limits, ...(settings.limits || {}) },
      };
      // Autonomy by default (2026-10-20): changes that stay in your own accounts run on their
      // own, so the app columns set to «Lee» become «Escribe» once. «Pide para escribir» and
      // «No» are kept; a «Lee» you choose afterwards stays.
      const appWrites = !fresh && !settings.appWrites;
      if (!settings.appWrites) merged.appWrites = true;
      // Bots unique per person (server/bot-looks.mjs): a new installation gets names and colours
      // of its own once the identity is known; an existing one, colours only.
      if (!settings.botLooks) merged.botLooks = { state: fresh ? "fresh" : "update" };
      if (JSON.stringify(merged) !== JSON.stringify(settings)) this.put("settings", merged);
      const seedIds = new Set([...SEEDS.map((s) => s[0]), "leo"]);
      for (const bot of this.list("bots")) {
        const next = withBotDefaults({ ...bot, builtin: bot.builtin ?? seedIds.has(bot.id) });
        if (appWrites) for (const [key, value] of Object.entries(next.tools || {})) if (value === "lee") next.tools[key] = "escribe";
        if (next.builtin && LEGACY_ROLES[next.role]) next.role = LEGACY_ROLES[next.role];
        if (next.builtin && LEGACY_INSTRUCTIONS[next.id] === next.instructions)
          next.instructions = BOT_SEEDS.find((b) => b.id === next.id).instructions;
        if (next.builtin && next.id === "tomas" && next.name === "Tomas") next.name = "Tomás";
        // Colmena 3: Atlas, who coordinates, is drawn in ink; honey only ever means «te necesita».
        if (next.builtin && next.id === "atlas" && next.color === "#FFC93C") next.color = "#12131A";
        // Circles are people (2026-11-13): a bot drawn as a circle becomes the capsule.
        if (next.shape === "circle") next.shape = "capsule";
        // Desktop-only for now: always on this computer, no mobile channel.
        next.location = "local";
        next.channels.movil = false;
        if (JSON.stringify(next) !== JSON.stringify(bot)) this.put("bots", next);
      }
    });
  }
  /** Runs `fn` atomically (BEGIN IMMEDIATE, or the DO's transactionSync). Nested calls join the outer transaction. */
  tx(fn) {
    if (this.depth > 0) {
      this.depth++;
      try {
        return this.check(fn());
      } finally {
        this.depth--;
      }
    }
    this.depth = 1;
    let result;
    try {
      // BEGIN IMMEDIATE … COMMIT on node:sqlite; transactionSync on a Durable Object.
      result = this.db.transaction(() => this.check(fn()));
    } catch (error) {
      this.queued = [];
      throw error;
    } finally {
      this.depth = 0;
    }
    const pending = this.queued;
    this.queued = [];
    for (const change of pending) this.dispatch(change);
    return result;
  }
  check(result) {
    if (result && typeof result.then === "function")
      throw Error("Las transacciones del almacén deben ser síncronas.");
    return result;
  }
  notify(change) {
    if (this.depth > 0) this.queued.push(change);
    else this.dispatch(change);
  }
  dispatch(change) {
    for (const fn of [...this.listeners]) {
      try {
        fn(change);
      } catch (error) {
        console.warn("Colmena: un oyente del almacén falló: " + error.message);
      }
    }
  }
  /** A stored row back to its record (decrypted when the database is encrypted). */
  decode(kind, id, data) {
    data = this.unspill(kind, id, data);
    const record = JSON.parse(this.cipher ? this.cipher.decrypt(data, recordAad(kind, id)) : data);
    return this.personal ? this.personal.read(kind, record) : record;
  }
  list(kind) {
    return this.sql("SELECT id, data FROM records WHERE kind=? ORDER BY rowid")
      .all(kind)
      .map((r) => this.decode(kind, r.id, r.data));
  }
  /** Records of a kind whose top-level `field` equals `value` (indexed for missionId and shareId). */
  where(kind, field, value) {
    if (!/^[A-Za-z0-9_]+$/.test(field)) throw Error("Campo no válido.");
    // Encrypted: the index fields are readable in `meta`; any other field is filtered after decrypting.
    if (this.cipher && !isMetaField(field)) return this.list(kind).filter((r) => r[field] === value);
    return this.sql(`SELECT id, data FROM records WHERE kind=? AND json_extract(${this.cipher ? "meta" : "data"},'$.${field}')=? ORDER BY rowid`)
      .all(kind, value)
      .map((r) => this.decode(kind, r.id, r.data));
  }
  /**
   * Records of a kind whose top-level `field` equals `value`, in the order of their `at` (then
   * id): newest first, or oldest first with `asc`. `before` / `after` {at, id}: only what comes
   * below / above that row; `lacks` / `has`: a top-level field that must be unset / set;
   * `limit` 0: no limit.
   * For shareId it is one walk of the (kind, shareId, at) index: a page of a long conversation
   * reads its own rows only.
   */
  ordered(kind, field, value, { before = null, after = null, limit = 0, asc = false, lacks = null, has = null } = {}) {
    if (![field, lacks, has].every((f) => f === null || /^[A-Za-z0-9_]+$/.test(f))) throw Error("Campo no válido.");
    const cursor = (c) => (c && typeof c.at === "string" ? { at: c.at, id: String(c.id ?? "") } : null);
    const lo = cursor(after), hi = cursor(before), max = Math.max(0, Math.floor(limit) || 0);
    // Encrypted and not an index field: filtered and sorted after decrypting.
    if (this.cipher && ![field, lacks, has, "at"].every((f) => f === null || isMetaField(f))) {
      const cmp = (a, b) => String(a.at ?? "").localeCompare(String(b.at ?? "")) || String(a.id).localeCompare(String(b.id));
      const rows = this.list(kind).filter((r) => r[field] === value && typeof r.at === "string" && (!lacks || r[lacks] == null) && (!has || r[has] != null) && (!hi || cmp(r, hi) < 0) && (!lo || cmp(r, lo) > 0)).sort(cmp);
      if (!asc) rows.reverse();
      return max ? rows.slice(0, max) : rows;
    }
    const src = this.cipher ? "meta" : "data";
    const at = `json_extract(${src},'$.at')`;
    const args = [kind, value];
    let text = `SELECT id, data FROM records WHERE kind=? AND json_extract(${src},'$.${field}')=?`;
    if (lacks) text += ` AND json_extract(${src},'$.${lacks}') IS NULL`;
    if (has) text += ` AND json_extract(${src},'$.${has}') IS NOT NULL`;
    if (hi) { text += ` AND (${at} < ? OR (${at} = ? AND id < ?))`; args.push(hi.at, hi.at, hi.id); }
    else text += ` AND ${at} IS NOT NULL`;
    if (lo) { text += ` AND (${at} > ? OR (${at} = ? AND id > ?))`; args.push(lo.at, lo.at, lo.id); }
    text += asc ? ` ORDER BY ${at} ASC, id ASC` : ` ORDER BY ${at} DESC, id DESC`;
    if (max) { text += " LIMIT ?"; args.push(max); }
    return this.sql(text).all(...args).map((r) => this.decode(kind, r.id, r.data));
  }
  /**
   * How many records of a kind have `field` equal to `value`, without reading them: for shareId
   * one walk of the (kind, shareId, at) index (the Bandeja's counts: server/inbox.mjs).
   */
  count(kind, field, value) {
    if (!/^[A-Za-z0-9_]+$/.test(field)) throw Error("Campo no válido.");
    if (this.cipher && !isMetaField(field)) return this.list(kind).filter((r) => r[field] === value).length;
    const src = this.cipher ? "meta" : "data";
    return Number(this.sql(`SELECT COUNT(*) AS n FROM records WHERE kind=? AND json_extract(${src},'$.${field}')=?`).get(kind, value)?.n || 0);
  }
  /** Selected top-level fields of every record of a kind, without parsing the full JSON in JS. */
  columns(kind, fields) {
    if (!fields.every((f) => /^[A-Za-z0-9_]+$/.test(f))) throw Error("Campo no válido.");
    if (this.cipher) {
      const pick = (r) => Object.fromEntries(fields.map((f) => [f, r[f] ?? null]));
      if (fields.every((f) => f === "id" || isMetaField(f)))
        return this.sql("SELECT id, meta FROM records WHERE kind=? ORDER BY rowid").all(kind).map((r) => pick({ ...JSON.parse(r.meta || "{}"), id: r.id }));
      return this.list(kind).map(pick);
    }
    const select = fields.map((f) => `json_extract(data,'$.${f}') AS "${f}"`).join(",");
    return this.sql(`SELECT ${select} FROM records WHERE kind=? ORDER BY rowid`).all(kind);
  }
  /** Every record of a kind without some heavy top-level fields (dropped by SQLite, never parsed in JS). */
  listWithout(kind, fields) {
    if (!fields.length || !fields.every((f) => /^[A-Za-z0-9_]+$/.test(f))) throw Error("Campo no válido.");
    // Encrypted: the bodies have to be decrypted with the rest, then dropped.
    if (this.cipher)
      return this.sql("SELECT id, data FROM records WHERE kind=? ORDER BY rowid").all(kind)
        .map((r) => { const v = this.decode(kind, r.id, r.data); for (const f of fields) delete v[f]; return v; });
    const paths = fields.map((f) => `'$.${f}'`).join(",");
    return this.sql(`SELECT id, json_remove(data,${paths}) AS data FROM records WHERE kind=? ORDER BY rowid`)
      .all(kind)
      .map((r) => { const v = JSON.parse(r.data); if (v?.__spill === undefined) return v; const full = this.decode(kind, r.id, JSON.stringify(v)); for (const f of fields) delete full[f]; return full; });
  }
  /** A record as stored, without anyone's personal view (Store#personal). */
  raw(kind, id) {
    const row = this.sql("SELECT data FROM records WHERE kind=? AND id=?").get(kind, id);
    if (!row) return null;
    const data = this.unspill(kind, id, row.data);
    return JSON.parse(this.cipher ? this.cipher.decrypt(data, recordAad(kind, id)) : data);
  }
  /**
   * Values too big for one row (docs/CLOUD.md › Phase 2 › Big values). A Durable Object row holds
   * at most 2 MB, so on the DO driver a stored body over SPILL_AT is cut into rows of
   * colmena_spill and the record keeps a marker; reading puts it back together. The store is
   * synchronous (2,200 call sites), so the pieces stay in the object's own SQLite: an R2 read
   * cannot be awaited here. The desktop (node:sqlite) has no such limit and never spills.
   */
  spill(kind, id, body) {
    if (this.db.kind !== "do") return body;
    this.sql("DELETE FROM colmena_spill WHERE kind=? AND id=?").run(kind, id);
    const bytes = typeof body === "string" ? Buffer.from(body, "utf8") : Buffer.from(body);
    if (bytes.length <= SPILL_AT) return body;
    const parts = Math.ceil(bytes.length / SPILL_PART);
    for (let i = 0; i < parts; i++) this.sql("INSERT INTO colmena_spill(kind,id,part,data) VALUES(?,?,?,?)").run(kind, id, i, bytes.subarray(i * SPILL_PART, (i + 1) * SPILL_PART));
    const marker = JSON.stringify({ __spill: parts, bytes: bytes.length, text: typeof body === "string" });
    return this.cipher ? Buffer.concat([Buffer.from([SPILL_BYTE]), Buffer.from(marker, "utf8")]) : marker;
  }
  unspill(kind, id, data) {
    let marker = null;
    if (data == null) return data;
    if (typeof data === "string") { if (!data.startsWith('{"__spill":')) return data; marker = JSON.parse(data); }
    else {
      const b = Buffer.from(data instanceof ArrayBuffer ? new Uint8Array(data) : data);
      if (b[0] !== SPILL_BYTE) return data;
      marker = JSON.parse(b.subarray(1).toString("utf8"));
    }
    const rows = this.sql("SELECT data FROM colmena_spill WHERE kind=? AND id=? ORDER BY part").all(kind, id);
    if (rows.length !== marker.__spill) throw Error("Un registro grande está incompleto (" + kind + "/" + id + ").");
    const whole = Buffer.concat(rows.map((r) => Buffer.from(r.data instanceof ArrayBuffer ? new Uint8Array(r.data) : r.data)));
    return marker.text ? whole.toString("utf8") : whole;
  }
  get(kind, id) {
    // An id that is not text (a model's missing or wrong-typed argument) names no record.
    if (typeof id !== "string" && !Number.isFinite(id)) return null;
    const row = this.sql("SELECT data FROM records WHERE kind=? AND id=?").get(kind, id);
    return row ? this.decode(kind, id, row.data) : null;
  }
  /** `silent`: no listener hears of it (bulk upkeep, and records nobody watches: histories.mjs). */
  put(kind, data, { silent = false } = {}) {
    if (!data || typeof data.id !== "string" || !data.id) throw Error("Registro sin identificador.");
    const existed = !!this.sql("SELECT 1 AS x FROM records WHERE kind=? AND id=?").get(kind, data.id);
    // Hosted: what belongs to each person goes into their slot of the record (server/identity.mjs).
    if (this.personal) data = this.personal.write(kind, data, existed ? this.raw(kind, data.id) : null);
    if (this.cipher)
      this.sql("INSERT INTO records(kind,id,data,meta) VALUES(?,?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data, meta=excluded.meta")
        .run(kind, data.id, this.spill(kind, data.id, this.cipher.encrypt(JSON.stringify(data), recordAad(kind, data.id))), metaOf(data));
    else
      this.sql("INSERT INTO records(kind,id,data) VALUES(?,?,?) ON CONFLICT(kind,id) DO UPDATE SET data=excluded.data")
        .run(kind, data.id, this.spill(kind, data.id, JSON.stringify(data)));
    if (!silent) this.notify({ type: "record", kind, id: data.id, op: existed ? "update" : "insert", data });
    return this.personal ? this.personal.read(kind, { ...data }) : data;
  }
  /** Atomic read-modify-write. `changes` may be an object or a function of the current record. */
  patch(kind, id, changes) {
    return this.tx(() => {
      const old = this.get(kind, id);
      if (!old) throw Error("No existe el registro.");
      const next = typeof changes === "function" ? changes(old) : changes;
      return this.put(kind, { ...old, ...next, id: old.id, updatedAt: now() });
    });
  }
  remove(kind, id) {
    const result = this.sql("DELETE FROM records WHERE kind=? AND id=?").run(kind, id);
    if (this.db.kind === "do") this.sql("DELETE FROM colmena_spill WHERE kind=? AND id=?").run(kind, id);
    if (result.changes) this.notify({ type: "record", kind, id, op: "remove", data: null });
    return result.changes > 0;
  }
  event(mission, type, details = {}) {
    const value = { id: id(), mission, type, ...details, at: now() };
    const result = this.cipher
      ? this.sql("INSERT INTO events(mission,data,at) VALUES(?,?,?)").run(mission, this.cipher.encrypt(JSON.stringify(value), eventAad(mission)), value.at)
      : this.sql("INSERT INTO events(mission,data) VALUES(?,?)").run(mission, JSON.stringify(value));
    value.seq = Number(result.lastInsertRowid);
    this.notify(value);
    return value;
  }
  events(mission) {
    return this.sql("SELECT seq,data FROM events WHERE mission=? ORDER BY seq")
      .all(mission)
      .map((r) => ({ ...JSON.parse(this.cipher ? this.cipher.decrypt(r.data, eventAad(mission)) : r.data), seq: r.seq }));
  }
  /** Deletes mission events older than the retention window. Returns the number removed. */
  purgeEvents(days = EVENT_RETENTION_DAYS, time = Date.now()) {
    const cutoff = new Date(time - days * 86400000).toISOString();
    return Number(this.sql(this.cipher ? "DELETE FROM events WHERE at < ?" : "DELETE FROM events WHERE json_extract(data,'$.at') < ?").run(cutoff).changes);
  }
  /**
   * What a tool returned stays whole while it can matter (a step resumes from its receipts, the
   * person opens a recent card); after `days` a big one keeps a short preview (T3 Code caps
   * stored tool bodies at 32 KB and drops image bytes). Finished steps lose their old tool
   * outputs the same way (their conversation is a record of its own, histories.mjs; an old
   * step may still carry it); messages, deliverables and the receipts' own fields stay.
   */
  pruneReceipts(days = SLIM_AFTER_DAYS, time = Date.now(), { max = SLIM_MAX } = {}) {
    const cutoff = new Date(time - days * 86400000).toISOString();
    const slim = (value) => {
      const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
      return text.length <= max ? value : { recortado: true, nota: "Guardado en resumen al cabo de unos días.", vista: text.slice(0, PREVIEW_CHARS) };
    };
    const slimItems = (items) => {
      const next = items.map((x) => x?.type === "function_call_output" && String(x.output ?? "").length > max ? { ...x, output: JSON.stringify(slim(String(x.output))) } : x);
      return next.some((x, i) => x !== items[i]) ? next : null;
    };
    const finished = (step) => ["completed", "failed", "cancelled"].includes(step?.status);
    let changed = 0;
    this.tx(() => {
      for (const row of this.sql("SELECT kind, id, data FROM records WHERE kind IN ('receipts','approvals','steps','histories') AND length(data) > ?").all(max)) {
        const r = this.decode(row.kind, row.id, row.data);
        const at = r.at || r.updatedAt || r.completedAt || r.createdAt || "";
        if (!at || at >= cutoff) continue;
        let next = null;
        if (row.kind === "receipts" && JSON.stringify(r.result ?? null).length > max) next = { ...r, result: slim(r.result) };
        if (row.kind === "approvals" && r.status !== "pending" && JSON.stringify(r.result ?? null).length > max) next = { ...r, result: slim(r.result) };
        if (row.kind === "steps" && finished(r) && Array.isArray(r.history)) {
          const history = slimItems(r.history);
          if (history) next = { ...r, history };
        }
        if (row.kind === "histories" && Array.isArray(r.items) && finished(this.get("steps", row.id))) {
          const items = slimItems(r.items);
          if (items) next = { ...r, items };
        }
        if (!next) continue;
        const text = JSON.stringify(next);
        this.sql("UPDATE records SET data=? WHERE kind=? AND id=?").run(this.cipher ? this.cipher.encrypt(text, recordAad(row.kind, row.id)) : text, row.kind, row.id);
        changed++;
      }
    });
    return changed;
  }
  /**
   * Periodic upkeep (scheduler, every PURGE_MS): old events and receipts go, freed pages are
   * handed back a few at a time and the WAL is folded into the database without blocking.
   */
  maintain(time = Date.now()) {
    const removed = { events: this.purgeEvents(undefined, time), receipts: this.pruneReceipts(undefined, time) };
    // Never VACUUM: it may renumber the rowids of `records`, and the store keeps insertion
    // order with ORDER BY rowid. A database made before auto_vacuum just reuses its free pages.
    try { this.db.maintain(); } catch {}
    return removed;
  }
  close() {
    this.statements.clear();
    this.db.close();
  }
}

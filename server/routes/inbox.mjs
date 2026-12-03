// «Bandeja» (server/inbox.mjs): one list of what needs you, mentions of you and threads you are in.
import { FILTERS, INBOX_MAX_PAGE } from "../inbox.mjs";

const key = (z) => z.string().trim().min(3).max(200);

export function registerInboxRoutes(app, { inbox, check, z }) {
  const run = (fn) => async (req, res) => { res.json(await fn(req, res)); };
  // A page: ?filter=todo|necesita|menciones|hilos&cursor=…&limit=…; ?pospuestos=1 lists what you put off.
  app.get("/api/inbox", run((req) => {
    const q = check(z.object({
      filter: z.enum(FILTERS).optional(), cursor: z.string().max(400).optional(), limit: z.coerce.number().int().min(1).max(INBOX_MAX_PAGE).optional(),
      pospuestos: z.enum(["0", "1"]).optional(),
    }), { ...req.query });
    return inbox.list({ filter: q.filter || "todo", cursor: q.cursor || null, limit: q.limit, snoozed: q.pospuestos === "1" });
  }));
  app.get("/api/inbox/counts", run(() => inbox.counts()));
  // Read: some items, everything of a filter, or what a room (or one of its threads) had.
  app.post("/api/inbox/read", run((req) => {
    const data = check(z.object({
      keys: z.array(key(z)).max(200).optional(), all: z.boolean().optional(), filter: z.enum(FILTERS).optional(),
      room: z.string().trim().min(1).max(200).optional(), thread: z.string().trim().min(1).max(200).optional(),
    }).strict().refine((d) => d.keys?.length || d.all === true || d.room, { message: "Indica qué marcar como leído." }), req.body);
    return inbox.read(data);
  }));
  // «Hecho» (e), and undone with its «Deshacer».
  app.post("/api/inbox/done", run((req) => {
    const data = check(z.object({ key: key(z), done: z.boolean().default(true) }).strict(), req.body);
    return inbox.done(data.key, data.done);
  }));
  // «Recordar después»: until a time (null brings it back now).
  app.post("/api/inbox/snooze", run((req) => {
    const data = check(z.object({ key: key(z), until: z.string().max(40).refine((v) => !Number.isNaN(Date.parse(v)), "Esa hora no es válida.").nullable() }).strict(), req.body);
    return inbox.snooze(data.key, data.until);
  }));
}

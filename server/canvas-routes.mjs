// HTTP routes of a room's live panel («Vista previa · Lienzo · En vivo», docs/SCREENS.md › Sala).
// Register before the /api 404 handler: registerCanvasRoutes(app, { store, projects }).
//
//   GET  /api/missions/:id/canvas/projects                               → {projects: [{project, kind, server}]}
//   POST /api/missions/:id/canvas/page    {artifactId, slide?} | {path}   → {url, title}
//        a web page a bot made (an HTML deliverable or work file) or one slide of a deck, on the
//        canvas host (server/canvas-host.mjs). Colmena reads the HTML here; the browser never
//        sends it, so a preview shows only what is really in the room.
//   POST /api/missions/:id/canvas/server  {project}                      → {url, port}
//        the proxy in front of a running dev server of this room.
//   POST /api/missions/:id/devservers/:project/start                     → {server}
//        «Arrancar»: only a static project (served by Colmena itself: nothing of the bot runs
//        on this computer). A project with scripts asks a bot, who asks you once per project.
import path from "node:path";
import { readFile, readdir, lstat } from "node:fs/promises";
import { z } from "zod";
import { safePath } from "./files.mjs";
import { canSeeMission } from "./visibility.mjs";
import { PROJECTS_DIR, projectName } from "./projects/files.mjs";
import { serveKind } from "./projects/servers.mjs";

const fail = (status, message) => Object.assign(Error(message), { status });
const pageInput = z.union([
  z.object({ artifactId: z.string().trim().min(1).max(200), slide: z.number().int().min(1).max(200).optional() }).strict(),
  z.object({ path: z.string().trim().min(1).max(240) }).strict(),
]);
const serverInput = z.object({ project: z.string().trim().min(1).max(60) }).strict();

export function registerCanvasRoutes(app, { store, projects }) {
  const host = projects.canvas;
  const missionOf = (req) => {
    const m = store.get("missions", String(req.params.id || ""));
    if (!m || !canSeeMission(store, m)) throw fail(404, "No encuentro esa sala.");
    return m;
  };
  const parse = (schema, body) => {
    const r = schema.safeParse(body ?? {});
    if (!r.success) throw fail(400, "Petición no válida.");
    return r.data;
  };
  const run = (fn) => async (req, res, next) => { try { res.json(await fn(req)); } catch (error) { next(error); } };

  // The room's projects with how each one is served and its server, running or not.
  app.get("/api/missions/:id/canvas/projects", run(async (req) => {
    const mission = missionOf(req);
    const base = path.join(projects.missionRoot(mission.id), PROJECTS_DIR);
    const names = (await readdir(base, { withFileTypes: true }).catch(() => [])).filter((d) => d.isDirectory()).map((d) => d.name).slice(0, 20);
    const list = [];
    for (const name of names) {
      const kind = await serveKind(path.join(base, name)).then((k) => k.kind, () => null);
      list.push({ project: name, kind, server: projects.servers.view(projects.servers.get(mission.id, name), { lines: 0 }) });
    }
    return { projects: list };
  }));

  app.post("/api/missions/:id/canvas/page", run(async (req) => {
    const mission = missionOf(req);
    const input = parse(pageInput, req.body);
    const root = projects.missionRoot(mission.id);
    if (input.artifactId) {
      const a = store.get("artifacts", input.artifactId);
      if (!a || a.missionId !== mission.id) throw fail(404, "Ese entregable no es de esta sala.");
      if (a.deck) {
        const n = input.slide || 1;
        if (n > (Number(a.slides) || a.deck.slides?.length || 0)) throw fail(404, "Esa diapositiva no existe.");
        const { buildDeck } = await import("./slides/index.mjs");
        const built = await buildDeck(a.deck, { root }).catch((e) => { throw fail(422, e.message); });
        return { url: await host.pageUrl(built.html({ only: n }), { title: a.title }), title: a.title };
      }
      if (/\.html?$/i.test(a.workFile || "")) return { url: await host.pageUrl(await readHtml(root, a.workFile), { title: a.title }), title: a.title };
      if (String(a.format || "").toLowerCase() === "html") return { url: await host.pageUrl(String(a.content || ""), { title: a.title }), title: a.title };
      throw fail(400, "Ese entregable no es una página web ni una presentación.");
    }
    if (!/\.html?$/i.test(input.path)) throw fail(400, "Solo se previsualizan páginas .html.");
    return { url: await host.pageUrl(await readHtml(root, input.path), { title: input.path.split("/").pop() }), title: input.path.split("/").pop() };
  }));

  app.post("/api/missions/:id/canvas/server", run(async (req) => {
    const mission = missionOf(req);
    const { project } = parse(serverInput, req.body);
    const server = projects.servers.get(mission.id, project);
    if (!server || server.status !== "running") throw fail(409, "El servidor de ese proyecto no está en marcha.");
    return { url: await host.proxyUrl(server.port), port: server.port };
  }));

  app.post("/api/missions/:id/devservers/:project/start", run(async (req) => {
    const mission = missionOf(req);
    let name;
    try { name = projectName(req.params.project); } catch (e) { throw fail(400, e.message); }
    const dir = await safePath(projects.missionRoot(mission.id), PROJECTS_DIR + "/" + name).catch(() => { throw fail(404, "No existe ese proyecto."); });
    const info = await lstat(dir).catch(() => null);
    if (!info?.isDirectory()) throw fail(404, "No existe ese proyecto.");
    const kind = await serveKind(dir).catch((e) => { throw fail(422, e.message); });
    if (kind.kind !== "static") throw fail(409, "Este proyecto ejecuta su propio código: pídeselo a un bot de la sala, que te pedirá permiso una vez.");
    return { server: await projects.servers.start({ missionId: mission.id, project: name, root: dir, plan: { kind: "static" } }) };
  }));
}

async function readHtml(root, rel) {
  let target;
  try { target = await safePath(root, rel); } catch { throw fail(404, "Esa página no está en la carpeta de la sala."); }
  const info = await lstat(target).catch(() => null);
  if (!info?.isFile()) throw fail(404, "Esa página ya no existe.");
  if (info.size > 4 * 1024 * 1024) throw fail(413, "La página es demasiado grande para la vista previa.");
  return readFile(target, "utf8");
}

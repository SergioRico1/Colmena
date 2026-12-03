// Adds to an ISOLATED QA folder (after scripts/seed-qa.mjs) a room whose bots are building
// things, for the live panel («Vista previa · Lienzo · En vivo», docs/SCREENS.md › Sala): a web
// page, a deck, a Word document, an Excel workbook and an image (each a real file, made by the
// same code the bots use), a static project the panel can start, two bots at work on the same
// file (a clash), hand-offs between bots, and a red line waiting for you.
// Refuses the real data folder. For screenshots only (.local/shots/room-redesign/).
// Usage: COLMENA_DATA_DIR=.local/qa-data node scripts/seed-room-live-qa.mjs
import path from "node:path";
import os from "node:os";
import { mkdirSync, writeFileSync } from "node:fs";
import { Store } from "../server/store.mjs";
import { makePresentation } from "../server/slides/make.mjs";
import { makeDocument } from "../server/docs/make.mjs";
import { makeSpreadsheet } from "../server/sheets/make.mjs";

const dir = process.env.COLMENA_DATA_DIR;
const real = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"), "Colmena");
if (!dir || path.resolve(dir) === path.resolve(real)) throw Error("Usa COLMENA_DATA_DIR con una carpeta de QA aislada.");
const store = new Store(dir);
const at = (min) => new Date(Date.now() - min * 60000).toISOString();
const M = "m-live";
// The bots get their names when the server first starts (server/bot-looks.mjs): no text names them.
const root = path.join(store.directory, "workspaces", M);
mkdirSync(root, { recursive: true });

store.put("missions", { id: M, title: "Web y presentación del lanzamiento", room: "lanzamiento-web", prompt: "Montad la web del lanzamiento y el material para el cliente.", mode: "equipo", kind: "sala", kindBy: "created", botIds: ["atlas", "nora", "bruno", "iris", "vera"], status: "running", safety: "preguntar", conversation: false, createdAt: at(120), updatedAt: at(1), steps: [] });
store.put("rooms", { id: M, title: "lanzamiento-web", slug: "lanzamiento-web", teamId: null, missionId: M, shareId: null, general: false, createdBy: null, createdAt: at(120), archived: false, snoozedUntil: null, seenAt: at(1) });

// ---- the static project the panel can start (served by Colmena itself)
const site = path.join(root, "proyectos", "landing");
mkdirSync(site, { recursive: true });
const PAGE = `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Lanzamiento</title><link rel="stylesheet" href="styles.css"></head>
<body><header class="top"><strong class="brand">Faro</strong><nav><a href="#precio">Precio</a><a href="#faq">Preguntas</a><a class="cta" href="#alta">Empezar gratis</a></nav></header>
<main><section class="hero"><h1>Tus objetivos del trimestre, en una sola página</h1><p>Faro reúne las metas de tu equipo, avisa cuando una se queda atrás y te deja el informe del viernes hecho.</p><a class="cta big" href="#alta">Empezar gratis</a></section>
<section class="cards" id="precio"><article><h2>Metas claras</h2><p>Cada objetivo con su dueño, su fecha y su número.</p></article><article><h2>Avisos a tiempo</h2><p>Un aviso cuando algo se retrasa, no el día de la reunión.</p></article><article><h2>Informe del viernes</h2><p>Un resumen listo para enviar, con lo hecho y lo pendiente.</p></article></section></main>
<footer id="faq">Datos de ejemplo para pruebas de Colmena.</footer></body></html>`;
writeFileSync(path.join(site, "index.html"), PAGE);
writeFileSync(path.join(site, "styles.css"), `*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,sans-serif;color:#1d2330;background:#f6f4ef}
.top{display:flex;align-items:center;justify-content:space-between;padding:18px 32px}.brand{font-size:22px}nav{display:flex;gap:18px;align-items:center}nav a{color:#1d2330;text-decoration:none}
.cta{background:#1f4fd1;color:#fff!important;padding:10px 16px;border-radius:999px;font-weight:600}.cta.big{display:inline-block;margin-top:18px;padding:14px 22px}
.hero{padding:64px 32px 40px;max-width:760px}.hero h1{font-size:44px;line-height:1.05;margin:0 0 16px}.hero p{font-size:19px;color:#4a5263}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:16px;padding:0 32px 48px}.cards article{background:#fff;border-radius:16px;padding:20px;box-shadow:0 1px 2px rgba(0,0,0,.06)}
.cards h2{margin:0 0 6px;font-size:18px}footer{padding:24px 32px;color:#6b7280;font-size:13px}`);

// ---- deliverables, made by the bots' own code
const deck = await makePresentation({ root, input: {
  title: "Lanzamiento de Faro",
  slides: [
    { layout: "cover", title: "Lanzamiento de Faro", subtitle: "Presentación para el cliente" },
    { layout: "stats", title: "La beta en cifras", stats: [{ value: "1.240", label: "usuarios activos" }, { value: "38 %", label: "retención a 30 días" }, { value: "4,6", label: "valoración media" }] },
    { layout: "chart", title: "Altas por semana", chart: { type: "column", labels: ["S1", "S2", "S3", "S4"], series: [{ name: "Altas", values: [180, 260, 340, 460] }] }, subtitle: "La lista de espera tiró de la segunda semana." },
    { layout: "closing", title: "Gracias" },
  ],
} });
const doc = await makeDocument({ root, input: {
  title: "Guion de la presentación", subtitle: "Diez minutos, tres partes", author: "Vera", date: "03/12/2026",
  blocks: [
    { type: "heading", text: "1. El problema" }, { type: "paragraph", text: "Los equipos pierden de vista sus objetivos entre reunión y reunión." },
    { type: "heading", text: "2. La demo" }, { type: "bullets", items: ["Crear una meta", "Ver el aviso de retraso", "El informe del viernes"] },
    { type: "heading", text: "3. Las cifras" }, { type: "table", header: ["Dato", "Valor"], rows: [["Usuarios activos", "1.240"], ["Retención a 30 días", "38 %"]], caption: "Datos de la beta" },
  ],
} });
const sheet = await makeSpreadsheet({ root, input: {
  title: "Cifras de la beta",
  sheets: [{ name: "Semanas", columns: [{ header: "Semana" }, { header: "Altas", type: "integer", total: "sum" }, { header: "Activos", type: "integer" }], rows: [["S1", 180, 160], ["S2", 260, 410], ["S3", 340, 760], ["S4", 460, 1240]] }],
} });
let png = null;
try {
  const { createCanvas } = await import("@napi-rs/canvas");
  const c = createCanvas(1200, 630), g = c.getContext("2d");
  const grad = g.createLinearGradient(0, 0, 1200, 630); grad.addColorStop(0, "#1f4fd1"); grad.addColorStop(1, "#6f8dff");
  g.fillStyle = grad; g.fillRect(0, 0, 1200, 630);
  g.fillStyle = "#ffffff"; g.font = "bold 72px sans-serif"; g.fillText("Faro", 80, 300); g.font = "36px sans-serif"; g.fillText("Tus objetivos, en una sola página", 80, 370);
  mkdirSync(path.join(root, "imagenes"), { recursive: true });
  const bytes = c.toBuffer("image/png");
  writeFileSync(path.join(root, "imagenes", "portada.png"), bytes);
  png = { path: "imagenes/portada.png", bytes: bytes.length };
} catch {}
const HERO = `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>body{margin:0;font:16px/1.5 system-ui,sans-serif;background:#0f1b3d;color:#fff}header{display:flex;justify-content:space-between;padding:20px 28px}a{color:#fff}.hero{padding:56px 28px}h1{font-size:48px;line-height:1.05;margin:0 0 14px;max-width:640px}p{max-width:520px;color:#c9d4ff}button{margin-top:18px;padding:14px 22px;border:0;border-radius:999px;background:#ffd25a;color:#1b1400;font-weight:700;font-size:16px}</style></head>
<body><header><strong>Faro</strong><nav><a href="#">Entrar</a></nav></header><section class="hero"><h1>Tus objetivos, siempre a la vista</h1><p>La portada propuesta para el lanzamiento: un titular, una frase y un botón.</p><button type="button">Empezar gratis</button></section></body></html>`;
writeFileSync(path.join(root, "portada-web.html"), HERO);

const art = (id, botId, min, fields) => {
  store.put("artifacts", { id, missionId: M, botId, stepId: `${M}:${botId}`, status: "final", version: 1, room: "lanzamiento-web", createdAt: at(min), ...fields });
  store.put("messages", { id: "deliverable:" + id, missionId: M, role: "assistant", botId, kind: "deliverable", text: fields.title, artifactId: id, stepId: `${M}:${botId}`, at: at(min) });
};
art("live-doc", "vera", 40, { title: doc.doc.title, kind: "document", format: "docx", file: doc.docx.path, mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", bytes: doc.docx.bytes, pages: doc.pages, document: doc.doc, html: doc.html, thumbs: doc.shots, pdf: doc.pdf, content: doc.markdown });
art("live-sheet", "nora", 34, { title: sheet.book.title, kind: "sheet", format: "xlsx", file: sheet.xlsx.path, mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", bytes: sheet.xlsx.bytes, workbook: sheet.book, rows: 4, charts: sheet.charts || [], content: "Cifras de la beta por semana." });
if (png) art("live-image", "iris", 28, { title: "Portada para redes", kind: "design", format: "png", file: png.path, mime: "image/png", bytes: png.bytes, width: 1200, height: 630, content: "Imagen PNG de 1200×630." });
art("live-deck", "iris", 18, { title: deck.deck.title, kind: "slides", format: "pptx", file: deck.pptx.path, mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", bytes: deck.pptx.bytes, slides: deck.deck.slides.length, deck: deck.deck, html: deck.html, thumbs: deck.shots, pdf: deck.pdf, content: deck.outline });
art("live-page", "iris", 9, { title: "Portada de la web", kind: "design", format: "html", workFile: "portada-web.html", content: HERO });

// ---- the conversation
const msg = (id, min, fields) => store.put("messages", { id, missionId: M, kind: "message", at: at(min), ...fields });
msg("live-u1", 110, { role: "user", text: "Montad la web del lanzamiento: una portada, la presentación para el cliente, el guion y las cifras de la beta." });
const step = (bot, status, min, extra = {}) => store.put("steps", { id: `${M}:${bot}`, key: bot, missionId: M, botId: bot, kind: "work", status, deps: [], text: "", history: [], pending: [], rounds: 1, startedAt: at(min), ...extra });
step("atlas", "completed", 108, { completedAt: at(106) });
step("nora", "completed", 100, { completedAt: at(34) });
step("vera", "completed", 90, { completedAt: at(40) });
step("iris", "running", 30, { title: "Portada y estilos de la web", activity: [{ verb: "programando", detail: "proyectos/landing/index.html", at: at(12) }, { verb: "programando", detail: "proyectos/landing/styles.css", at: at(2) }] });
step("bruno", "running", 25, { title: "La web en marcha", activity: [{ verb: "programando", detail: "proyectos/landing/styles.css", at: at(3) }, { verb: "programando", detail: "src/lib/goals.ts", at: at(1) }] });
msg("live-a1", 107, { role: "assistant", botId: "atlas", text: "Lo reparto: Investigación saca las cifras, Redacción escribe el guion, Diseño hace la portada y la presentación, y Código monta la web.", stepId: `${M}:atlas` });
msg("live-a2", 35, { role: "assistant", botId: "nora", text: "Las cifras de la beta están en la hoja: 1.240 activos y 38 % de retención a 30 días.", stepId: `${M}:nora` });
msg("live-a3", 41, { role: "assistant", botId: "vera", text: "El guion está listo: diez minutos, tres partes. Lo he dejado en Word.", stepId: `${M}:vera` });
msg("live-a4", 10, { role: "assistant", botId: "iris", text: "La portada de la web y la presentación están listas. Te dejo los estilos de la portada en styles.css para montar la web.", stepId: `${M}:iris` });
msg("live-u2", 6, { role: "user", text: "Me gusta. Arrancad la web para verla entera." });

// ---- bots handing work to each other
const talk = (id, min, from, to, text) => store.put("thread", { id, missionId: M, from, to, text, at: at(min) });
talk("live-t1", 33, "nora", "vera", `Ya tienes las cifras en la hoja «Cifras de la beta»: úsalas en la tercera parte.`);
talk("live-t2", 11, "iris", "bruno", `Te paso la portada: el botón «Empezar gratis» va en azul y el titular en dos líneas.`);
talk("live-t3", 4, "bruno", "iris", `Estoy tocando styles.css para el menú; dime si cambias algo ahí.`);

// ---- a red line waiting for you (the writer wants to send the guion)
store.put("approvals", { id: "live-ap", missionId: M, botId: "vera", stepId: `${M}:vera`, tool: "qa_send", kind: "permission", status: "pending", title: "Enviar el guion al cliente", summary: "Enviar «Guion de la presentación» a marta@cliente.example por correo.", context: "#lanzamiento-web", createdAt: at(5) });

console.log("Sala en vivo lista: /sala/" + M);

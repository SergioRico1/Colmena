// Adds to an ISOLATED QA folder (after scripts/seed-qa.mjs) a busy room with three bots, the
// same room with «Los bots contestan en un hilo» (a plan, a question that waits for you, a
// deliverable and a bot still at work, each in its thread), and mentions and threads for the
// Bandeja. For screenshots only (.local/shots/threads-inbox/). Refuses the real data folder.
// Usage: COLMENA_DATA_DIR=.local/qa-data node scripts/seed-threads-qa.mjs [--many=2000]
import path from "node:path";
import os from "node:os";
import { Store } from "../server/store.mjs";

const dir = process.env.COLMENA_DATA_DIR;
const real = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), ".local", "share"), "Colmena");
if (!dir || path.resolve(dir) === path.resolve(real)) throw Error("Usa COLMENA_DATA_DIR con una carpeta de QA aislada.");
const many = Number((process.argv.find((a) => a.startsWith("--many=")) || "--many=0").split("=")[1]) || 0;
const store = new Store(dir);
const at = (min) => new Date(Date.now() - min * 60000).toISOString();

// The same conversation twice: as rooms answered until now, and with the answers in threads.
const TALK = [
  { min: 95, text: "Mañana presentamos el lanzamiento al cliente. Necesito el guion, las cifras de la beta y una portada nueva.", answers: [["atlas", "Lo reparto: Vera escribe el guion, Tomás saca las cifras de la beta e Iris prepara la portada. Os aviso cuando esté todo."], ["vera", "Empiezo por el guion: diez minutos, tres partes (problema, demo, cifras). Te paso un borrador en media hora."], ["tomas", "Las cifras de la beta: 1.240 usuarios activos, 38 % de retención a 30 días y 4,6 de valoración media."]] },
  { min: 70, text: "@Iris ¿la portada puede ir en el azul de la marca?", answers: [["iris", "Sí. La hago en el azul de la marca con el titular en blanco; te dejo dos versiones para elegir."]] },
  { min: 52, text: "@Tomás ¿cuántos de los 1.240 vienen de la lista de espera?", answers: [["tomas", "812 vinieron de la lista de espera (65 %). El resto llegó por invitaciones de otros usuarios."], ["atlas", "Lo añado al guion como dato de tracción: Vera, inclúyelo en la tercera parte."]] },
  { min: 31, text: "¿Alguien ha revisado el contrato del cliente? Quiero saber si podemos enseñar su logo.", answers: [["vera", "Lo he leído: la cláusula 7 permite usar su logo en presentaciones internas, no en público. Mañana es interna: se puede."]] },
  { min: 12, text: "@Vera déjame el guion final y la portada en la sala cuando estén.", answers: [] },
];
const room = (id, title, slug, threads) => {
  store.put("missions", { id, title, room: slug, prompt: TALK[0].text, mode: "equipo", kind: "sala", kindBy: "created", botIds: ["atlas", "vera", "tomas", "iris"], status: threads ? "waiting" : "completed", safety: "preguntar", conversation: false, createdAt: at(100), updatedAt: at(5), steps: [], ...(threads ? { botThreads: true } : {}) });
  store.put("rooms", { id, title: slug, slug, teamId: null, missionId: id, shareId: null, general: false, createdBy: null, createdAt: at(100), archived: false, snoozedUntil: null, seenAt: at(1), ...(threads ? { botThreads: true } : {}) });
};
room("m-busy-old", "Lanzamiento al cliente", "lanzamiento", false);
room("m-busy", "Lanzamiento con hilos", "lanzamiento-hilos", true);
let n = 0;
for (const [missionId, threads] of [["m-busy-old", false], ["m-busy", true]]) {
  TALK.forEach((turn, i) => {
    const root = missionId + "-u" + i;
    store.put("messages", { id: root, missionId, role: "user", kind: "message", text: turn.text, at: at(turn.min) });
    turn.answers.forEach(([botId, text], j) => {
      const stepId = missionId + ":s" + i + "-" + j;
      store.put("steps", { id: stepId, key: "s" + i + "-" + j, missionId, botId, kind: "followup", status: "completed", deps: [], text, history: [], pending: [], rounds: 1, startedAt: at(turn.min - 1), completedAt: at(turn.min - 2 - j), ...(threads ? { replyTo: root } : {}) });
      store.put("messages", { id: missionId + "-a" + i + "-" + j, missionId, role: "assistant", botId, kind: "message", text, stepId, at: at(turn.min - 2 - j), ...(threads ? { replyTo: root } : {}) });
      n++;
    });
  });
}
// The room with threads: the first topic has its plan and a deliverable; the last one is still
// at work, and asks you something (the honey of its line).
const root0 = "m-busy-u0", root4 = "m-busy-u4";
store.put("messages", { id: "plan:ap-busy", missionId: "m-busy", role: "assistant", botId: "atlas", kind: "plan", text: "Vera escribe el guion, Tomás saca las cifras e Iris hace la portada.", plan: { approved: true, auto: true, assignments: [{ botId: "vera", title: "Guion de diez minutos", task: "Problema, demo y cifras.", deliverable: "Guion", after: [] }, { botId: "tomas", title: "Cifras de la beta", task: "Usuarios, retención y valoración.", deliverable: "Tabla", after: [] }, { botId: "iris", title: "Portada nueva", task: "En el azul de la marca.", deliverable: "Portada", after: [] }] }, approvalId: "ap-busy", stepId: "m-busy:s0-0", replyTo: root0, at: at(94.5) });
store.put("approvals", { id: "ap-busy", missionId: "m-busy", botId: "atlas", tool: "propose_plan", kind: "plan", status: "approved", decidedBy: "regla", title: "Plan para el lanzamiento", summary: "Reparto", plan: { assignments: [] }, messageId: "plan:ap-busy", stepId: "m-busy:s0-0", createdAt: at(94.5), decidedAt: at(94.5) });
store.put("artifacts", { id: "art-guion", missionId: "m-busy", botId: "vera", title: "Guion del lanzamiento", kind: "document", format: "md", status: "final", version: 1, room: "lanzamiento-hilos", content: "# Guion\n\n1. El problema\n2. La demo\n3. Las cifras", createdAt: at(90) });
store.put("messages", { id: "deliverable:art-guion", missionId: "m-busy", role: "assistant", botId: "vera", kind: "deliverable", text: "Guion del lanzamiento", artifactId: "art-guion", stepId: "m-busy:s0-1", replyTo: root0, at: at(89) });
store.put("steps", { id: "m-busy:s4-0", key: "s4-0", missionId: "m-busy", botId: "vera", kind: "followup", status: "waiting", deps: [], text: "", history: [], pending: [], rounds: 1, startedAt: at(11), replyTo: root4 });
store.put("approvals", { id: "ap-busy-q", missionId: "m-busy", botId: "vera", stepId: "m-busy:s4-0", tool: "ask_user", kind: "question", status: "pending", title: "¿Pongo el logo del cliente en la portada?", summary: "¿Pongo el logo del cliente en la portada? La cláusula 7 lo permite en presentaciones internas.", context: "Vera · #lanzamiento-hilos", options: [{ id: "o1", label: "Sí, ponlo", primary: true }, { id: "o2", label: "Mejor sin logo" }], createdAt: at(10) });
store.put("messages", { id: "question:ap-busy-q", missionId: "m-busy", role: "assistant", botId: "vera", kind: "question", text: "¿Pongo el logo del cliente en la portada? La cláusula 7 lo permite en presentaciones internas.", options: [{ id: "o1", label: "Sí, ponlo", primary: true }, { id: "o2", label: "Mejor sin logo" }], approvalId: "ap-busy-q", stepId: "m-busy:s4-0", replyTo: root4, at: at(10) });
store.put("messages", { id: "m-busy-p4", missionId: "m-busy", role: "assistant", botId: "vera", kind: "progress", text: "Tengo el guion final; me falta decidir la portada.", stepId: "m-busy:s4-0", replyTo: root4, at: at(10.5) });

// The Bandeja: mentions and threads that arrived from other people.
const inbox = (id, kind, extra) => store.put("inbox", { id, kind, state: "open", unread: true, snoozedUntil: null, doneAt: null, count: 1, ...extra, shareId: `inbox:open:${kind}:${extra.unread === false ? "r" : "u"}`, missionId: "inbox:" + extra.roomId });
inbox("mention:qa-1", "mention", { roomId: "m-busy", messageId: "m-busy-u3", at: at(6), from: { name: "Lucía Paz" }, text: "@Sergio ¿puedes confirmar con el cliente lo del logo antes de las 18?", where: "#lanzamiento-hilos", href: "/sala/m-busy?m=m-busy-u3" });
inbox("thread:qa-2", "thread", { roomId: "m-busy", rootId: root0, shown: root0, messageId: "m-busy-a0-2", at: at(20), from: { name: "Tomás", botId: "tomas" }, text: "Las cifras de la beta: 1.240 usuarios activos, 38 % de retención a 30 días y 4,6 de valoración media.", quote: TALK[0].text.slice(0, 110), where: "#lanzamiento-hilos", href: "/sala/m-busy?hilo=" + root0, count: 3 });
inbox("mention:qa-3", "mention", { roomId: "m-q3", messageId: "q3-1", at: at(48), from: { name: "Marta Ruiz" }, text: "@Sergio el comité adelanta la reunión al miércoles.", where: "#informe-q3", href: "/sala/m-q3?m=q3-1", unread: false });
inbox("thread:qa-4", "thread", { roomId: "m-busy-old", rootId: "m-busy-old-u1", shown: "m-busy-old-u1", messageId: "m-busy-old-a1-0", at: at(65), from: { name: "Iris", botId: "iris" }, text: "Sí. La hago en el azul de la marca con el titular en blanco.", quote: "¿la portada puede ir en el azul de la marca?", where: "#lanzamiento", href: "/sala/m-busy-old?hilo=m-busy-old-u1", unread: false });
// Failed work that needs you.
store.put("missions", { id: "m-fail-qa", title: "Conciliar los cobros de noviembre", room: "cobros", prompt: "Concilia los cobros", mode: "equipo", kind: "tarea", kindBy: "created", botIds: ["tomas"], status: "blocked", error: "No se pudo abrir «cobros_nov.xlsx»: el archivo está protegido con contraseña.", conversation: false, createdAt: at(80), updatedAt: at(25), steps: [] });
for (let i = 0; i < many; i++) {
  const kind = i % 4 ? "mention" : "thread";
  inbox(`${kind}:many-${i}`, kind, { roomId: "m-busy-old", messageId: "x" + i, at: at(200 + i), from: { name: i % 2 ? "Lucía Paz" : "Marta Ruiz" }, text: "Mensaje de prueba número " + i, where: "#lanzamiento", href: "/sala/m-busy-old", unread: i % 3 === 0 });
}
store.close();
console.log(`ok: ${n} respuestas en dos salas, la Bandeja con ${4 + many} menciones e hilos`);

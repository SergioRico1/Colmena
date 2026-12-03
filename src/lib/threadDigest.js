// The one line a thread leaves in the room (server/bot-threads.mjs): who answered, how many
// replies, a short preview of the final answer, what it delivered, and honey only when
// something in it waits for you. Pure: no React, no network.

const SAID = new Set(["message", "deliverable", "question", "plan"]);
const WORKING = new Set(["running", "pending", "queued", "planning"]);
const clip = (s, n) => {
  const t = String(s || "").replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1").replace(/[*_`#>|~]+/g, "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1).trimEnd() + "…" : t;
};

/**
 * `replies`: the rows that hang from the message (sala rows with `replyTo`); `steps`: the turns
 * that write there; `approvals`, `artifacts`: the room's; `peerCount`: replies of other people
 * that only travelled (a room with people). Returns
 * {count, botIds, preview, previewBot, deliverables, needs, working, lastAt}.
 */
export function threadInfo({ replies = [], steps = [], approvals = [], artifacts = [], peerCount = 0, peerLast = null } = {}) {
  const said = replies.filter((m) => SAID.has(m.kind || "message") && m.role !== "system");
  // An answer of yours that also travelled is one reply, not two.
  const travelled = said.filter((m) => m.peerId).length;
  const count = said.length + Math.max(0, peerCount - travelled);
  const botIds = [];
  const add = (id) => { if (id && !botIds.includes(id)) botIds.push(id); };
  for (const m of said) if (m.role === "assistant") add(m.botId || "atlas");
  const working = steps.filter((s) => WORKING.has(s.status) && !s.stalled).map((s) => s.botId || "atlas");
  for (const id of working) add(id);
  const answer = [...said].reverse().find((m) => m.role === "assistant" && (m.kind || "message") === "message" && m.text);
  const deliverables = said.filter((m) => m.kind === "deliverable" && m.artifactId)
    .map((m) => ({ id: m.artifactId, title: artifacts.find((a) => a.id === m.artifactId)?.title || m.text || "Entregable" }))
    .filter((d, i, list) => list.findIndex((x) => x.id === d.id) === i);
  const stepIds = new Set(steps.map((s) => s.id));
  const asked = new Set(said.map((m) => m.approvalId).filter(Boolean));
  const needs = approvals.some((a) => a.status === "pending" && (asked.has(a.id) || (a.stepId && stepIds.has(a.stepId))));
  const lastAt = [said.at(-1)?.at, peerLast].filter(Boolean).sort().at(-1) || null;
  return {
    count, botIds, preview: answer ? clip(answer.text, 160) : "", previewBot: answer ? answer.botId || "atlas" : null,
    deliverables, needs, working: [...new Set(working)], lastAt,
  };
}

/** What a screen reader hears for that line. */
export function threadLabel(info, nameOf = (id) => id) {
  const parts = [info.count === 1 ? "1 respuesta" : info.count ? `${info.count} respuestas` : "Sin respuestas aún"];
  if (info.preview) parts.push(`la última de ${nameOf(info.previewBot)}: ${info.preview.replace(/[.…]+$/, "")}`);
  if (info.deliverables.length) parts.push((info.deliverables.length === 1 ? "entregó " : "entregó " + info.deliverables.length + ": ") + info.deliverables.map((d) => d.title).join(", "));
  if (info.needs) parts.push("te necesita");
  else if (info.working.length) parts.push(info.working.map(nameOf).join(" y ") + (info.working.length === 1 ? " está trabajando" : " están trabajando"));
  return "Abrir el hilo: " + parts.join(". ");
}

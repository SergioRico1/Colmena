// «Los bots contestan en un hilo» on the room screen (server/bot-threads.mjs). Pure.

/**
 * Whether to suggest it once in this room: it is off, the suggestion was never answered, you
 * may change it, and the room is busy — among its last 40 rows at least 6 answers of bots, from
 * two bots or more, around at least 3 messages of people.
 */
export function suggestThreads(rows = [], { on = false, hint = null, mine = false } = {}) {
  if (on || hint || !mine) return false;
  const recent = rows.filter((m) => !m.replyTo).slice(-40);
  const answers = recent.filter((m) => m.role === "assistant" && (m.kind || "message") === "message" && !m.optimistic);
  const people = recent.filter((m) => m.role === "user" || (m.engine === "peer" && !m.bot));
  const bots = new Set(answers.map((m) => m.botId || "atlas"));
  return answers.length >= 6 && bots.size >= 2 && people.length >= 3;
}

/** The menu entry of the room's «…»: on or off, and who decides when it is not you. */
export function threadsMenuItem({ on = false, mine = true, owner = null, onToggle }) {
  return {
    label: "Los bots contestan en un hilo",
    checked: !!on,
    hint: mine ? (on ? "Cada respuesta va en el hilo de su mensaje" : "Las respuestas van en la sala, una tras otra") : null,
    ...(mine ? { onSelect: () => onToggle(!on) } : { disabled: "Lo decide " + (owner || "quien creó la sala") }),
  };
}

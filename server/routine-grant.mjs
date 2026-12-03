// The run-time side of routine templates (server/routine-templates.mjs): what a routine made from
// a template may do on its own. Kept apart so the apps path (connections.mjs) and the MCP path
// (mcp/tools.mjs) import it without the catalogue.
// A draft in your own account: never something that sends, replies, forwards or deletes.
const DRAFT = /(^|[_-])drafts?([_-]|$)/i;
const LEAVES = /(^|[_-])(send|reply|forward|delete|trash|remove|publish|share|invite)([_-]|$)/i;
export const isDraftTool = (name) => DRAFT.test(String(name || "")) && !LEAVES.test(String(name || ""));

/**
 * Whether a template routine's read grant covers an action in `mission`: {resolution} or null.
 * `app`: the catalogue id (Composio toolkit or MCP catalogue entry); `kind`: "read" | "draft".
 * Never in incognito, in a turn for another person, after a step read injection phrases (drafts),
 * and never for a red line (the caller passes only reads and drafts that are not red lines).
 */
export function routineGrant(store, mission, { app, kind, flagged = false } = {}) {
  if (!mission?.automationId || mission.incognito || mission.peerErrand) return null;
  if (!["read", "draft"].includes(kind)) return null;
  const rule = store.get("automations", mission.automationId);
  const g = rule?.readGrant;
  if (!g || !Array.isArray(g.apps) || !g.apps.includes(String(app || "").toLowerCase())) return null;
  if (kind === "draft" && (!g.drafts || flagged)) return null;
  return { resolution: (kind === "draft" ? "Borrador" : "Lectura") + " aprobado por adelantado en la rutina «" + String(rule.name || "sin nombre").slice(0, 120) + "»" };
}


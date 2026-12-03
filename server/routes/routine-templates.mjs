import { z } from "zod";
import { HttpError, check, short } from "./shared.mjs";
import { automationView } from "../state.mjs";
import { catalogEntry } from "../mcp/catalog.mjs";
import {
  NO_TEMPLATE, OUTPUTS, TEMPLATES, TEMPLATE_APPS, appState, fits, markOffer, mayOffer, offerOf, offerView, offersFor, reminder, routineFrom,
} from "../routine-templates.mjs";

/**
 * Routine templates (docs/CONNECTIONS.md › «Rutinas para tus apps»):
 *   GET  /api/routine-templates                     «Ideas para tus apps»: every template per app, connected or not
 *   GET  /api/routine-templates/offer?app=&tz=      the after-connect offer of one app (null after «No, gracias»)
 *   GET  /api/routine-templates/:id/draft?app=&tz=  what «Ajustar» fills the routine editor with
 *   POST /api/routine-templates/:id/activate        {app, tz?, output?, roomId?} → the routine, switched on
 *   POST /api/routine-offers/:app                   {state: seen | declined | dismissed}
 *   GET  /api/routine-offers/reminder               the one Bandeja reminder, or null
 */
export function registerRoutineTemplateRoutes(app, { store, connections, createAutomation }) {
  // Composio accounts, read live (an unreachable service is «no account», never an error here).
  const accounts = async () => {
    if (!connections) return [];
    try { return (await connections.call("accounts", { cursor: "" }))?.items || []; } catch { return []; }
  };
  const bots = () => store.list("bots");
  const tzOf = (q) => (typeof q === "string" && q.length <= 64 ? q : null);
  const appOf = (value) => {
    const id = String(value || "").trim().toLowerCase();
    if (!/^[a-z0-9-]{1,40}$/.test(id)) throw new HttpError(400, "Esa app no existe.");
    return id;
  };

  app.get("/api/routine-templates", async (_req, res) => {
    const list = await accounts();
    const apps = TEMPLATE_APPS.map((id) => {
      const state = appState(store, list, id);
      const entry = catalogEntry(id);
      const items = TEMPLATES.filter((t) => t.apps[id]).map((t, i) => {
        const fit = fits(t, id, state.tools);
        return { ...offerView(t, id, { bots: bots(), drafts: fit.drafts, alt: i > 0 }), ready: state.connected && fit.ok };
      });
      const used = new Map(store.list("automations").filter((r) => r.template?.app === id).map((r) => [r.template.id, r.id]));
      return { app: id, name: entry?.name || id, icon: entry?.logo || null, logoSite: entry?.logoSite ? "/api/mcp/logo/" + id : null, connected: state.connected, items: items.map((x) => ({ ...x, active: used.has(x.id), ruleId: used.get(x.id) || null })) };
    });
    // Connected apps first; then the rest, in catalogue order.
    apps.sort((a, b) => Number(b.connected) - Number(a.connected));
    res.json({ apps, none: NO_TEMPLATE });
  });

  app.get("/api/routine-templates/offer", async (req, res) => {
    const id = appOf(req.query.app);
    if (!mayOffer(store, id)) return res.json({ offer: null, state: offerOf(store, id)?.state || null });
    const [first, second] = offersFor(store, await accounts(), id, { fresh: true });
    if (!first) return res.json({ offer: null, state: null });
    res.json({
      offer: offerView(first.template, id, { bots: bots(), drafts: first.drafts }),
      alternative: second ? offerView(second.template, id, { bots: bots(), drafts: second.drafts, alt: true }) : null,
      state: offerOf(store, id)?.state || null,
    });
  });

  app.get("/api/routine-templates/:id/draft", async (req, res) => {
    const id = appOf(req.query.app);
    const rule = routineFrom(store, await accounts(), req.params.id, id, { personTz: tzOf(req.query.tz) });
    res.json({ ...rule, readGrant: undefined, template: { id: rule.template.id, app: id, tz: rule.template.tz } });
  });

  const activateBody = z.object({ app: short, tz: z.string().max(64).nullable().optional(), output: z.enum(OUTPUTS).optional(), roomId: short.nullable().optional(), botId: short.optional() }).strict();
  app.post("/api/routine-templates/:id/activate", async (req, res) => {
    const body = check(activateBody, req.body);
    const id = appOf(body.app);
    const made = routineFrom(store, await accounts(), req.params.id, id, { personTz: body.tz || null, output: body.output, roomId: body.roomId, botId: body.botId });
    if (made.output === "sala" && !made.delivery.missionId) throw new HttpError(422, "Elige la sala donde dejar el resultado.");
    const { template, readGrant, ...data } = made;
    const rule = createAutomation({ ...data, enabled: true }, { template, readGrant });
    markOffer(store, id, "activated", { templateId: req.params.id });
    res.status(201).json(automationView(rule));
  });

  const offerBody = z.object({ state: z.enum(["seen", "declined", "dismissed"]), templateId: short.optional() }).strict();
  app.post("/api/routine-offers/:app", (req, res) => {
    const body = check(offerBody, req.body);
    res.json(markOffer(store, appOf(req.params.app), body.state, { templateId: body.templateId || null }));
  });

  app.get("/api/routine-offers/reminder", async (_req, res) => {
    const hit = reminder(store, await accounts());
    res.json({ reminder: hit ? offerView(hit.template, hit.app, { bots: bots(), drafts: hit.drafts }) : null });
  });

  /** For POST /api/automations with `template` («Ajustar»): the grant, from the template itself. */
  return async function templateExtras({ id, app: appId, tz = null }) {
    try {
      const made = routineFrom(store, await accounts(), id, appOf(appId), { personTz: tz });
      return { template: made.template, readGrant: made.readGrant, after: () => markOffer(store, appOf(appId), "activated", { templateId: id }) };
    } catch {
      return null;
    }
  };
}

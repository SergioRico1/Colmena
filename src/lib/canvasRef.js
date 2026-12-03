// The room side of the canvas channel (server/canvas-picker.mjs runs in the page). A preview
// page is someone else's code: every message is checked to come from the panel's own frame
// (LivePanel.jsx compares event.source) and read here field by field, clamped, with anything
// unexpected dropped. What survives is plain data the person can see on the chip before sending.

export const CANVAS_EVENT = "colmena:canvas-ref";
const MAX_REGIONS = 60;

const str = (v, n) => (typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
const int = (v, lo, hi) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, Math.round(v))) : 0);
const box = (r) => ({ x: int(r?.x, -20000, 20000), y: int(r?.y, -20000, 20000), w: int(r?.w, 0, 20000), h: int(r?.h, 0, 20000) });

/** A message from the picker, validated: {type:"ready"|"cancel"} | {type:"regions", regions} | {type:"select", ref} | null. */
export function readCanvasMessage(data) {
  if (!data || typeof data !== "object" || data.colmena !== "canvas" || data.v !== 1) return null;
  if (data.type === "ready" || data.type === "cancel") return { type: data.type };
  if (data.type === "regions" && Array.isArray(data.regions)) {
    return {
      type: "regions",
      regions: data.regions.slice(0, MAX_REGIONS).map((r, i) => ({ id: Number.isInteger(r?.id) ? r.id : i, label: str(r?.label, 80) || "Bloque", tag: str(r?.tag, 20), rect: box(r?.rect) })),
    };
  }
  if (data.type === "select" && data.ref && typeof data.ref === "object") {
    const r = data.ref;
    const viewport = { w: Math.max(1, int(r.viewport?.w, 1, 20000)), h: Math.max(1, int(r.viewport?.h, 1, 20000)) };
    return { type: "select", ref: { selector: str(r.selector, 300), tag: str(r.tag, 20), label: str(r.label, 80), text: str(r.text, 200), rect: box(r.rect), viewport } };
  }
  return null;
}

/** The chip's words: «Botón · Empezar gratis». */
export const regionLabel = (ref) => str(ref?.label, 80) || str(ref?.text, 60) || (ref?.tag ? "<" + ref.tag + ">" : "Zona");

/** The body the server reads (server/mention-refs.mjs › region). */
export function regionBody(source, ref, { device = null, image = null } = {}) {
  return {
    kind: "region", source: str(source, 240) || "Vista previa", selector: str(ref.selector, 300), tag: str(ref.tag, 20), text: str(ref.text, 200), label: regionLabel(ref),
    box: box(ref.rect), viewport: { w: Math.max(1, int(ref.viewport?.w, 1, 20000)), h: Math.max(1, int(ref.viewport?.h, 1, 20000)) },
    ...(device ? { device } : {}), ...(image ? { image: str(image, 120) } : {}),
  };
}

/** The same reference as one line of text (a room with people, whose messages carry no refs). */
export function regionText(body) {
  return `[Zona de «${body.source}»: ${body.label}${body.selector ? " · " + body.selector : ""} · ${body.box.w}×${body.box.h} px]`;
}

/** Hands a picked region to the room's composer (RoomComposer listens). */
export function sendRegion(missionId, body, image = null) {
  window.dispatchEvent(new CustomEvent(CANVAS_EVENT, { detail: { missionId, body, image } }));
}

// The Bandeja on the screen (server/inbox.mjs, GET /api/inbox): one paged list kept fresh by
// what changes, what you do to an item (read, done, put off) shown at once and undone with its
// notice, and the keys that move through it. The pure parts are tested (tests/inbox-ui.test.mjs).
import { useCallback, useEffect, useRef, useState } from "react";
import { get, post } from "./api.js";

export const FILTERS = [
  { id: "todo", label: "Todo" },
  { id: "necesita", label: "Te necesita" },
  { id: "menciones", label: "Menciones" },
  { id: "hilos", label: "Hilos" },
];
const PAGE = 50;
// Records whose change can change the list.
const KINDS = new Set(["inbox", "inboxState", "approvals", "missions", "watchNotes", "peerErrands", "peerApprovalAsks", "roomRequests", "automations", "*"]);

/**
 * The page's keys: j/k move (↓/↑ too, inside the list: elsewhere they scroll and move between
 * tabs), Enter opens, e is «Hecho». Null when the key is not ours.
 */
export function inboxKey(e) {
  if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return null;
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName || ""))) return null;
  if (typeof document !== "undefined" && document.querySelector(".c-menu")) return null;
  const inList = !!t?.closest?.(".bj-list");
  if (e.key === "j" || (e.key === "ArrowDown" && inList)) return "next";
  if (e.key === "k" || (e.key === "ArrowUp" && inList)) return "prev";
  if (e.key === "Enter") return "open";
  if (e.key === "e" && !e.shiftKey) return "done";
  return null;
}

/** The item after a move, staying inside the list: `dir` +1 or -1 from the key `current`. */
export function moveIn(items, current, dir) {
  if (!items.length) return null;
  const i = items.findIndex((x) => x.key === current);
  if (i < 0) return items[0].key;
  return items[Math.max(0, Math.min(items.length - 1, i + dir))].key;
}

/** What a source is called on a row (the honey belongs to «te necesita» alone, never to the word). */
export const SOURCE = {
  redline: "Línea roja", approval: "Permiso", question: "Pregunta", plan: "Plan", choice: "Propuestas", request: "Petición de otra persona",
  delegated: "Te piden que decidas", failed: "Se ha parado", mention: "Mención", thread: "Hilo", result: "Rutina", other: "Te espera",
};

/** One filter of the Bandeja, paged: {items, counts, more, loading, error, loadMore, reload, patchItem, drop}. */
export function useInbox(filter, { snoozed = false } = {}) {
  const [data, setData] = useState({ items: [], counts: null, cursor: null, loading: true, error: null });
  const shown = useRef(PAGE);
  const alive = useRef(true);
  const path = `/inbox?filter=${filter}${snoozed ? "&pospuestos=1" : ""}`;
  const load = useCallback(async () => {
    try {
      const page = await get(`${path}&limit=${Math.min(200, Math.max(PAGE, shown.current))}`);
      if (!alive.current) return;
      setData({ items: page.items || [], counts: page.counts || null, cursor: page.cursor || null, loading: false, error: null });
    } catch (error) {
      if (alive.current) setData((d) => ({ ...d, loading: false, error: error.message }));
    }
  }, [path]);
  useEffect(() => {
    alive.current = true;
    shown.current = PAGE;
    setData({ items: [], counts: null, cursor: null, loading: true, error: null });
    void load();
    let timer = null;
    const onChanged = (e) => {
      const kinds = e.detail?.kinds || ["*"];
      if (!kinds.some((k) => KINDS.has(k))) return;
      clearTimeout(timer);
      timer = setTimeout(load, 250);
    };
    window.addEventListener("colmena:changed", onChanged);
    window.addEventListener("focus", load);
    return () => { alive.current = false; clearTimeout(timer); window.removeEventListener("colmena:changed", onChanged); window.removeEventListener("focus", load); };
  }, [load]);
  const loadMore = useCallback(async () => {
    const cursor = data.cursor;
    if (!cursor) return;
    const page = await get(`${path}&cursor=${encodeURIComponent(cursor)}&limit=${PAGE}`);
    if (!alive.current) return;
    shown.current += (page.items || []).length;
    setData((d) => ({ ...d, items: [...d.items, ...(page.items || []).filter((x) => !d.items.some((y) => y.key === x.key))], cursor: page.cursor || null, counts: page.counts || d.counts }));
  }, [data.cursor, path]);
  const patchItem = useCallback((key, changes) => setData((d) => ({ ...d, items: d.items.map((x) => (x.key === key ? { ...x, ...changes } : x)) })), []);
  const drop = useCallback((key) => setData((d) => ({ ...d, items: d.items.filter((x) => x.key !== key) })), []);
  return { ...data, more: !!data.cursor, loadMore, reload: load, patchItem, drop };
}

export const markRead = (keys) => post("/inbox/read", { keys });
export const markAllRead = (filter) => post("/inbox/read", { all: true, filter });
export const markDone = (key, done = true) => post("/inbox/done", { key, done });
export const snoozeItem = (key, until) => post("/inbox/snooze", { key, until: until ? until.toISOString() : null });

import { useCallback, useEffect, useRef, useState } from "react";
import BotFace from "../components/BotFace.jsx";
import Shell from "../components/v2/Shell.jsx";
import { MenuButton } from "../components/Menu.js";
import { PersonAvatar } from "../components/room/Author.jsx";
import { AlarmClock, At, CalendarClock, Check, Checks, CircleAlert, Clock, ExternalLink, Hash, Inbox, MessagesSquare, Repeat, Sun, X } from "../components/Icon.js";
import { ApprovalNeed, ChoiceNeed, DelegatedNeed, ErrandNeed, WatchNeed } from "../components/v3/dia/Needs.jsx";
import { FILTERS, SOURCE, inboxKey, markAllRead, markDone, markRead, moveIn, snoozeItem, useInbox } from "../lib/inbox.js";
import { snoozeChoices, snoozeWhen } from "../lib/snooze.js";
import { useStore } from "../lib/store.jsx";
import { navigate } from "../lib/router.jsx";
import { reversible, failure } from "../lib/undoToast.js";
import { time } from "../lib/format.js";
import { C, line } from "../lib/theme.js";
import { B, ONE, WAIT_COUNT } from "../lib/ui4.js";
import PageHeader from "../components/PageHeader.jsx";
import RoutineOffer from "../components/rutinas/RoutineOffer.jsx";
import { get } from "../lib/api.js";

// Bandeja (docs/SCREENS.md › Bandeja; server/inbox.mjs): everything that is for you in one list
// — what needs you (honey: approvals, red lines, questions, plans, other people's requests,
// a teammate's red line, failed work), mentions of you and threads you are in. Four filters,
// a list you move through with j/k, Enter to go to the exact message and «e» for «Hecho», and
// beside it the item itself: what needs you is answered right there, with its own card.
// Paged: thousands of mentions and threads load fifty at a time as you reach the end.

const EMPTY_TEXT = {
  todo: ["Todo al día", "Lo que te necesite, te mencione o responda en tus hilos aparecerá aquí."],
  necesita: ["Nada te espera", "Tus bots siguen con lo suyo. Si algo necesita tu OK, estará aquí."],
  menciones: ["Nadie te ha mencionado", "Cuando alguien escriba @ con tu nombre en una sala o en un mensaje directo, lo verás aquí."],
  hilos: ["Sin hilos nuevos", "Las respuestas en los hilos en los que estás, también las de tus bots, llegan aquí."],
};
const when = (iso) => {
  if (!iso) return "";
  const d = new Date(iso), today = new Date();
  if (d.toDateString() === today.toDateString()) return time(iso);
  const days = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 864e5);
  if (days === 1) return "ayer";
  if (days < 7) return d.toLocaleDateString("es-ES", { weekday: "short" }).replace(".", "");
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
};

export default function Bandeja({ query = {} }) {
  const store = useStore();
  const { bots = [], approvals = [], missions = [], watchNotes = [], run } = store;
  // A link of v1 (/bandeja?aprobacion=…) opens that request in Revisar.
  useEffect(() => { if (query.aprobacion) navigate(`/revisar/${encodeURIComponent(query.aprobacion)}`, { replace: true }); }, [query.aprobacion]);
  const filter = FILTERS.some((f) => f.id === query.f) ? query.f : "todo";
  const [snoozed, setSnoozed] = useState(false);
  const inbox = useInbox(filter, { snoozed });
  const [current, setCurrent] = useState(query.item || null);
  const [error, setError] = useState(null);
  // A routine offered after connecting an app and left unanswered: shown here once, never again.
  const [offer, setOffer] = useState(null);
  useEffect(() => { get("/routine-offers/reminder").then((d) => setOffer(d?.reminder || null)).catch(() => {}); }, []);
  // Below a laptop the item opens as a sheet over the list (styles/palette.css › .bj-detail).
  const [sheet, setSheet] = useState(false);
  const listRef = useRef(null);
  const end = useRef(null);
  const items = inbox.items;
  const selected = items.find((x) => x.key === current) || null;
  const botOf = (id) => bots.find((b) => b.id === id) || null;
  const needs = store.waiting?.length ?? inbox.counts?.needs ?? 0;
  const unread = store.inbox?.unread ?? inbox.counts?.unread ?? 0;
  const counts = { todo: null, necesita: needs, menciones: store.inbox?.mentions ?? inbox.counts?.mentions ?? 0, hilos: store.inbox?.threads ?? inbox.counts?.threads ?? 0 };

  // The first item is picked when the list arrives or the one picked leaves it.
  useEffect(() => { if (!inbox.loading && items.length && !items.some((x) => x.key === current)) setCurrent(items[0].key); }, [inbox.loading, items, current]);
  // Seeing a mention or a thread reads it.
  useEffect(() => {
    if (!selected || selected.needs || !selected.unread) return undefined;
    const t = setTimeout(() => { inbox.patchItem(selected.key, { unread: false }); markRead([selected.key]).catch(() => {}); }, 600);
    return () => clearTimeout(t);
  }, [selected?.key, selected?.unread]); // eslint-disable-line react-hooks/exhaustive-deps
  // The next page when the end of the list comes into view.
  useEffect(() => {
    const el = end.current;
    if (!el || !inbox.more || typeof IntersectionObserver !== "function") return undefined;
    const io = new IntersectionObserver((entries) => { if (entries.some((e) => e.isIntersecting)) inbox.loadMore().catch(() => {}); }, { root: listRef.current, rootMargin: "400px" });
    io.observe(el);
    return () => io.disconnect();
  }, [inbox.more, inbox.loadMore]); // eslint-disable-line react-hooks/exhaustive-deps

  const setFilter = (id) => { setSnoozed(false); setCurrent(null); navigate("/bandeja" + (id === "todo" ? "" : "?f=" + id), { replace: true }); };
  const open = useCallback((item) => {
    if (!item?.href) return;
    if (!item.needs && item.unread) markRead([item.key]).catch(() => {});
    navigate(item.href);
  }, []);
  const done = useCallback(async (item) => {
    if (!item) return;
    setError(null);
    if (!item.canDone) { setError(item.source === "delegated" || item.source === "request" ? "Esto se quita de la Bandeja cuando lo decides." : "Esto se quita de la Bandeja cuando lo decides o lo pospones."); return; }
    const next = moveIn(items, item.key, 1);
    inbox.drop(item.key);
    setCurrent(next === item.key ? null : next);
    try {
      await run(() => markDone(item.key));
      reversible({ id: "inbox:" + item.key, text: "Hecho", undo: async () => { await run(() => markDone(item.key, false)); inbox.reload(); } });
    } catch (e) { setError(e.message); inbox.reload(); }
  }, [items, inbox, run]);
  const snooze = async (item, at) => {
    setError(null);
    const next = moveIn(items, item.key, 1);
    inbox.drop(item.key);
    setCurrent(next === item.key ? null : next);
    try {
      await run(() => snoozeItem(item.key, at));
      reversible({ id: "inbox-snooze:" + item.key, text: "Pospuesto: vuelve " + snoozeWhen(at.toISOString()), undo: async () => { await run(() => snoozeItem(item.key, null)); inbox.reload(); } });
    } catch (e) { setError(e.message); inbox.reload(); }
  };
  const readAll = async () => {
    try { await run(() => markAllRead(filter === "necesita" ? "todo" : filter)); inbox.reload(); } catch (e) { failure(e.message); }
  };

  // j/k, Enter and e: on this page, never while you type or a menu is open.
  useEffect(() => {
    const onKey = (e) => {
      const action = inboxKey(e);
      if (!action) return;
      if (action === "open" && e.target?.closest?.("button, a, [role=menuitem]") && !e.target.closest(".bj-list")) return;
      e.preventDefault();
      if (action === "next" || action === "prev") {
        const key = moveIn(items, current, action === "next" ? 1 : -1);
        setCurrent(key);
        requestAnimationFrame(() => listRef.current?.querySelector(`[data-key="${CSS.escape(key || "")}"]`)?.scrollIntoView({ block: "nearest" }));
      } else if (action === "open") open(selected);
      else if (action === "done") done(selected);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [items, current, selected, open, done, sheet]);
  useEffect(() => {
    if (!sheet) return undefined;
    const onKey = (e) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector(".c-menu")) { setSheet(false); listRef.current?.focus({ preventScroll: true }); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sheet]);

  const firstRest = items.findIndex((x) => !x.needs);
  const sections = filter === "todo" && items.some((x) => x.needs) && firstRest > 0;
  const [title, text] = EMPTY_TEXT[snoozed ? "todo" : filter];

  return (
    <Shell active="bandeja" split>
      {/* Two panels (styles/app-shell.css): the list with the place's pill and its filters, then the item. */}
      <main aria-labelledby="bandeja-t" className="c-split">
        <div className="c-panel bj-pane" style={{ flex: "0 1 460px", minWidth: "340px", height: "100%", display: "flex", flexDirection: "column" }}>
        <PageHeader id="bandeja-t" title="Bandeja" sticky={false}
          sub={<>{needs ? <b>{needs === 1 ? "1 cosa te necesita" : `${needs} cosas te necesitan`}</b> : "Nada te necesita"}{" · "}{unread === 1 ? "1 sin leer" : unread ? `${unread} sin leer` : "todo leído"}</>}
          actions={<>
            <button type="button" className="v4-ib" aria-label="Marcar todo como leído" title="Marcar todo como leído" onClick={readAll} disabled={!unread || filter === "necesita"}><Checks size={18} aria-hidden="true" /></button>
            <button type="button" className="v4-ib" aria-label={inbox.counts?.snoozed ? `Pospuestos, ${inbox.counts.snoozed}` : "Pospuestos"} title="Pospuestos" aria-pressed={snoozed} onClick={() => { setSnoozed((v) => !v); setCurrent(null); }} style={snoozed ? { background: C.selected, color: C.text } : undefined}>
              <AlarmClock size={18} aria-hidden="true" />
            </button>
          </>} />
        <div className="r-pad" style={{ flex: "none", padding: "10px 16px 0", display: "flex", flexDirection: "column", gap: "10px" }}>
          <div role="tablist" aria-label="Qué ver" className="r-scroll-x" style={{ display: "flex", gap: "4px", paddingBottom: "10px", borderBottom: line() }}>
            {FILTERS.map((f) => {
              const n = counts[f.id];
              const on = f.id === filter && !snoozed;
              return (
                <button key={f.id} type="button" role="tab" aria-selected={on} className="bj-tab" onClick={() => setFilter(f.id)}
                  style={{ flex: "none", height: "32px", display: "inline-flex", alignItems: "center", gap: "8px", padding: "0 12px", border: 0, borderRadius: "var(--r-sm)", background: "transparent", color: on ? C.text : C.text2, fontSize: "var(--t-ui)", fontWeight: on ? 600 : 500, cursor: "pointer" }}>
                  {f.label}
                  {/* Only what needs you is filled (honey); what is unread is a quiet number. */}
                  {n ? <span aria-label={f.id === "necesita" ? `${n} te necesitan` : `${n} sin leer`} style={f.id === "necesita" ? WAIT_COUNT : { fontSize: "var(--t-meta)", fontWeight: 500, color: C.text3, fontVariantNumeric: "tabular-nums" }}>{n > 999 ? "999+" : n}</span> : null}
                </button>
              );
            })}
          </div>
          {error ? <p role="alert" style={{ margin: "-4px 0 0", fontSize: "var(--t-meta)", color: C.error }}>{error}</p> : null}
          {offer && filter === "todo" && !snoozed ? <RoutineOffer offer={offer} app={offer.app} place="bandeja" headingLevel={2} onGone={() => setOffer(null)} /> : null}
        </div>
          <div ref={listRef} className="bj-list" role="listbox" tabIndex={0} aria-label={snoozed ? "Pospuestos" : FILTERS.find((f) => f.id === filter).label} aria-activedescendant={selected ? "bj-" + selected.key : undefined}
            style={{ flex: "1 1 auto", minHeight: 0, overflowY: "auto", overscrollBehavior: "contain", padding: "8px 8px 24px 8px" }}>
            {inbox.loading && !items.length ? <ListSkeleton /> : null}
            {!inbox.loading && !items.length ? (
              <div style={{ padding: "48px 16px", display: "flex", flexDirection: "column", alignItems: "center", gap: "10px", textAlign: "center" }}>
                <span aria-hidden="true" style={{ width: "44px", height: "44px", display: "grid", placeItems: "center", borderRadius: "var(--r-md)", background: C.chip, color: C.text3 }}><Inbox size={22} /></span>
                <strong style={{ fontSize: "var(--t-body)", fontWeight: 600 }}>{snoozed ? "Nada pospuesto" : title}</strong>
                <span style={{ maxWidth: "36ch", fontSize: "var(--t-meta)", lineHeight: 1.5, color: C.text3 }}>{snoozed ? "Lo que pospongas con «Recordar después» espera aquí y vuelve solo a su hora." : text}</span>
              </div>
            ) : null}
            {items.map((item, i) => (
              <div key={item.key}>
                {sections && i === 0 ? <SectionHead label="Te necesita" honey count={firstRest} /> : null}
                {sections && i === firstRest ? <SectionHead label="Menciones e hilos" /> : null}
                <Row item={item} selected={item.key === current} bot={botOf(item.from?.botId || item.botId)} onPick={() => { setCurrent(item.key); setSheet(true); listRef.current?.focus({ preventScroll: true }); }} onOpen={() => open(item)} />
              </div>
            ))}
            <span ref={end} aria-hidden="true" style={{ display: "block", height: "1px" }} />
            {inbox.more ? <button type="button" className="u4-sec" onClick={() => inbox.loadMore().catch((e) => setError(e.message))} style={{ ...B.secondary, margin: "8px auto 0", display: "flex" }}>{"Cargar más"}</button> : null}
          </div>
        </div>
          <section aria-label="Detalle" className="c-panel bj-detail" data-open={sheet && selected ? "1" : undefined} style={{ flex: "1 1 0", minWidth: 0, height: "100%", overflowY: "auto", overscrollBehavior: "contain", padding: "24px 32px 40px" }}>
            <button type="button" className="v4-ib bj-close" aria-label="Cerrar" title="Cerrar (Esc)" onClick={() => { setSheet(false); listRef.current?.focus({ preventScroll: true }); }} style={{ float: "right", marginTop: "-8px" }}><X size={18} aria-hidden="true" /></button>
            {selected ? <Detail key={selected.key} item={selected} store={{ approvals, missions, watchNotes, approvalAsks: store.approvalAsks || [], waiting: store.waiting || [] }} bots={bots} botOf={botOf} onOpen={() => open(selected)} onDone={() => done(selected)} onSnooze={(at) => snooze(selected, at)} /> : null}
            <p className="r-hide-touch" style={{ margin: "28px 0 0", fontSize: "var(--t-caption)", color: C.text3 }}>
              <Kbd>j</Kbd> <Kbd>k</Kbd>{" para moverte · "}<Kbd>Intro</Kbd>{" para ir al mensaje · "}<Kbd>e</Kbd>{" para marcarlo hecho"}
            </p>
          </section>
      </main>
    </Shell>
  );
}

const SR = { position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)", whiteSpace: "nowrap" };
const Kbd = ({ children }) => <kbd style={{ display: "inline-grid", placeItems: "center", minWidth: "20px", height: "20px", padding: "0 5px", boxSizing: "border-box", borderRadius: "var(--r-xs)", background: C.sunken, border: line(), font: "500 var(--t-micro)/1 'Geist Mono', ui-monospace, monospace", color: C.text3 }}>{children}</kbd>;

function SectionHead({ label, honey = false, count = null }) {
  return (
    <div role="presentation" style={{ display: "flex", alignItems: "center", gap: "8px", padding: "14px 8px 6px", fontSize: "var(--t-caption)", fontWeight: 600, color: C.text3, letterSpacing: "0.01em" }}>
      {label}{honey && count ? <span style={WAIT_COUNT}>{count}</span> : null}
    </div>
  );
}

function ListSkeleton() {
  return (
    <div aria-hidden="true" style={{ display: "flex", flexDirection: "column", gap: "6px", paddingTop: "8px" }}>
      {[0, 1, 2, 3, 4].map((i) => <div key={i} style={{ height: "62px", borderRadius: "var(--r-sm)", background: C.chip, opacity: 1 - i * 0.15 }} />)}
    </div>
  );
}

/** Who it is from: a bot's face, a person's initials, or the mark of what it is. */
function Face({ item, bot, size = 32 }) {
  if (bot) return <BotFace bot={bot} size={size} state={item.needs ? "wait" : "rest"} decorative />;
  // A room's own decision (a plan, a choice): the room's mark, as on Inicio.
  if (item.room) return <span aria-hidden="true" style={{ width: size + "px", height: size + "px", flex: "none", display: "grid", placeItems: "center", borderRadius: "var(--r-sm)", background: C.honeySoft, color: C.honeyText }}><Hash size={16} weight="bold" /></span>;
  if (item.from?.name && !item.from.botId && item.source !== "failed") return <PersonAvatar person={{ name: item.from.name, address: item.from.address }} size={size} />;
  const Icon = item.source === "failed" ? CircleAlert : item.type === "mention" ? At : item.type === "thread" ? MessagesSquare : item.type === "result" ? Repeat : Inbox;
  return <span aria-hidden="true" style={{ width: size + "px", height: size + "px", flex: "none", display: "grid", placeItems: "center", borderRadius: "var(--r-sm)", background: item.needs ? C.honeySoft : C.chip, color: item.needs ? C.honeyText : C.text3 }}><Icon size={16} /></span>;
}

function Row({ item, selected, bot, onPick, onOpen }) {
  const source = item.routine || SOURCE[item.source] || "";
  const sub = [item.where, item.text || item.quote].filter(Boolean).join(" · ");
  return (
    <div id={"bj-" + item.key} data-key={item.key} role="option" aria-selected={selected} className="bj-row" onClick={onPick} onDoubleClick={onOpen}
      style={{ display: "flex", alignItems: "flex-start", gap: "12px", padding: "10px 10px", borderRadius: "var(--r-sm)", cursor: "pointer", contentVisibility: "auto", containIntrinsicSize: "auto 64px" }}>
      <span style={{ position: "relative", flex: "none", display: "grid" }}>
        <Face item={item} bot={bot} />
      </span>
      <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
        <span style={{ display: "flex", alignItems: "baseline", gap: "8px" }}>
          <span style={{ ...ONE, flex: 1, minWidth: 0, fontSize: "var(--t-ui)", fontWeight: item.needs || item.unread ? 600 : 500, color: C.text }}>{item.title}</span>
          <span style={{ flex: "none", fontSize: "var(--t-caption)", color: C.text3, fontVariantNumeric: "tabular-nums" }}>{item.snoozedUntil ? "vuelve " + snoozeWhen(item.snoozedUntil) : when(item.at)}</span>
        </span>
        <span style={{ display: "flex", alignItems: "center", gap: "6px", minWidth: 0 }}>
          <span style={{ flex: "none", fontSize: "var(--t-caption)", fontWeight: item.needs ? 600 : 400, color: item.needs ? C.honeyText : C.text3 }}>{source}</span>
          <span style={{ ...ONE, minWidth: 0, fontSize: "var(--t-meta)", color: C.text2 }}>{sub}</span>
          {/* Honey: it waits for you. Neutral: unread. */}
          {item.needs ? <span aria-label="Te necesita" style={{ flex: "none", marginLeft: "auto", width: "8px", height: "8px", borderRadius: "var(--r-circle)", background: C.honey, boxShadow: "0 0 0 1px " + C.honeyRing }} />
            : item.unread ? <span aria-label="Sin leer" style={{ flex: "none", marginLeft: "auto", width: "8px", height: "8px", borderRadius: "var(--r-circle)", background: C.unreadBg }} /> : null}
        </span>
      </span>
    </div>
  );
}

/** The item itself: what needs you, with its own card (answered here); a mention or a thread, to read and open. */
function Detail({ item, store, bots, botOf, onOpen, onDone, onSnooze }) {
  const bot = botOf(item.from?.botId || item.botId);
  const mission = item.missionId ? store.missions.find((m) => m.id === item.missionId) : null;
  const card = (() => {
    const ref = item.ref || {};
    if (ref.kind === "approval") { const a = store.approvals.find((x) => x.id === ref.id); return a ? <ApprovalNeed a={a} wide bot={bot} mission={mission} /> : null; }
    if (ref.kind === "mission" && mission) return <ChoiceNeed m={mission} wide bots={bots} />;
    if (ref.kind === "note") { const n = store.watchNotes.find((x) => x.id === ref.id); return n ? <WatchNeed n={n} wide bot={bot} /> : null; }
    if (ref.kind === "errand") { const w = store.waiting.find((x) => x.kind === "errand" && x.id === ref.id); return w ? <ErrandNeed item={w} wide bot={bot} /> : null; }
    if (ref.kind === "delegated") { const ask = store.approvalAsks.find((x) => x.id === ref.id) || store.waiting.find((x) => x.kind === "delegated" && x.id === ref.id)?.ask; return ask ? <DelegatedNeed ask={ask} wide /> : null; }
    return null;
  })();
  const choices = snoozeChoices();
  const actions = (
    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}>
      {item.href ? <button type="button" className={card ? "u4-sec" : "u4-pri"} onClick={onOpen} style={card ? B.secondary : B.primary}><ExternalLink size={16} aria-hidden="true" />{item.type === "thread" ? "Abrir el hilo" : item.type === "result" ? "Ver la conversación" : item.needs ? "Ir a donde está" : "Ir al mensaje"}</button> : null}
      {item.canDone ? <button type="button" className="u4-sec" onClick={onDone} style={B.secondary}><Check size={16} aria-hidden="true" />{"Hecho"}</button> : null}
      {item.canSnooze && !item.snoozedUntil ? (
        <MenuButton menuLabel="Recordar después" placement="bottom-start" showTitle={false} className="u4-sec" style={{ ...B.secondary, display: "inline-flex", alignItems: "center", gap: "6px" }}
          items={choices.map((c) => ({ label: c.label, icon: c.id === "hour" ? Clock : c.id === "tomorrow" ? Sun : CalendarClock, onSelect: () => onSnooze(c.at) }))}>
          <AlarmClock size={16} aria-hidden="true" />{"Recordar después"}
        </MenuButton>
      ) : null}
    </div>
  );
  return (
    <article aria-labelledby="bj-detail-t" style={{ maxWidth: "720px", display: "flex", flexDirection: "column", gap: "16px" }}>
      <header style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <Face item={item} bot={bot} size={40} />
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "2px" }}>
          <span style={{ ...ONE, fontSize: "var(--t-meta)", color: C.text3 }}>{[item.routine || SOURCE[item.source], item.from?.owner ? item.from.name + " · bot de " + item.from.owner : item.from?.name, item.where].filter(Boolean).join(" · ")}</span>
          {/* With its own card the title is the card's: here it is only named for a screen reader. */}
          <h2 id="bj-detail-t" style={card ? SR : { margin: 0, fontSize: "var(--t-title)", fontWeight: 600, lineHeight: 1.25, color: C.text, textWrap: "balance" }}>{item.title}</h2>
        </span>
        <span style={{ flex: "none", alignSelf: "flex-start", fontSize: "var(--t-caption)", color: C.text3, fontVariantNumeric: "tabular-nums" }}>{when(item.at)}</span>
      </header>
      {card || (
        <div style={{ display: "flex", flexDirection: "column", gap: "10px" }}>
          {item.quote ? <p style={{ margin: 0, padding: "2px 0 2px 12px", borderLeft: "1px solid " + C.lineStrong, fontSize: "var(--t-meta)", lineHeight: 1.5, color: C.text3 }}>{item.quote}</p> : null}
          {item.text ? <p style={{ margin: 0, maxWidth: "68ch", fontSize: "var(--t-body)", lineHeight: 1.55, color: C.text2, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{item.text}</p> : null}
          {item.type === "thread" && item.count > 1 ? <p style={{ margin: 0, fontSize: "var(--t-meta)", color: C.text3 }}>{item.count + " respuestas nuevas en este hilo."}</p> : null}
        </div>
      )}
      {actions}
    </article>
  );
}

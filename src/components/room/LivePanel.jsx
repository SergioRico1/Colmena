import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowsClockwise, BoundingBox, Broadcast, ChevronDown, ChevronLeft, ChevronRight, Desktop, DeviceMobile, DeviceTablet, Eye, ExternalLink, FileSpreadsheet, FileText, Globe, Image, Presentation, Server, X } from "../Icon.js";
import BotFace from "../BotFace.jsx";
import { MenuButton } from "../Menu.js";
import { get, post } from "../../lib/api.js";
import { useMissionActivity, useMissionLive } from "../../lib/liveStore.js";
import { DEVICES, LIVE_TABS, botClashes, canvasable, handoffs, liveSources, liveStatus } from "../../lib/liveRoom.js";
import { regionBody, regionLabel, sendRegion } from "../../lib/canvasRef.js";
import { findBot } from "./common.jsx";
import { ArtifactBody } from "./ArtifactPanel.jsx";
import BrowserLive from "../computer/BrowserLive.jsx";
import CanvasFrame from "./CanvasFrame.jsx";
import { ClashTalk, HandoffTalk } from "./BotTalk.jsx";

// The room's live panel (docs/SCREENS.md › Sala): beside the chat, what the bots are building.
//   «Vista previa»  the newest deliverable or the work in progress: a web page, a deck, a Word or
//                   Excel file, an image, or a project's dev server (móvil / tableta / ordenador);
//   «Lienzo»        the same web page or slide with selectable parts: pick one (pointer, or the
//                   «Zonas» list from the keyboard) and «Pedir un cambio aquí» puts it in the
//                   composer as a chip the bot receives as context (lib/canvasRef.js);
//   «En vivo»       the bot browser as it works, and how the bots hand work to each other.
// A floating pill at the bottom says what a bot is doing right now. Everything it polls or
// tracks lives here, so the room (and its chat) never re-renders because of it; frames exist
// only while their tab is shown (a hidden preview is not loaded at all).

const BROWSING = ["navegando", "rellenando un formulario", "usando el ordenador", "ejecutando una tarea"];
const KIND_ICON = { server: Server, page: Globe, deck: Presentation, doc: FileText, sheet: FileSpreadsheet, image: Image, pdf: FileText };
const KIND_WORD = { server: "Servidor de desarrollo", page: "Página web", deck: "Presentación", doc: "Documento", sheet: "Hoja de cálculo", image: "Imagen", pdf: "PDF" };
const DEVICE_ICON = { movil: DeviceMobile, tableta: DeviceTablet, ordenador: Desktop };
const OPENED_KEY = "colmena:live-opened"; // rooms whose panel already opened on its own (this session)
const CLOSED_KEY = "colmena:live-closed"; // rooms where you closed it: it never opens on its own again

const readSet = (store, key) => { try { return new Set(JSON.parse(store.getItem(key) || "[]")); } catch { return new Set(); } };
const addTo = (store, key, id) => { try { const s = readSet(store, key); s.add(id); store.setItem(key, JSON.stringify([...s].slice(-200))); } catch {} };
const dropFrom = (store, key, id) => { try { const s = readSet(store, key); s.delete(id); store.setItem(key, JSON.stringify([...s])); } catch {} };

/** The room's projects and their servers, every few seconds while the page is visible (faster with the panel open). */
function useRoomProjects(missionId, open) {
  const [projects, setProjects] = useState([]);
  const load = useCallback(async () => {
    if (!missionId || document.visibilityState === "hidden") return;
    try { setProjects((await get(`/missions/${encodeURIComponent(missionId)}/canvas/projects`)).projects || []); } catch {}
  }, [missionId]);
  useEffect(() => {
    setProjects([]);
    load();
    const t = setInterval(load, open ? 4000 : 9000);
    return () => clearInterval(t);
  }, [load, open]);
  return [projects, load];
}

/** The address of a page or dev server on the canvas host, asked for once per source. */
function useCanvasUrl(missionId, source, slide) {
  const [state, setState] = useState({ key: null, url: null, error: null });
  const key = source ? source.key + ":" + (source.kind === "deck" ? slide : "") + ":" + (source.kind === "server" ? source.running : "") : null;
  useEffect(() => {
    if (!source || !["page", "deck", "server"].includes(source.kind) || (source.kind === "server" && !source.running)) { setState({ key, url: null, error: null }); return undefined; }
    let alive = true;
    setState({ key, url: null, error: null });
    const ask = source.kind === "server"
      ? post(`/missions/${encodeURIComponent(missionId)}/canvas/server`, { project: source.project })
      : post(`/missions/${encodeURIComponent(missionId)}/canvas/page`, { artifactId: source.artifactId, ...(source.kind === "deck" ? { slide } : {}) });
    ask.then((r) => { if (alive) setState({ key, url: r.url, error: null }); }, (e) => { if (alive) setState({ key, url: null, error: e.message }); });
    return () => { alive = false; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state.key === key ? state : { key, url: null, error: null };
}

/** «Nora · Programando src/lib/goals.ts»: its own subscription, so only the pill re-renders. */
const StatusPill = memo(function StatusPill({ missionId, steps, bots }) {
  const activity = useMissionActivity(missionId);
  const live = useMissionLive(missionId);
  const now = liveStatus({ activity, live, steps, findBot: (id) => findBot(bots, id) });
  // Always in the page (hidden when idle): it appears and goes without moving anything.
  return (
    <div className="sl-pill" role="status" aria-live="polite" data-idle={now ? "false" : "true"}>
      {now ? (
        <>
          <span style={{ display: "grid", width: "24px", height: "24px", placeItems: "center", borderRadius: "var(--r-circle)", background: now.bot?.color ? `color-mix(in srgb, ${now.bot.color} 22%, transparent)` : "var(--c-hover)" }}>
            <BotFace bot={now.bot} size={20} state="work" decorative alive />
          </span>
          <b style={{ color: now.bot?.color ? `color-mix(in srgb, ${now.bot.color} 45%, var(--c-text))` : undefined }}>{now.bot?.name || "Un bot"}</b>
          <i className="sl-pill-dot" aria-hidden="true" />
          <span className="sl-pill-t">{now.text}</span>
        </>
      ) : <span>{"Nadie trabaja ahora"}</span>}
    </div>
  );
});

/** The region list: every part of the page, to pick one with the keyboard (or to scan them). */
function RegionList({ regions, onShow, onChoose, onClose }) {
  const [active, setActive] = useState(0);
  const list = useRef(null);
  useEffect(() => { list.current?.focus(); }, []);
  useEffect(() => { if (regions[active]) onShow(regions[active].id); }, [active, regions]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(regions.length - 1, a + 1)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(0, a - 1)); }
    else if (e.key === "Home") { e.preventDefault(); setActive(0); }
    else if (e.key === "End") { e.preventDefault(); setActive(regions.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (regions[active]) onChoose(regions[active].id); }
    else if (e.key === "Escape") { e.preventDefault(); onClose(); }
  };
  return (
    <div className="sl-regions">
      <strong id="sl-regions-t">{regions.length ? `Zonas de la página · ${regions.length}` : "Buscando zonas…"}</strong>
      <ul ref={list} role="listbox" tabIndex={0} aria-labelledby="sl-regions-t" aria-activedescendant={regions[active] ? "sl-region-" + active : undefined} onKeyDown={key}>
        {regions.map((r, i) => (
          <li key={r.id} id={"sl-region-" + i} role="option" aria-selected={i === active} onMouseEnter={() => setActive(i)} onClick={() => onChoose(r.id)}>
            <BoundingBox size={14} aria-hidden="true" style={{ flex: "none", color: "var(--c-text-3)" }} /><span>{r.label}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function Empty({ title, children }) {
  return <div className="sl-empty"><strong>{title}</strong>{children}</div>;
}

/**
 * Decides when the panel opens by itself: once per room and session, when a bot starts
 * producing something to look at while you are here (a new deliverable with a preview, a dev
 * server that starts, a bot that starts browsing), and never again in a room where you closed it.
 */
export function useLiveAutoOpen({ roomKey, sources, browsing, open, onOpen }) {
  const seen = useRef({ room: null, keys: new Set(), browsing: false });
  useEffect(() => {
    const keys = sources.filter((s) => s.kind !== "server" || s.running).map((s) => s.key + (s.running ? ":on" : ""));
    if (seen.current.room !== roomKey) { seen.current = { room: roomKey, keys: new Set(keys), browsing }; return; }
    const fresh = keys.some((k) => !seen.current.keys.has(k)) || (browsing && !seen.current.browsing);
    seen.current = { room: roomKey, keys: new Set([...seen.current.keys, ...keys]), browsing };
    if (!fresh || open || !roomKey) return;
    if (readSet(localStorage, CLOSED_KEY).has(roomKey) || readSet(sessionStorage, OPENED_KEY).has(roomKey)) return;
    addTo(sessionStorage, OPENED_KEY, roomKey);
    onOpen(browsing ? "vivo" : "vista");
  }, [roomKey, sources, browsing]); // eslint-disable-line react-hooks/exhaustive-deps
}
export const rememberLiveClosed = (roomKey, closed) => (closed ? addTo(localStorage, CLOSED_KEY, roomKey) : dropFrom(localStorage, CLOSED_KEY, roomKey));

/**
 * The panel, and its decisions while closed. `shown`: whether it is on screen now (the room
 * decides: a thread or another side panel take the place). `tab`/`onTab`: «vista»|«lienzo»|«vivo».
 */
function LivePanel({ missionId, roomKey, shown, tab, onTab, onOpen, onClose, artifacts, steps, thread, bots, title }) {
  const [projects, reloadProjects] = useRoomProjects(missionId, shown);
  const sources = useMemo(() => liveSources({ artifacts, projects }), [artifacts, projects]);
  const activity = useMissionActivity(missionId);
  const browsing = activity.find((a) => BROWSING.includes(a.verb)) || null;
  useLiveAutoOpen({ roomKey, sources, browsing: !!browsing, open: shown, onOpen });

  const [chosenKey, setChosenKey] = useState(null); // null: follow the newest
  useEffect(() => { setChosenKey(null); }, [roomKey]);
  const source = sources.find((s) => s.key === chosenKey) || sources[0] || null;
  const [device, setDevice] = useState("ordenador");
  const [slide, setSlide] = useState(1);
  useEffect(() => { setSlide(1); }, [source?.key]);
  const [reload, setReload] = useState(0);
  const [picked, setPicked] = useState(null); // {ref, screen}
  const [regions, setRegions] = useState(null); // null: list closed
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState(null);
  const control = useRef(null);
  useEffect(() => { setPicked(null); setRegions(null); setError(null); }, [source?.key, slide, tab, device]);
  const web = source && (source.kind === "page" || source.kind === "server");
  const lienzo = tab === "lienzo" && canvasable(source);
  const frameTab = (tab === "vista" || tab === "lienzo") && source && ["page", "deck", "server"].includes(source.kind);
  const canvas = useCanvasUrl(missionId, shown && frameTab ? source : null, slide);
  const clashes = useMemo(() => botClashes(steps), [steps]);
  const talk = useMemo(() => handoffs(thread), [thread]);

  if (!shown) return null;
  const close = () => { rememberLiveClosed(roomKey, true); onClose(); };
  const tabKey = (e) => {
    const i = LIVE_TABS.findIndex((t) => t.id === tab);
    const next = e.key === "ArrowRight" ? (i + 1) % LIVE_TABS.length : e.key === "ArrowLeft" ? (i + LIVE_TABS.length - 1) % LIVE_TABS.length : -1;
    if (next < 0) return;
    e.preventDefault();
    onTab(LIVE_TABS[next].id);
    requestAnimationFrame(() => document.getElementById("sl-tab-" + LIVE_TABS[next].id)?.focus());
  };
  const start = async () => {
    setStarting(true); setError(null);
    try { await post(`/missions/${encodeURIComponent(missionId)}/devservers/${encodeURIComponent(source.project)}/start`); await reloadProjects(); }
    catch (e) { setError(e.message); } finally { setStarting(false); }
  };
  // «Pedir un cambio aquí»: the region (and on the desktop app a capture of just that part) goes to the composer.
  const ask = async () => {
    if (!picked) return;
    const where = source.kind === "server" ? `proyecto ${source.project}` : source.kind === "deck" ? `${source.title} · diapositiva ${slide}` : source.title;
    let image = null;
    const cap = typeof window !== "undefined" ? window.colmenaWindow?.captureRect : null;
    if (cap && picked.screen.width > 4 && picked.screen.height > 4) {
      try {
        const pad = 6, s = picked.screen;
        const data = await cap({ x: s.x - pad, y: s.y - pad, width: s.width + pad * 2, height: s.height + pad * 2 });
        const b64 = String(data || "").split(",")[1];
        if (b64) image = { name: "zona-lienzo.png", content: b64, encoding: "base64", size: Math.round(b64.length * 0.75), preview: data };
      } catch {}
    }
    const body = regionBody(where, picked.ref, { device: web ? device : null, image: image?.name || null });
    sendRegion(missionId, body, image);
    control.current?.clear();
    setPicked(null);
    // As a sheet over the chat it steps aside, so you write where the chip just landed.
    if (window.matchMedia?.("(max-width: 1099.98px)").matches) onClose();
  };

  const Icon = source ? KIND_ICON[source.kind] || FileText : Eye;
  const sourceItems = () => sources.map((s) => {
    const I2 = KIND_ICON[s.kind] || FileText;
    return { id: s.key, label: s.title, icon: I2, hint: KIND_WORD[s.kind] + (s.kind === "server" ? (s.running ? " · en marcha" : " · parado") : ""), radio: true, checked: s.key === source?.key, onSelect: () => setChosenKey(s.key) };
  });

  let body = null;
  if (tab === "vivo") {
    const who = browsing ? findBot(bots, browsing.botId) : null;
    body = (
      <div className="sl-scroll" style={{ paddingBottom: "72px" }}>
        <BrowserLive missionId={missionId} bot={who} verb={browsing?.verb || null} missionActive={!!activity.length} />
        <section className="sl-talk" aria-label="Entre bots">
          <strong>{"Entre bots"}</strong>
          {clashes.map((c) => <ClashTalk key={"c:" + c.path} clash={c} bots={bots} />)}
          {talk.length ? talk.map((t) => <HandoffTalk key={t.id} item={t} bots={bots} />) : clashes.length ? null : <span style={{ fontSize: "var(--t-meta)", color: "var(--c-text-3)" }}>{"Cuando un bot le pase trabajo a otro, lo verás aquí con quién y qué."}</span>}
        </section>
      </div>
    );
  } else if (!source) {
    body = <Empty title="Aún no hay nada que ver">{"Cuando un bot de la sala haga una página, una presentación, un documento o arranque un proyecto, aparecerá aquí."}</Empty>;
  } else if (tab === "lienzo" && !canvasable(source)) {
    body = <Empty title="El lienzo es para páginas y presentaciones">{source.kind === "server" ? "Arranca el proyecto para señalar partes de su página." : `«${source.title}» se ve en «Vista previa». Para pedir un cambio, escríbelo en la sala.`}</Empty>;
  } else if (source.kind === "server" && !source.running) {
    body = (
      <Empty title={source.starting ? "Arrancando el proyecto…" : `«${source.project}» está parado`}>
        {source.startable ? (
          <>
            <span>{"Es una web estática: la sirve Colmena, sin ejecutar nada del proyecto."}</span>
            <button type="button" className="v4-btn primary" disabled={starting} onClick={start}>{starting ? "Arrancando…" : "Arrancar la vista previa"}</button>
          </>
        ) : <span>{"Pídeselo a un bot de la sala: «arráncalo para que lo vea»."}</span>}
        {error ? <span role="alert" style={{ color: "var(--c-error)" }}>{error}</span> : null}
      </Empty>
    );
  } else if (frameTab) {
    const dev = DEVICES.find((d) => d.id === device) || DEVICES[2];
    body = canvas.url ? (
      <CanvasFrame url={canvas.url} kind={source.kind === "server" ? "server" : "page"} title={(lienzo ? "Lienzo · " : "Vista previa · ") + source.title}
        width={source.kind === "deck" ? 1280 : dev.width} height={source.kind === "deck" ? 720 : null} device={source.kind === "deck" ? "slide" : device}
        picking={lienzo} reload={reload} control={control} onSelect={(ref, screen) => { setPicked({ ref, screen }); setRegions(null); }} onRegions={(list) => setRegions((r) => (r ? list : r))} onCancel={() => onTab("vista")} />
    ) : <Empty title={canvas.error ? "No se puede mostrar" : "Abriendo…"}>{canvas.error || null}</Empty>;
  } else {
    // Word, Excel, images and PDF: their own viewers (read only, nothing of the file runs).
    const a = artifacts.find((x) => x.id === source.artifactId) || { id: source.artifactId, title: source.title };
    body = <div className="sl-scroll" style={{ paddingBottom: "72px" }}><ArtifactBody artifact={a} content={null} /></div>;
  }

  return (
    <>
    <div className="sala-scrim" aria-hidden="true" onClick={onClose} />
    <aside className="sala-live" aria-label={title ? `En vivo en #${title}` : "Panel en vivo de la sala"} id="sala-live" onKeyDown={(e) => { if (e.key === "Escape" && !e.defaultPrevented && e.target.closest?.(".sl-head, .sl-bar")) { e.preventDefault(); close(); } }}>
      <div className="sl-head">
        <div className="sl-tabs" role="tablist" aria-label="Qué mostrar">
          {LIVE_TABS.map((t) => {
            const I2 = t.id === "vista" ? Eye : t.id === "lienzo" ? BoundingBox : Broadcast;
            return (
              <button key={t.id} id={"sl-tab-" + t.id} type="button" role="tab" className="sl-tab" aria-selected={tab === t.id} aria-controls="sl-stage" tabIndex={tab === t.id ? 0 : -1} onKeyDown={tabKey} onClick={() => onTab(t.id)}>
                <I2 size={15} active={tab === t.id} aria-hidden="true" />{t.label}
                {t.id === "vivo" && browsing ? <span aria-label="un bot navega ahora" style={{ width: "6px", height: "6px", borderRadius: "var(--r-circle)", background: "var(--c-ok)" }} /> : null}
              </button>
            );
          })}
        </div>
        <span style={{ flex: 1 }} />
        <button type="button" className="v4-ib" aria-label="Cerrar el panel en vivo" title="Cerrar (Esc)" onClick={close}><X size={17} /></button>
      </div>
      {tab !== "vivo" && sources.length ? <div className="sl-bar">
        {sources.length ? (
          <MenuButton label={"Qué se ve: " + (source?.title || "")} menuLabel="Elegir qué ver" placement="bottom-start" className="sl-source" items={sourceItems}>
            <Icon size={15} aria-hidden="true" style={{ flex: "none", color: "var(--c-text-3)" }} /><span>{source?.title}</span><ChevronDown size={12} aria-hidden="true" style={{ flex: "none" }} />
          </MenuButton>
        ) : null}
        <span style={{ flex: 1 }} />
        {tab !== "vivo" && web && source.kind !== "deck" && (source.kind !== "server" || source.running) ? (
          <span className="sl-devices" role="group" aria-label="Tamaño">
            {DEVICES.map((d) => { const I2 = DEVICE_ICON[d.id]; return <button key={d.id} type="button" className="v4-ib" aria-pressed={device === d.id} aria-label={"Ver en " + d.label.toLowerCase()} title={d.label} onClick={() => setDevice(d.id)}><I2 size={17} active={device === d.id} /></button>; })}
          </span>
        ) : null}
        {tab !== "vivo" && source?.kind === "deck" ? (
          <span className="sl-devices" role="group" aria-label="Diapositiva">
            <button type="button" className="v4-ib" aria-label="Diapositiva anterior" disabled={slide <= 1} onClick={() => setSlide((n) => Math.max(1, n - 1))}><ChevronLeft size={16} /></button>
            <span style={{ alignSelf: "center", minWidth: "44px", textAlign: "center", fontSize: "var(--t-meta)", fontVariantNumeric: "tabular-nums", color: "var(--c-text-2)" }} aria-live="polite">{slide + " / " + source.slides}</span>
            <button type="button" className="v4-ib" aria-label="Diapositiva siguiente" disabled={slide >= source.slides} onClick={() => setSlide((n) => Math.min(source.slides, n + 1))}><ChevronRight size={16} /></button>
          </span>
        ) : null}
        {frameTab && canvas.url ? <button type="button" className="v4-ib" aria-label="Recargar la vista" title="Recargar" onClick={() => setReload((n) => n + 1)}><ArrowsClockwise size={17} /></button> : null}
        {tab !== "vivo" && source?.kind === "server" && source.running ? <button type="button" className="v4-ib" aria-label="Abrir en el navegador" title="Abrir en el navegador" onClick={() => window.open(canvas.url || undefined, "_blank", "noopener")}><ExternalLink size={17} /></button> : null}
      </div> : null}
      {lienzo && canvas.url ? (
        <p className="sl-hint" role="note">
          <BoundingBox size={15} aria-hidden="true" style={{ flex: "none", color: "var(--c-accent-ink)" }} />
          <span>{"Señala una parte y pide un cambio solo ahí. Sin ratón: «Zonas»."}</span>
          <button type="button" className="v4-btn" aria-expanded={!!regions} onClick={() => { if (regions) setRegions(null); else { setRegions([]); control.current?.regions(); } }}>{"Zonas"}</button>
        </p>
      ) : null}
      <div className="sl-stage" id="sl-stage" role="tabpanel" aria-labelledby={"sl-tab-" + tab}>
        {body}
        {lienzo && regions ? <RegionList regions={regions} onShow={(id) => control.current?.show(id)} onChoose={(id) => control.current?.choose(id)} onClose={() => setRegions(null)} /> : null}
        <div className="sl-float">
          {lienzo && picked ? (
            <div className="sl-pick" role="group" aria-label="Zona elegida">
              <BoundingBox size={16} aria-hidden="true" style={{ flex: "none", color: "var(--c-accent-ink)" }} />
              <span>{regionLabel(picked.ref)}</span>
              <button type="button" className="v4-btn primary" onClick={ask}>{"Pedir un cambio aquí"}</button>
              <button type="button" className="v4-ib" aria-label="Quitar la zona elegida" onClick={() => { control.current?.clear(); setPicked(null); }}><X size={15} /></button>
            </div>
          ) : null}
          <StatusPill missionId={missionId} steps={steps} bots={bots} />
        </div>
      </div>
    </aside>
    </>
  );
}

export default memo(LivePanel);

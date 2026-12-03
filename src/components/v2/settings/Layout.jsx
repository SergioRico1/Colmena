import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, CornerDownLeft, X, Search } from "../../Icon.js";
import Shell from "../Shell.jsx";
import { navigate } from "../../../lib/router.jsx";
import { useExpert } from "../../../lib/expert.js";
import { SECTION_OF, groupedSections, searchSettings, settingsIndex } from "./sections.js";
import { srOnly } from "./v3.jsx";
import { C } from "../../../lib/theme.js";
import { isDesktopApp } from "../../../lib/breakpoint.js";

// Ajustes (Colmena 4): on the left «Ajustes», a search box and the sections in six groups by what
// people think about («Tú», «Tu equipo y tus contactos»…), each with its status at a glance
// (sections.js, status.js); on the right the chosen one, with what it is for under its title. In a narrow window it is one column, like the Settings of a phone:
// /ajustes is the list and a section opens on its own, with «‹ Ajustes» to go back. Detail
// pages (/ajustes/ordenador, /ajustes/seguridad…) live inside their section: the section stays
// marked and «‹ <sección>» goes back to it.

const NARROW = 940; // px of window: below it the list and the section take turns
const STYLE = `
.st-nav-item{transition:background .15s ease}
.st-nav-item:hover{background:rgb(var(--c-ink-rgb) / .04)}
.st-nav-item[aria-current="page"],.st-result[data-on="1"]{background:var(--c-card);box-shadow:0 1px 2px rgb(var(--c-ink-rgb) / .08)}
[data-setting]{transition:background .6s ease}
[data-setting][data-lit="1"]{background:rgb(var(--c-ink-rgb) / .045)!important}
.st-back,.st-back-h{display:none}
.st-pill-sub{white-space:normal!important;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.st-lead-phone{display:none}
@media (max-width:639.98px){.st-lead-phone{display:block}}
@media (max-width:${NARROW}px){
  .st-navpane,.st-pane{flex:1 1 auto!important;width:auto!important}
  .st-nav{padding:8px clamp(10px,3vw,22px) 20px!important}
  .st-wrap[data-open="1"] .st-navpane{display:none!important}
  .st-wrap[data-open="0"] .st-pane{display:none!important}
  .st-wrap[data-open="0"] .st-nav-item[aria-current="page"]{background:transparent;box-shadow:none;font-weight:500!important}
  .st-back{display:inline-flex}
  .st-back-h{display:block}
  .st-body{padding-top:24px!important;max-width:none!important}
}
@media (prefers-reduced-motion: reduce){[data-setting]{transition:none}}
`;

/** Scrolls to /ajustes/…#anchor and lights the setting up for a moment. */
function useAnchor(ready) {
  useEffect(() => {
    if (!ready) return undefined;
    let timer;
    let settle;
    let tries = 0;
    const find = (anchor) => document.querySelector(`[data-setting="${window.CSS?.escape ? window.CSS.escape(anchor) : anchor}"]`);
    const go = (smooth) => {
      const anchor = decodeURIComponent(location.hash.slice(1));
      if (!anchor) return;
      requestAnimationFrame(() => {
        const el = find(anchor);
        // Some rows arrive with their data (backups, the catalogue): look again for a moment.
        if (!el) { if (tries++ < 10) timer = setTimeout(() => go(smooth), 150); return; }
        tries = 0;
        const calm = !smooth || matchMedia("(prefers-reduced-motion: reduce)").matches;
        el.scrollIntoView({ block: "center", behavior: calm ? "auto" : "smooth" });
        // Cards above it may still grow with their data: put it back in view once they settle.
        clearTimeout(settle);
        settle = setTimeout(() => find(anchor)?.scrollIntoView({ block: "center", behavior: "auto" }), calm ? 500 : 900);
        el.dataset.lit = "1";
        clearTimeout(timer);
        timer = setTimeout(() => { delete el.dataset.lit; }, 1600);
      });
    };
    go(false);
    const again = () => { tries = 0; go(true); };
    window.addEventListener("colmena:navigate", again);
    window.addEventListener("hashchange", again);
    return () => { clearTimeout(timer); clearTimeout(settle); window.removeEventListener("colmena:navigate", again); window.removeEventListener("hashchange", again); };
  }, [ready]);
}

const itemStyle = (on) => ({ minHeight: "40px", display: "flex", alignItems: "center", gap: "10px", padding: "0 10px", borderRadius: "var(--r-md)", fontSize: "var(--t-body)", fontWeight: on ? 600 : 500, color: "var(--c-text)", textDecoration: "none" });

const TONE = { ok: C.okInk, error: C.error, quiet: C.text3, news: C.accentInk };
/** «‹ Ajustes» or «‹ <sección>», at the start of a section's pill. */
const BACK = { flex: "none", display: "inline-flex", alignItems: "center", gap: "4px", height: "32px", marginLeft: "-10px", padding: "0 12px 0 6px", borderRadius: "var(--r-pill)", background: "rgb(var(--c-ink-rgb) / .06)", color: "var(--c-text)", fontSize: "var(--t-meta)", fontWeight: 600, textDecoration: "none" };

/** A section's status beside its name: a word or two and, when it matters, a dot. */
function Tag({ tag }) {
  if (!tag) return null;
  const color = TONE[tag.tone] || C.text3;
  return (
    <span title={tag.label} style={{ flex: "none", display: "inline-flex", alignItems: "center", gap: "5px", maxWidth: "96px", fontSize: "var(--t-caption)", fontWeight: tag.tone === "error" ? 600 : 500, color, fontVariantNumeric: "tabular-nums" }}>
      {tag.tone === "error" || tag.tone === "ok" || tag.tone === "news" ? <span aria-hidden="true" style={{ flex: "none", width: "6px", height: "6px", borderRadius: "var(--r-circle)", background: tag.tone === "ok" ? C.ok : color }} /> : null}
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{tag.text}</span>
      {tag.label && tag.label !== tag.text ? <span style={srOnly}>{": " + tag.label}</span> : null}
    </span>
  );
}

function Nav({ active, tags }) {
  const [expert] = useExpert();
  const [q, setQ] = useState("");
  const [at, setAt] = useState(0);
  const box = useRef(null);
  const results = useMemo(() => searchSettings(q, settingsIndex(expert)), [q, expert]);
  useEffect(() => setAt(0), [q]);
  // «/» or Ctrl+F searches the settings (T3 Code), when you are not typing somewhere.
  useEffect(() => {
    const onKey = (e) => {
      const el = document.activeElement;
      const typing = el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
      if ((e.key === "/" && !typing && !e.ctrlKey && !e.metaKey) || ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === "f")) {
        e.preventDefault();
        box.current?.focus();
        box.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  const open = (item) => { setQ(""); navigate(item.href); };
  const onKeyDown = (e) => {
    if (e.key === "Escape") { if (q) { e.preventDefault(); e.stopPropagation(); setQ(""); } return; }
    if (!results.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); setAt((i) => (i + 1) % results.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setAt((i) => (i - 1 + results.length) % results.length); }
    else if (e.key === "Enter") { e.preventDefault(); open(results[at] || results[0]); }
  };
  const groups = groupedSections(expert, { desktop: isDesktopApp() });
  return (
    <nav className="st-nav" aria-label="Secciones de Ajustes" style={{ minWidth: 0, display: "flex", flexDirection: "column", gap: "4px", padding: "12px 14px 24px", boxSizing: "border-box" }}>
      <label style={{ flex: "none", display: "flex", alignItems: "center", gap: "8px", height: "40px", marginBottom: "10px", padding: "0 12px", borderRadius: "var(--r-md)", background: "var(--c-card)", border: "1px solid rgb(var(--c-ink-rgb) / .08)" }}>
        <Search size={15} color={C.text3} />
        <span style={srOnly}>Buscar un ajuste</span>
        <input inputMode="search" enterKeyHint="search" autoComplete="off" className="c-bare" ref={box} type="text" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKeyDown} placeholder="Buscar un ajuste" role="combobox" aria-expanded={!!q} aria-controls="st-results" aria-activedescendant={q && results[at] ? "st-r-" + at : undefined} autoComplete="off" spellCheck={false}
          style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", fontSize: "var(--t-ui)", color: "var(--c-text)" }} />
        {q ? (
          <button type="button" aria-label="Borrar la búsqueda" onClick={() => { setQ(""); box.current?.focus(); }} style={{ width: "22px", height: "22px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", background: "rgb(var(--c-ink-rgb) / .06)", cursor: "pointer", color: "var(--c-text-3)" }}>
            <X size={12} strokeWidth={2.4} aria-hidden="true" />
          </button>
        ) : null}
      </label>
      {q ? (
        <div id="st-results" role="listbox" aria-label="Ajustes encontrados" style={{ display: "flex", flexDirection: "column", gap: "2px", animation: "fade .2s ease-out" }}>
          {results.map((r, i) => {
            const s = SECTION_OF[r.section];
            const Icon = s.icon;
            return (
              <a key={r.key} id={"st-r-" + i} role="option" aria-selected={i === at} className="st-result st-nav-item" data-on={i === at ? "1" : "0"} href={r.href} onMouseEnter={() => setAt(i)} onClick={(e) => { e.preventDefault(); open(r); }}
                style={{ ...itemStyle(false), minHeight: "48px", padding: "6px 10px" }}>
                <Icon size={17} style={{ flex: "none", color: "var(--c-text-2)" }} />
                <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "1px" }}>
                  <span style={{ fontSize: "var(--t-ui)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.label}</span>
                  <span style={{ fontSize: "var(--t-caption)", fontWeight: 500, color: "var(--c-text-3)" }}>{r.isSection ? "Sección" : s.label}</span>
                </span>
                {i === at ? <CornerDownLeft size={13} strokeWidth={2.2} color={C.text4} aria-hidden="true" /> : null}
              </a>
            );
          })}
          {!results.length ? <p role="status" style={{ margin: "8px 10px", fontSize: "var(--t-ui)", lineHeight: 1.5, color: "var(--c-text-3)" }}>{`Nada se llama «${q.trim()}». Prueba con otra palabra: «sonido», «modelo», «copia», «contraseña»…`}</p> : null}
          {results.length ? <p aria-hidden="true" style={{ margin: "8px 10px 0", fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>↑ ↓ elegir · Intro abrir · Esc borrar</p> : null}
        </div>
      ) : groups.map((g) => (
        <div key={g.id} role="group" aria-labelledby={"st-g-" + g.id} style={{ display: "flex", flexDirection: "column", gap: "2px", marginTop: "10px" }}>
          <h2 id={"st-g-" + g.id} style={{ margin: "0 0 2px 10px", fontSize: "var(--t-caption)", fontWeight: 600, color: "var(--c-text-3)" }}>{g.label}</h2>
          {g.sections.map((s) => {
            const on = s.id === active;
            const tag = tags?.[s.id] || (s.tag ? { text: s.tag, tone: "quiet" } : null);
            return (
              <a key={s.id} className="st-nav-item" href={"/ajustes/" + s.id} aria-current={on ? "page" : undefined} onClick={(e) => { e.preventDefault(); navigate("/ajustes/" + s.id); }} style={itemStyle(on)}>
                <s.icon size={17} active={on} style={{ flex: "none", color: on ? "var(--c-text)" : "var(--c-text-2)" }} />
                <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.label}</span>
                <Tag tag={tag} />
              </a>
            );
          })}
        </div>
      ))}
    </nav>
  );
}

/**
 * The Ajustes frame. `active` is the section (marked in the list); `open` says a section is
 * on screen (a narrow window shows only it); `back` turns the title into a detail page of
 * that section, with «‹ <sección>» above it; `aside` sits right of the title (a button, a
 * choice of unit); `width` is the column's widest (820–860 px on the boards).
 */
export default function SettingsLayout({ active, open = true, back = null, tags = null, title = null, lead = null, aside = null, width = 820, extraCss = "", children }) {
  const status = !back && !title ? tags?.[active] || null : null;
  useAnchor(open);
  const section = SECTION_OF[active];
  const parent = back ? SECTION_OF[back] : null;
  const head = title ?? section?.label;
  const sub = lead ?? (back ? null : section?.lead);
  return (
    <Shell active="ajustes" split extraCss={STYLE + extraCss}>
      {/* Two panels (styles/app-shell.css): the sections under «Ajustes» in a pill, then the chosen
          section with its own pill (title, what it is for, its button). */}
      <div className="st-wrap c-split" data-open={open ? "1" : "0"}>
        <div className="c-panel c-page st-navpane" style={{ flex: "0 0 300px", overflowY: "auto" }}>
          <header className="c-pill-header is-sticky"><div className="c-pill"><h1 className="c-pill-title"><span>{"Ajustes"}</span></h1></div></header>
          <Nav active={active} tags={tags} />
        </div>
        <div className="c-panel c-page st-pane" style={{ flex: "999 1 480px", overflowY: "auto" }}>
          <main className="st-body" style={{ minWidth: 0, display: "flex", flexDirection: "column", boxSizing: "border-box" }}>
            <header className="c-pill-header is-sticky">
              <div className="c-pill" style={sub ? { padding: "6px 6px 6px 18px" } : undefined}>
                {parent ? (
                  <a href={"/ajustes/" + parent.id} onClick={(e) => { e.preventDefault(); navigate("/ajustes/" + parent.id); }} style={BACK}>
                    <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />{parent.label}
                  </a>
                ) : (
                  // Narrow, the list and its «Ajustes» heading give way to the section: the way back is the page heading.
                  <h1 className="st-back-h" style={{ flex: "none", margin: 0, font: "inherit" }}><a className="st-back" href="/ajustes" onClick={(e) => { e.preventDefault(); navigate("/ajustes"); }} style={BACK}>
                    <ChevronLeft size={15} strokeWidth={2.2} aria-hidden="true" />Ajustes
                  </a></h1>
                )}
                {head ? <h2 className="c-pill-title"><span>{head}</span></h2> : null}
                {sub ? <p className="c-pill-sub st-pill-sub r-hide-phone" style={{ margin: 0 }}>{sub}</p> : <span style={{ flex: 1 }} />}
                {aside ? <div className="c-pill-acts">{aside}</div> : null}
              </div>
            </header>
            <div style={{ width: "100%", maxWidth: width + "px", padding: "20px clamp(20px, 3vw, 40px) 64px", display: "flex", flexDirection: "column", gap: "18px", boxSizing: "border-box" }}>
              {/* On a phone the pill has no room for what the section is for: it goes first in the column. */}
              {sub ? <p className="st-lead-phone" style={{ margin: 0, fontSize: "var(--t-body)", lineHeight: 1.5, color: "var(--c-text-2)" }}>{sub}</p> : null}
              {status ? (
                <p role="status" style={{ margin: 0, display: "inline-flex", alignItems: "center", gap: "8px", fontSize: "var(--t-ui)", fontWeight: 500, color: TONE[status.tone] || C.text2 }}>
                  <span aria-hidden="true" style={{ flex: "none", width: "8px", height: "8px", borderRadius: "var(--r-circle)", background: status.tone === "ok" ? C.ok : status.tone === "error" ? C.error : status.tone === "news" ? C.accentInk : C.text4 }} />
                  {status.label || status.text}
                </p>
              ) : null}
              {children}
            </div>
          </main>
        </div>
      </div>
    </Shell>
  );
}

import { Suspense, lazy, useEffect, useState } from "react";
import { THUMB_MAX } from "../../../chat/files.js";
import "../../../chat/files.css";
import { Download, File, FileImage, FileSpreadsheet, FileText, Lock, Presentation, RotateCw, X } from "../../Icon.js";
import { get, post } from "../../../lib/api.js";
import { useDialogFocus } from "../../../lib/useDialogFocus.js";
import { C } from "../../../lib/theme.js";

// Files shared in a conversation with people (design/V2Personas.dc.html, paso archivo): a
// card in the message and a viewer over the conversation. The viewer only shows plain data
// this Colmena read out of the file (pages drawn here, text, values): nothing in the file runs.
const enc = encodeURIComponent;
export const fileUrl = (id, download = false) => `/api/peers/files/${enc(id)}${download ? "?download=1" : ""}`;
const ICON = { image: FileImage, pdf: FileText, doc: FileText, sheet: FileSpreadsheet, deck: Presentation, text: FileText };
const KIND = { image: "Imagen", pdf: "PDF", doc: "Word", sheet: "Excel", deck: "PowerPoint", text: "Texto" };
const TINT = { pdf: C.errorSoft, doc: "var(--c-kind-doc-bg)", sheet: C.okSoft, deck: "var(--c-kind-ppt-bg)", image: "var(--c-kind-img-bg)", text: C.chip };
// A picture of the first page, slide or rows (chat/FileViewer.jsx, read here when wanted).
const Thumb = lazy(() => import("../../../chat/FileViewer.jsx").then((m) => ({ default: m.Thumb })));
const THUMB_KINDS = new Set(["pdf", "doc", "sheet", "deck"]);
export const sizeText = (n) => (n >= 1048576 ? (n / 1048576).toFixed(n >= 10485760 ? 0 : 1).replace(".", ",") + " MB" : Math.max(1, Math.round(n / 1024)) + " KB");
const pill = { display: "inline-flex", alignItems: "center", gap: "6px", height: "32px", padding: "0 12px", border: 0, borderRadius: "var(--r-sm)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: 600, textDecoration: "none" };

/** The card of a shared file inside its message. */
export function FileCard({ file, onOpen, onChanged }) {
  const Icon = ICON[file.kind] || File;
  const ready = file.status === "ready";
  const retry = async () => { try { onChanged?.(await post(`/peers/files/${enc(file.id)}/retry`)); } catch {} };
  return (
    <div style={{ alignSelf: "flex-start", width: "min(420px, 100%)", display: "flex", flexDirection: "column", gap: "10px", padding: "10px", borderRadius: "var(--r-lg)", background: "var(--c-card)", border: "1px solid var(--c-line)", animation: "rise .3s ease-out" }}>
      {ready && file.kind === "image" ? (
        <button type="button" onClick={() => onOpen(file)} aria-label={"Ver " + file.name} style={{ padding: 0, border: 0, borderRadius: "var(--r-lg)", overflow: "hidden", cursor: "zoom-in", background: "var(--c-sunken)", lineHeight: 0 }}>
          <img src={fileUrl(file.id)} alt="" style={{ width: "100%", maxHeight: "280px", objectFit: "cover" }} />
        </button>
      ) : null}
      {ready && THUMB_KINDS.has(file.kind) && (file.size || 0) <= THUMB_MAX ? (
        <button type="button" className="fc-thumb" onClick={() => onOpen(file)} aria-label={"Ver " + file.name} tabIndex={-1} style={{ borderRadius: "var(--r-md)", border: "1px solid var(--c-line)" }}>
          <Suspense fallback={<div className="fv-thumb is-loading" />}><Thumb file={{ id: "peer:" + file.id, name: file.name, size: file.size, src: fileUrl(file.id, true) }} /></Suspense>
        </button>
      ) : null}
      <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "2px 4px 0" }}>
        <span aria-hidden="true" style={{ width: "42px", height: "42px", flex: "none", display: "grid", placeItems: "center", borderRadius: "var(--r-md)", background: TINT[file.kind] || "var(--c-sunken)", color: C.text2 }}><Icon size={20} strokeWidth={1.9} /></span>
        <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
          <strong style={{ fontSize: "var(--t-body)", fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={file.name}>{file.name}</strong>
          <span style={{ fontSize: "var(--t-caption)", color: file.status === "failed" || file.status === "expired" ? "var(--c-error)" : "var(--c-text-3)" }}>
            {file.status === "pending" ? "Llegando cifrado…" : file.status === "failed" ? "No llegó entero" : file.status === "expired" ? "Ya no está en el buzón: pídeselo otra vez" : (KIND[file.kind] || "Archivo") + " · " + sizeText(file.size || 0)}
          </span>
        </span>
      </div>
      {ready ? (
        <span style={{ display: "flex", gap: "6px", padding: "0 2px 2px" }}>
          <button type="button" onClick={() => onOpen(file)} style={{ ...pill, background: "var(--c-btn)", color: "var(--c-btn-text)" }}>{"Ver"}</button>
          <a href={fileUrl(file.id, true)} download={file.name} style={{ ...pill, background: "rgb(var(--c-ink-rgb) / .06)", color: "var(--c-text)" }}><Download size={14} strokeWidth={2.2} aria-hidden="true" />{"Guardar"}</a>
        </span>
      ) : file.status === "failed" ? (
        <button type="button" onClick={retry} style={{ ...pill, alignSelf: "flex-start", background: "color-mix(in srgb, var(--c-error) 8%, transparent)", color: C.error }}><RotateCw size={13} strokeWidth={2.4} aria-hidden="true" />{"Reintentar"}</button>
      ) : file.status === "pending" ? (
        <span aria-hidden="true" style={{ height: "4px", margin: "0 4px 4px", borderRadius: "var(--r-pill)", background: "linear-gradient(90deg, rgb(var(--c-ink-rgb) / .06), rgb(var(--c-ink-rgb) / .18), rgb(var(--c-ink-rgb) / .06))", backgroundSize: "200% 100%", animation: "shimmer 1.4s linear infinite" }} />
      ) : null}
    </div>
  );
}

/** The viewer: over the conversation, Esc closes it. */
export function FileViewer({ file, onClose }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [sheet, setSheet] = useState(0);
  useEffect(() => {
    let alive = true;
    get(`/peers/files/${enc(file.id)}/preview`).then((d) => alive && setData(d)).catch((e) => alive && setError(e.message));
    return () => { alive = false; };
  }, [file.id]);
  const box = useDialogFocus({ onEscape: onClose });
  return (
    <div className="c-dialog" ref={box} role="dialog" aria-modal="true" aria-label={"Ver " + file.name} onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      style={{ position: "fixed", inset: 0, zIndex: 80, display: "flex", justifyContent: "center", padding: "28px", background: "var(--c-scrim)", WebkitBackdropFilter: "blur(8px)", backdropFilter: "blur(8px)", animation: "fade .2s ease-out" }}>
      <div style={{ width: "min(1040px, 100%)", height: "100%", display: "flex", flexDirection: "column", borderRadius: "var(--r-3xl)", background: "var(--c-sunken)", overflow: "hidden", boxShadow: "var(--c-shadow-pop)", animation: "sheet .4s cubic-bezier(.2,.8,.2,1)" }}>
        <header style={{ flex: "none", display: "flex", alignItems: "center", gap: "12px", padding: "18px 18px 14px 24px" }}>
          <span style={{ flex: 1, minWidth: 0, display: "flex", flexDirection: "column", gap: "3px" }}>
            <strong style={{ font: "600 var(--t-title)/1.2 'Bricolage Grotesque', sans-serif", letterSpacing: "-0.01em", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{file.name}</strong>
            <span style={{ display: "flex", alignItems: "center", gap: "6px", fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}><Lock size={12} strokeWidth={2.2} aria-hidden="true" />{(data?.show === "deck" ? "Vista de texto · el diseño está en el archivo · " : data?.show === "doc" ? "Vista de texto · " : "") + "Llegó cifrado; solo está en vuestros ordenadores"}</span>
          </span>
          <a href={fileUrl(file.id, true)} download={file.name} style={{ ...pill, height: "40px", background: "var(--c-btn)", color: "var(--c-btn-text)" }}><Download size={15} strokeWidth={2.2} aria-hidden="true" />{"Guardar"}</a>
          <button type="button" aria-label="Cerrar" onClick={onClose} style={{ width: "40px", height: "40px", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", background: "rgb(var(--c-ink-rgb) / .06)", cursor: "pointer" }}><X size={18} strokeWidth={2.2} aria-hidden="true" /></button>
        </header>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", padding: "4px 24px 28px" }}>
          {error ? <p role="alert" style={{ margin: "30px 0", fontSize: "var(--t-body)", color: "var(--c-error)" }}>{error}</p> : !data ? <p style={{ margin: "30px 0", fontSize: "var(--t-body)", color: "var(--c-text-3)" }}>{"Abriendo…"}</p> : null}
          {data?.show === "image" ? <img src={fileUrl(file.id)} alt={file.name} style={{ display: "block", maxWidth: "100%", margin: "0 auto", borderRadius: "var(--r-lg)" }} /> : null}
          {data?.show === "pdf" ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: "16px" }}>
              {data.pages ? Array.from({ length: Math.min(data.pages, 200) }, (_, i) => <img key={i} loading="lazy" src={`/api/peers/files/${enc(file.id)}/pages/${i + 1}?width=1400`} alt={"Página " + (i + 1)} style={{ width: "min(860px, 100%)", borderRadius: "var(--r-sm)", background: "var(--c-card)", boxShadow: "var(--c-shadow-pop)" }} />) : <p style={{ fontSize: "var(--t-body)", color: "var(--c-text-3)" }}>{"No se pueden dibujar sus páginas aquí. Guárdalo para abrirlo."}</p>}
            </div>
          ) : null}
          {data?.show === "doc" ? (
            <article style={{ maxWidth: "760px", margin: "0 auto", padding: "40px 48px", borderRadius: "var(--r-md)", background: "var(--c-card)", border: "1px solid var(--c-line)", fontSize: "var(--t-body)", lineHeight: 1.65, color: "var(--c-text)", userSelect: "text" }}>
              {data.blocks.map((b, i) => b.t === "h" ? <p key={i} role="heading" aria-level={b.level} style={{ margin: "18px 0 8px", font: `600 ${Math.max(16, 26 - b.level * 3)}px/1.25 'Bricolage Grotesque', sans-serif` }}>{b.text}</p>
                : b.t === "li" ? <p key={i} style={{ margin: "4px 0 4px 18px" }}>{"• " + b.text}</p>
                  : b.t === "table" ? <table key={i} style={{ width: "100%", margin: "12px 0", borderCollapse: "collapse", fontSize: "var(--t-meta)" }}><tbody>{b.rows.map((r, j) => <tr key={j}>{r.map((c, k) => <td key={k} style={{ padding: "6px 8px", border: "1px solid rgb(var(--c-ink-rgb) / .12)" }}>{c}</td>)}</tr>)}</tbody></table>
                    : <p key={i} style={{ margin: "0 0 10px" }}>{b.text}</p>)}
            </article>
          ) : null}
          {data?.show === "sheet" ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "12px" }}>
              {data.sheets.length > 1 ? <div role="tablist" style={{ display: "flex", flexWrap: "wrap", gap: "6px" }}>{data.sheets.map((s, i) => <button key={s.name} type="button" role="tab" aria-selected={i === sheet ? "true" : "false"} onClick={() => setSheet(i)} style={{ ...pill, background: i === sheet ? "var(--c-btn)" : "rgb(var(--c-ink-rgb) / .06)", color: i === sheet ? "var(--c-btn-text)" : C.text }}>{s.name}</button>)}</div> : null}
              {data.sheets[sheet] ? (
                <div style={{ overflow: "auto", borderRadius: "var(--r-lg)", background: "var(--c-card)", border: "1px solid var(--c-line)" }}>
                  <table style={{ borderCollapse: "collapse", fontSize: "var(--t-meta)", fontVariantNumeric: "tabular-nums" }}>
                    <tbody>{data.sheets[sheet].rows.map((r) => <tr key={r.n}><th style={{ position: "sticky", left: 0, padding: "6px 10px", background: "var(--c-sunken)", color: C.text4, fontWeight: 500, textAlign: "right", borderBottom: "1px solid rgb(var(--c-ink-rgb) / .06)" }}>{r.n}</th>{r.cells.map((c, k) => <td key={k} style={{ padding: "6px 12px", whiteSpace: "nowrap", borderBottom: "1px solid rgb(var(--c-ink-rgb) / .06)", borderLeft: "1px solid rgb(var(--c-ink-rgb) / .04)" }}>{c}</td>)}</tr>)}</tbody>
                  </table>
                  {data.sheets[sheet].more ? <p style={{ margin: 0, padding: "10px 14px", fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{"Solo las primeras filas. Guárdalo para verlo entero."}</p> : null}
                </div>
              ) : null}
            </div>
          ) : null}
          {data?.show === "deck" ? (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: "14px" }}>
              {data.slides.map((s, i) => (
                <div key={i} style={{ aspectRatio: "16 / 9", display: "flex", flexDirection: "column", gap: "6px", padding: "18px 20px", borderRadius: "var(--r-lg)", background: "var(--c-card)", border: "1px solid var(--c-line)", overflow: "hidden" }}>
                  <span style={{ font: "500 var(--t-micro)/1 'Geist Mono', monospace", color: C.text4 }}>{i + 1}</span>
                  <strong style={{ font: "600 var(--t-lead)/1.25 'Bricolage Grotesque', sans-serif" }}>{s.title || "Sin título"}</strong>
                  {s.lines.slice(0, 6).map((l, j) => <span key={j} style={{ fontSize: "var(--t-meta)", lineHeight: 1.45, color: "var(--c-text-2)" }}>{l}</span>)}
                </div>
              ))}
            </div>
          ) : null}
          {data?.show === "text" ? <pre style={{ margin: 0, padding: "22px", borderRadius: "var(--r-lg)", background: "var(--c-card)", whiteSpace: "pre-wrap", overflowWrap: "anywhere", font: "400 var(--t-meta)/1.6 'Geist Mono', monospace", userSelect: "text" }}>{data.text}</pre> : null}
          {data?.show === "none" ? <p style={{ fontSize: "var(--t-body)", color: "var(--c-text-3)" }}>{"Este archivo no se puede ver aquí. Guárdalo para abrirlo."}</p> : null}
        </div>
      </div>
    </div>
  );
}

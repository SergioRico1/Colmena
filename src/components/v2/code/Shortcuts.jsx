import { useEffect, useRef, useState } from "react";
import { X } from "../../Icon.js";
import { get, put } from "../../../lib/api.js";
import { C, MONO, SHEET } from "./parts.jsx";
import { useDialogFocus } from "../../../lib/useDialogFocus.js";

// Keyboard shortcuts of «Código» (T3 Code keybindings): defaults you can change one by one.
// Stored by the server (/api/code/keybindings); «mod» is Ctrl here (⌘ on a Mac).

export const ACTION_LABEL = {
  newTask: "Nueva tarea", focusComposer: "Escribir a Bruno", togglePlan: "Cambiar entre Construir y Plan", stop: "Parar a Bruno",
  compact: "Compactar la conversación", togglePanel: "Mostrar u ocultar el panel", widePanel: "Ampliar el panel",
  tabChanges: "Ver los cambios", tabPreview: "Ver la vista previa", tabTerminal: "Ver la terminal", tabFiles: "Ver los archivos", tabProcesses: "Ver los procesos", newTerminal: "Nueva terminal",
  save: "El botón principal de la tarea (fusionar, responder, arreglar…)", shortcuts: "Ver los atajos",
};

/** Keys of «Cambios» (fixed: they act only while the diff is on screen and no field has the focus). */
export const DIFF_KEYS = [
  ["j", "Cambio siguiente"], ["k", "Cambio anterior"], ["n", "Archivo siguiente"], ["p", "Archivo anterior"],
  ["u", "Unificado o lado a lado"], ["x", "Plegar o desplegar el archivo"], ["c", "Copiar la ruta del archivo"],
  ["e", "Abrir el archivo en el editor"], ["/", "Buscar en los cambios"], ["Enter", "Siguiente resultado (⇧: anterior)"],
];
/** Keys of the composer (fixed). While Bruno works, Enter sends a correction into his turn. */
export const COMPOSER_KEYS = [["↵", "Enviar (mientras trabaja: corrección al momento)"], ["Ctrl ↵", "Mientras trabaja: para cuando acabe"], ["⇧ ↵", "Salto de línea"]];
/** Keys of the menus and tabs of Código (fixed). */
export const MENU_KEYS = [["↑ ↓", "Moverse por un menú"], ["Inicio Fin", "Primera o última opción"], ["Esc", "Cerrar y volver al botón"], ["← →", "Cambiar de pestaña en el espacio de trabajo"]];

const MAC = typeof navigator !== "undefined" && /mac/i.test(navigator.platform || "");

/** A keydown → «mod+shift+j» (null for a lone modifier). */
export function comboOf(e) {
  const key = String(e.key || "").toLowerCase();
  if (["control", "shift", "alt", "meta", "os"].includes(key)) return null;
  const name = key === " " ? "space" : key;
  const mod = MAC ? e.metaKey : e.ctrlKey;
  return [mod && "mod", e.altKey && "alt", e.shiftKey && "shift", name].filter(Boolean).join("+");
}

/** «mod+shift+j» → «Ctrl ⇧ J». */
export function showCombo(combo) {
  if (!combo) return "—";
  return combo.split("+").map((p) => ({ mod: MAC ? "⌘" : "Ctrl", shift: "⇧", alt: MAC ? "⌥" : "Alt", ctrl: "Ctrl", space: "Espacio", enter: "↵", escape: "Esc" }[p] || p.toUpperCase())).join(" ");
}

let cache = null;
const listeners = new Set();
export async function loadBindings(force = false) {
  if (!cache || force) cache = await get("/code/keybindings").catch(() => ({ defaults: {}, bindings: {} }));
  for (const fn of listeners) fn(cache);
  return cache;
}

/** Runs `handlers[action]` when its shortcut is pressed (not while typing a shortcut). */
export function useCodeKeys(handlers) {
  const ref = useRef(handlers);
  ref.current = handlers;
  const [bindings, setBindings] = useState(cache?.bindings || {});
  useEffect(() => {
    const on = (c) => setBindings(c.bindings || {});
    listeners.add(on);
    loadBindings();
    return () => listeners.delete(on);
  }, []);
  useEffect(() => {
    const onKey = (e) => {
      if (window.__colmenaRecordingKey) return;
      const combo = comboOf(e);
      if (!combo) return;
      const action = Object.keys(bindings).find((a) => bindings[a] === combo);
      if (!action || !ref.current[action]) return;
      // Plain keys (no Ctrl/Alt) never fire while you type in a field.
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "") || document.activeElement?.isContentEditable;
      if (typing && !/^(mod|alt)\+/.test(combo) && !/^f\d+$/.test(combo)) return;
      e.preventDefault();
      ref.current[action]();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [bindings]);
  return bindings;
}

export default function ShortcutsSheet({ onClose }) {
  const [data, setData] = useState(cache);
  const [recording, setRecording] = useState(null);
  const [error, setError] = useState(null);
  useEffect(() => { loadBindings().then(setData); }, []);
  useEffect(() => {
    if (!recording) { window.__colmenaRecordingKey = false; return undefined; }
    window.__colmenaRecordingKey = true;
    const onKey = async (e) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === "Escape") { setRecording(null); return; }
      const combo = comboOf(e);
      if (!combo) return;
      if (!/^(mod|alt)\+/.test(combo) && !/^f\d+$/.test(combo)) { setError("Usa Ctrl o Alt con la tecla, para que no salte mientras escribes."); return; }
      const taken = Object.entries(data.bindings).find(([a, c]) => c === combo && a !== recording);
      const next = { ...data.bindings, [recording]: combo, ...(taken ? { [taken[0]]: "" } : {}) };
      try { setData(await put("/code/keybindings", { bindings: next })); await loadBindings(true); setError(taken ? `Se lo has quitado a «${ACTION_LABEL[taken[0]]}».` : null); } catch (err) { setError(err.message); }
      setRecording(null);
    };
    window.addEventListener("keydown", onKey, true);
    return () => { window.removeEventListener("keydown", onKey, true); window.__colmenaRecordingKey = false; };
  }, [recording, data]);
  // While a key is being recorded its own listener takes every key (Escape cancels the recording).
  const box = useDialogFocus({ onEscape: () => { if (!recording) onClose(); } });
  const reset = async () => { setData(await put("/code/keybindings", { bindings: {} })); await loadBindings(true); setError(null); };
  return (
    <div onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} style={{ position: "fixed", inset: 0, zIndex: 900, background: "var(--c-scrim)", WebkitBackdropFilter: "blur(10px)", backdropFilter: "blur(10px)", display: "grid", placeItems: "center", padding: "24px", animation: "fade .2s ease-out" }}>
      <div className="c-dialog" ref={box} role="dialog" aria-modal="true" aria-label="Atajos de Código" style={{ width: "min(560px, 100%)", maxHeight: "86vh", display: "flex", flexDirection: "column", borderRadius: "var(--r-3xl)", background: C.white, boxShadow: SHEET, animation: "sheet .35s cubic-bezier(.2,.8,.2,1)" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", padding: "22px 22px 12px" }}>
          <h2 style={{ flex: 1, margin: 0, font: "600 var(--t-read)/1.3 'Geist', sans-serif" }}>Atajos de Código</h2>
          <button type="button" onClick={reset} style={{ height: "32px", padding: "0 12px", border: 0, borderRadius: "var(--r-sm)", background: "rgb(var(--c-ink-rgb) / .06)", cursor: "pointer", fontSize: "var(--t-meta)", fontWeight: 600 }}>Restablecer</button>
          <button type="button" onClick={onClose} aria-label="Cerrar" style={{ width: "34px", height: "34px", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", background: "transparent", cursor: "pointer", color: C.muted }}><X size={16} strokeWidth={2.2} aria-hidden="true" /></button>
        </div>
        <p style={{ margin: "0 22px 10px", fontSize: "var(--t-meta)", lineHeight: 1.5, color: C.muted }}>Pulsa un atajo para cambiarlo y luego la combinación que quieras. Ctrl+K sigue abriendo «Buscar o pedir» en toda Colmena.</p>
        <div style={{ overflowY: "auto", padding: "4px 12px 16px" }}>
          {Object.keys(ACTION_LABEL).map((action) => (
            <div key={action} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "46px", padding: "0 10px", borderRadius: "var(--r-lg)" }} className="code-hover">
              <span style={{ flex: 1, fontSize: "var(--t-ui)" }}>{ACTION_LABEL[action]}</span>
              <button type="button" onClick={() => { setError(null); setRecording(action); }} aria-label={"Cambiar el atajo de " + ACTION_LABEL[action]}
                style={{ minWidth: "110px", height: "32px", padding: "0 12px", border: 0, borderRadius: "var(--r-md)", cursor: "pointer", font: `500 var(--t-caption)/1 ${MONO}`, background: recording === action ? "var(--c-accent-soft)" : C.soft, color: recording === action ? "var(--c-accent-ink)" : C.text, boxShadow: recording === action ? "0 0 0 1.5px var(--c-accent)" : "none" }}>
                {recording === action ? "Pulsa la combinación…" : showCombo(data?.bindings?.[action])}
              </button>
            </div>
          ))}
          {[["Al escribir a Bruno", COMPOSER_KEYS], ["En los cambios", DIFF_KEYS], ["Menús y pestañas", MENU_KEYS]].map(([title, list]) => (
            <div key={title} role="group" aria-label={title}>
              <h3 style={{ margin: "16px 10px 6px", fontSize: "var(--t-meta)", fontWeight: 600, color: C.muted }}>{title}</h3>
              {list.map(([key, text]) => (
                <div key={key} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "38px", padding: "0 10px" }}>
                  <span style={{ flex: 1, fontSize: "var(--t-ui)" }}>{text}</span>
                  <kbd style={{ minWidth: "110px", height: "28px", padding: "0 12px", display: "inline-grid", placeItems: "center", borderRadius: "var(--r-sm)", border: "1px solid var(--c-line)", background: "transparent", font: `500 var(--t-caption)/1 ${MONO}`, color: C.text }}>{key}</kbd>
                </div>
              ))}
            </div>
          ))}
        </div>
        {error ? <p role="status" style={{ margin: 0, padding: "12px 22px", borderTop: "1px solid " + C.rule, fontSize: "var(--t-meta)", color: C.honeyText }}>{error}</p> : null}
      </div>
    </div>
  );
}

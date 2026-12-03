import { useEffect, useMemo, useRef, useState } from "react";
import { CommandList, roomCommandMatches, runRoomCommand } from "../../room/RoomPlus.jsx";
import { FormatBar, FormatToggle, useFormatBar } from "../../room/FormatBar.jsx";
import { ArrowUp, FileText, Paperclip, Upload } from "../../Icon.js";
import { PeerAvatar } from "./PeerAvatar.jsx";
import { BotPresence } from "../Presence.jsx";
import { MentionPill } from "./PeopleMessage.jsx";
import { resolveMentions, resolvePeople } from "../../../lib/mentions.js";
import { leaveComposer } from "../../../lib/messageKeys.js";
import { C } from "../../../lib/theme.js";

// Where you write in a conversation with people, or in one of its threads
// (design/V2Personas.dc.html, pasos persona and hilo). «@» opens who you can name: the
// people here first (they get a notice of their own), then the bots, each with whose it is.
const sectionTitle = { padding: "8px 12px 4px", fontSize: "var(--t-caption)", fontWeight: 600, color: C.text4 };

// «Adjuntar»: a file of this computer (or dropped here) or a deliverable of Colmena (Archivo).
const SHAREABLE = /\.(png|jpe?g|webp|gif|pdf|docx|xlsx|pptx|txt|md|csv)$/i;

export default function PeopleComposer({ others = [], mentionable = [], mineEnabled = [], me = null, disabled = false, placeholder, onSend, onTyping = () => {}, above = null, compact = false, resetKey = null, onError, onAttach = null, artifacts = [], onArtifact = null, commands = null }) {
  const [attachOpen, setAttachOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef(null);
  const shareable = artifacts.filter((a) => SHAREABLE.test("." + String(a.format || "").toLowerCase())).slice(0, 8);
  const attach = (list) => { setAttachOpen(false); if (list?.length) onAttach?.([...list].slice(0, 5)); };
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const [bots, setBots] = useState([]); // [{owner, bot, name}] picked with «@»
  const [people, setPeople] = useState([]); // [{id, name}] picked with «@»
  const input = useRef(null);
  const [cmdIndex, setCmdIndex] = useState(0);
  const cmdList = commands ? roomCommandMatches(text, { shared: true, mission: false }) : null;
  const pickCommand = (c) => { const next = "/" + c.name + " "; setText(next); setCmdIndex(0); requestAnimationFrame(() => { input.current?.focus(); input.current?.setSelectionRange(next.length, next.length); }); };
  // «Aa»: the formatting bar (room/FormatBar.jsx).
  const fmt = useFormatBar({ text, setText, inputRef: input });
  useEffect(() => { setText(""); setBots([]); setPeople([]); setOpen(false); input.current?.focus(); }, [resetKey]);
  const botOf = (owner, bot) => mentionable.find((x) => x.owner === owner && x.bot === bot) || null;
  const shared = (name) => mentionable.filter((x) => x.name.toLowerCase() === String(name).toLowerCase()).length > 1;
  // Who the message goes to, shown before sending: picked bots, and «@Vera» written by hand is yours.
  const resolved = useMemo(() => resolveMentions(text, bots, mineEnabled, me).map((m) => botOf(m.owner, m.bot) || { ...m, note: "tu bot", ownerFace: { me: true } }), [text, bots, mineEnabled, me, mentionable]); // eslint-disable-line react-hooks/exhaustive-deps
  const named = useMemo(() => resolvePeople(text, people, others, mentionable.map((b) => b.name)), [text, people, others, mentionable]);
  // A first name two people here share is written in full.
  const labelOf = (p) => { const first = p.name.split(" ")[0]; return others.filter((o) => o.name.split(" ")[0].toLowerCase() === first.toLowerCase()).length > 1 ? p.name : first; };
  const insert = (label) => {
    setOpen(false);
    setText((t) => (t.endsWith("@") ? t.slice(0, -1) : t) + (t && !/\s$/.test(t) && !t.endsWith("@") ? " " : "") + "@" + label + " ");
    input.current?.focus();
  };
  const pickBot = (m) => { setBots((all) => (all.some((x) => x.owner === m.owner && x.bot === m.bot) ? all : [...all, m])); insert(m.name); };
  const pickPerson = (p) => { setPeople((all) => (all.some((x) => x.id === p.id) ? all : [...all, p])); insert(labelOf(p)); };
  const send = async () => {
    const value = text.trim();
    if (!value || disabled) return;
    // «/recordar», «/programar», «/encuesta», «/tarea» (room/RoomPlus.jsx): never sent as text.
    if (commands && /^\/[a-zñ]+(\s|$)/i.test(value)) {
      try { if (await runRoomCommand(value, commands)) setText(""); } catch (e) { onError?.(e.message); }
      return;
    }
    // Bots always with their owner (a hand-written «@Vera» goes as yours, as the pill showed).
    const toBots = resolved.map(({ owner, bot }) => ({ owner, bot }));
    const toPeople = named.map((p) => p.id);
    setText(""); setBots([]); setPeople([]);
    if (input.current) input.current.style.height = "auto";
    try { await onSend(value, toBots, toPeople); } catch (e) { onError?.(e.message); setText(value); }
  };
  const anyone = others.length + mentionable.length > 0;
  return (
    <form onSubmit={(e) => { e.preventDefault(); send(); }} style={{ position: "relative", flex: "none", width: "100%" }}
      onDragOver={onAttach && !disabled ? (e) => { if ([...(e.dataTransfer?.types || [])].includes("Files")) { e.preventDefault(); setDragging(true); } } : undefined}
      onDragLeave={onAttach ? (e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false); } : undefined}
      onDrop={onAttach && !disabled ? (e) => { e.preventDefault(); setDragging(false); attach(e.dataTransfer.files); } : undefined}>
      {dragging ? <div aria-hidden="true" style={{ position: "absolute", inset: "-6px", zIndex: 20, display: "grid", placeItems: "center", borderRadius: "var(--r-3xl)", background: "color-mix(in oklab, var(--c-page) 92%, transparent)", boxShadow: "inset 0 0 0 2px var(--c-accent-ink)", fontSize: "var(--t-body)", fontWeight: 600, color: C.accentInk, pointerEvents: "none" }}><span style={{ display: "flex", alignItems: "center", gap: "8px" }}><Upload size={17} strokeWidth={2.2} />{"Suéltalo para compartirlo cifrado"}</span></div> : null}
      {attachOpen ? (
        <div role="menu" aria-label="Adjuntar" style={{ position: "relative" }}>
          <div style={{ position: "absolute", left: 0, bottom: "10px", width: "min(380px, 100%)", maxHeight: "360px", overflowY: "auto", padding: "8px", background: "var(--c-raised)", WebkitBackdropFilter: "blur(20px)", backdropFilter: "blur(20px)", borderRadius: "var(--r-2xl)", boxShadow: "var(--c-shadow-pop)", display: "flex", flexDirection: "column", gap: "2px", animation: "rise .22s ease-out", zIndex: 10 }}>
            <button type="button" role="menuitem" onClick={() => picker.current?.click()} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "48px", padding: "0 12px", border: 0, borderRadius: "var(--r-lg)", background: "transparent", cursor: "pointer", textAlign: "left", fontSize: "var(--t-body)", fontWeight: 500 }}><Upload size={17} strokeWidth={2} aria-hidden="true" />{"Un archivo de este ordenador"}</button>
            {shareable.length ? <span style={sectionTitle}>{"Entregables de Colmena"}</span> : null}
            {shareable.map((a) => (
              <button key={a.id} type="button" role="menuitem" onClick={() => { setAttachOpen(false); onArtifact?.(a.id); }} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "46px", padding: "0 12px", border: 0, borderRadius: "var(--r-lg)", background: "transparent", cursor: "pointer", textAlign: "left" }}>
                <FileText size={16} strokeWidth={2} aria-hidden="true" color={C.text3} />
                <span style={{ flex: 1, minWidth: 0, fontSize: "var(--t-ui)", fontWeight: 500, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.title}</span>
                <span style={{ font: "500 var(--t-micro)/1 'Geist Mono', monospace", textTransform: "uppercase", color: C.text4 }}>{a.format}</span>
              </button>
            ))}
            <span style={{ padding: "8px 12px 4px", fontSize: "var(--t-caption)", lineHeight: 1.45, color: C.text4 }}>{"Sale cifrado de aquí y solo lo abren quienes estáis en la conversación. Hasta 25 MB; el buzón lo guarda 7 días."}</span>
          </div>
        </div>
      ) : null}
      <input ref={picker} type="file" multiple hidden accept=".png,.jpg,.jpeg,.webp,.gif,.pdf,.docx,.xlsx,.pptx,.txt,.md,.csv" onChange={(e) => { attach(e.target.files); e.target.value = ""; }} />
      {open && anyone ? (
        <div role="listbox" aria-label="Mencionar a alguien" style={{ position: "relative" }}>
          <div style={{ position: "absolute", left: 0, bottom: "10px", width: "min(380px, 100%)", maxHeight: "340px", overflowY: "auto", padding: "8px", background: "var(--c-raised)", WebkitBackdropFilter: "blur(20px)", backdropFilter: "blur(20px)", borderRadius: "var(--r-2xl)", boxShadow: "var(--c-shadow-pop)", display: "flex", flexDirection: "column", gap: "2px", animation: "rise .25s ease-out", zIndex: 10 }}>
            {others.length ? <span style={sectionTitle}>{"Personas · les llega un aviso"}</span> : null}
            {others.map((p) => (
              <button key={p.id} type="button" role="option" aria-selected="false" aria-label={p.name} onClick={() => pickPerson(p)} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "46px", padding: "0 12px", border: 0, borderRadius: "var(--r-lg)", background: "transparent", cursor: "pointer", textAlign: "left" }}>
                <PeerAvatar person={p} size={26} dot={p.status === "active"} ring={C.card} />
                <span style={{ flex: 1, fontSize: "var(--t-body)", fontWeight: 500 }}>{p.name}</span>
                {p.away ? <span style={{ fontSize: "var(--t-caption)", color: "var(--c-text-3)" }}>{p.away.mode === "dnd" ? "No molestar" : "Fuera"}</span> : null}
              </button>
            ))}
            {mentionable.length ? <span style={sectionTitle}>{"Bots · contestan aquí"}</span> : null}
            {mentionable.map((m) => (
              <button key={m.owner + m.bot} type="button" role="option" aria-selected="false" aria-label={`${m.name}, ${m.note}`} onClick={() => pickBot(m)} style={{ display: "flex", alignItems: "center", gap: "12px", minHeight: "46px", padding: "0 12px", border: 0, borderRadius: "var(--r-lg)", background: shared(m.name) ? "rgb(var(--c-ink-rgb) / .03)" : "transparent", cursor: "pointer", textAlign: "left" }}>
                <span aria-hidden="true" style={{ position: "relative", width: "26px", height: "26px", display: "grid", placeItems: "center" }}>
                  <BotPresence bot={m} size={22} state="rest" />
                  <span style={{ position: "absolute", right: "-5px", bottom: "-5px" }}><PeerAvatar person={m.ownerFace} size={14} ring={C.card} /></span>
                </span>
                <span style={{ flex: 1, fontSize: "var(--t-body)", fontWeight: 500 }}>{m.name}</span>
                <span style={{ fontSize: "var(--t-caption)", fontWeight: shared(m.name) ? 600 : 400, color: shared(m.name) ? "var(--c-text)" : "var(--c-text-3)" }}>{m.note}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}
      {above}
      <FormatBar bar={fmt} />
      {cmdList?.length ? <div style={{ position: "relative" }}><CommandList items={cmdList} index={Math.min(cmdIndex, cmdList.length - 1)} onPick={pickCommand} /></div> : null}
      {resolved.length || named.length ? (
        <div aria-label="Para" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "6px", margin: "0 0 8px 14px", fontSize: "var(--t-meta)", color: "var(--c-text-3)", animation: "fade .2s ease-out" }}>
          {"Para"}
          {named.map((p) => (
            <span key={p.id} style={{ display: "inline-flex", alignItems: "center", gap: "5px", padding: "1px 8px 1px 3px", borderRadius: "var(--r-pill)", background: "color-mix(in srgb, var(--c-accent-ink) 9%, transparent)", color: C.accentInk, fontWeight: 600 }}>
              <PeerAvatar person={p} size={15} />{p.name.split(" ")[0]}<span style={{ fontWeight: 500, color: "var(--c-text-3)" }}>{"· le avisa"}</span>
            </span>
          ))}
          {resolved.map((m) => {
            const typed = !bots.some((x) => x.owner === m.owner && x.bot === m.bot);
            return <MentionPill key={m.owner + m.bot} bot={m} label={m.note} title={typed && shared(m.name) ? `Escrito a mano: es tu ${m.name}. Para otra, elígela con @.` : null} />;
          })}
        </div>
      ) : null}
      {/* A conversation's composer card (styles/app-shell.css › .c-composer-card); a thread keeps its compact box. */}
      <div className={compact ? "c-ring" : "c-ring c-composer-card"} style={{ display: "flex", alignItems: "flex-end", gap: "8px", padding: compact ? "6px" : "8px", ...(compact ? { background: "var(--c-card)", borderRadius: "var(--r-2xl)", boxShadow: "var(--c-shadow-pop)" } : null) }}>
        <FormatToggle bar={fmt} className="v4-ib" />
        <label style={{ flex: 1, display: "flex" }}>
          <span style={{ position: "absolute", width: "1px", height: "1px", overflow: "hidden", clip: "rect(0 0 0 0)" }}>{"Mensaje"}</span>
          <textarea className="c-bare" ref={input} rows={1} enterKeyHint="send" autoCapitalize="sentences" value={text} disabled={disabled} maxLength={8000}
            onChange={(e) => { const v = e.target.value; setText(v); if (v.trim()) onTyping(); if (/(^|\s)@$/.test(v)) setOpen(true); else if (open && !/@\S*$/.test(v)) setOpen(false); e.target.style.height = "auto"; e.target.style.height = Math.min(e.target.scrollHeight, 200) + "px"; }}
            onKeyDown={(e) => { if (e.key === "Escape" && open) { e.preventDefault(); setOpen(false); return; } if (cmdList?.length && (e.key === "ArrowDown" || e.key === "ArrowUp")) { e.preventDefault(); setCmdIndex((cmdIndex + (e.key === "ArrowDown" ? 1 : cmdList.length - 1)) % cmdList.length); return; } if (cmdList?.length && (e.key === "Tab" || (e.key === "Enter" && !e.shiftKey))) { e.preventDefault(); pickCommand(cmdList[cmdIndex] || cmdList[0]); return; } if (fmt.onKey(e)) return; if (leaveComposer(e)) return; if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } }}
            placeholder={placeholder}
            style={{ flex: 1, minWidth: 0, minHeight: compact ? "40px" : "44px", maxHeight: "200px", padding: compact ? "9px 12px" : "11px 14px", border: 0, resize: "none", background: "transparent", font: "inherit", fontSize: compact ? "var(--t-body)" : "var(--t-read)", lineHeight: 1.4 }} />
        </label>
        {onAttach ? <button type="button" aria-label="Adjuntar un archivo" title="Compartir un archivo o un entregable" aria-expanded={attachOpen ? "true" : "false"} onClick={() => { setOpen(false); setAttachOpen((o) => !o); }} disabled={disabled} style={{ width: compact ? "40px" : "44px", height: compact ? "40px" : "44px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", cursor: "pointer", background: attachOpen ? "var(--c-btn)" : "rgb(var(--c-ink-rgb) / .05)", color: attachOpen ? "var(--c-btn-text)" : C.text }}><Paperclip size={18} strokeWidth={2} aria-hidden="true" /></button> : null}
        <button type="button" aria-label="Mencionar a alguien" title="Mencionar a una persona o a un bot" aria-expanded={open ? "true" : "false"} onClick={() => setOpen((o) => !o)} disabled={disabled || !anyone} style={{ width: compact ? "40px" : "44px", height: compact ? "40px" : "44px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", cursor: "pointer", font: "600 var(--t-lead)/1 'Geist', sans-serif", background: "rgb(var(--c-ink-rgb) / .05)", color: "var(--c-text)" }}>{"@"}</button>
        <button type="submit" aria-label="Enviar" disabled={!text.trim() || disabled} style={{ width: compact ? "40px" : "44px", height: compact ? "40px" : "44px", flex: "none", display: "grid", placeItems: "center", border: 0, borderRadius: "var(--r-circle)", background: text.trim() && !disabled ? "var(--c-btn)" : C.lineStrong, color: "var(--c-btn-text)", cursor: text.trim() && !disabled ? "pointer" : "default" }}>
          <ArrowUp size={18} strokeWidth={2.4} aria-hidden="true" />
        </button>
      </div>
    </form>
  );
}

import BotFace from "../BotFace.jsx";
import { ArrowRight, TriangleAlert } from "../Icon.js";
import { time } from "../../lib/format.js";
import { findBot } from "./common.jsx";

// How the bots of a room talk to each other, legible at a glance (docs/SCREENS.md › Sala): a
// hand-off «Nora · investiga → Bruno · programa: …» and a clash «Bruno e Iris cambian a la vez
// src/styles.css». Each bot keeps its face, its colour (on its name, mixed with the ink so it
// reads in both themes) and its role. Neutral lines: honey is only for what waits for you.

const ink = (bot) => (bot?.color ? { "--bt-ink": `color-mix(in srgb, ${bot.color} 50%, var(--c-text))` } : null);

function Who({ bot }) {
  return (
    <span className="bt-who" style={ink(bot)}>
      <BotFace bot={bot} size={20} decorative />
      <span className="bt-name">{bot.name}</span>
      {bot.role ? <span className="bt-role">{bot.role}</span> : null}
    </span>
  );
}

/** One hand-off between two bots. `inRoom`: aligned with the room's messages. */
export function HandoffTalk({ item, bots, inRoom = false }) {
  const from = findBot(bots, item.from), to = findBot(bots, item.to);
  if (!from || !to) return null;
  const said = String(item.text || "").replace(new RegExp("^@" + to.name + "\\s*", "i"), "");
  return (
    <p className={"bt-line bt-handoff" + (inRoom ? " bt-row" : "")} data-message-id={inRoom ? item.id : undefined} role="group" aria-label={`${from.name} le pasa trabajo a ${to.name}`}>
      <span className="bt-pair">
        <Who bot={from} />
        <ArrowRight size={14} aria-label="a" style={{ flex: "none", color: "var(--c-text-3)" }} />
        <Who bot={to} />
        {item.at ? <time dateTime={item.at}>{time(item.at)}</time> : null}
      </span>
      <span className="bt-text">{said}</span>
    </p>
  );
}

/** Two or more bots changing the same file. */
export function ClashTalk({ clash, bots, inRoom = false }) {
  const list = clash.botIds.map((id) => findBot(bots, id)).filter(Boolean);
  return (
    <p role={inRoom ? "status" : undefined} className={"bt-line bt-clash" + (inRoom ? " bt-row" : "")}>
      <TriangleAlert size={15} aria-hidden="true" style={{ flex: "none", marginTop: "2px" }} />
      <span style={{ display: "inline-flex", gap: "2px", flex: "none" }} aria-hidden="true">{list.map((b) => <BotFace key={b.id} bot={b} size={20} decorative />)}</span>
      <span className="bt-text" style={{ WebkitLineClamp: 3 }}>
        {list.map((b, i) => <span key={b.id}>{i ? (i === list.length - 1 ? " y " : ", ") : null}<b style={{ ...ink(b), color: "var(--bt-ink)" }}>{b.name}</b></span>)}
        {clash.live ? " están cambiando a la vez " : " cambiaron hace poco "}
        <code style={{ font: "500 var(--t-caption)/1.4 'Geist Mono', monospace" }}>{clash.path}</code>
        {clash.live ? ". Puede que uno pise el trabajo del otro." : "."}
      </span>
    </p>
  );
}

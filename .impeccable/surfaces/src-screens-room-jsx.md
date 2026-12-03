---
version: 1
slug: "src-screens-room-jsx"
primary_target: "src/screens/Room.jsx"
related_targets: ["src/styles/room.css","src/styles/app-shell.css","src/components/PageHeader.jsx","src/components/v2/Shell.jsx","src/components/room/LivePanel.jsx","src/components/room/CanvasFrame.jsx","src/components/room/BotTalk.jsx"]
---

# La sala (room): chat + live panel on floating panels

Scope: /sala/:id, the room screen (src/screens/Room.jsx, src/components/room/*). Mode: operate.
Extension of the established Colmena v4 world (tokens in base.css, Geist, Poppins wordmark,
pixel bots, Phosphor), not a new identity.

Audience: both of PRODUCT.md's audiences, in a room with several bots (and people). Job: hand
work to the team, watch what they build without leaving the conversation, and point at exactly
the part to change. Frequent, long sessions on a laptop or desktop; light and dark.

Constraints: zero layout shift in the chat (scripts/chat-shift.cjs, threads on and off); the
live panel never re-renders the chat; hidden previews not loaded; previews and the canvas run
sandboxed on another origin and reach nothing of Colmena's; the canvas selection crosses only a
narrow validated postMessage channel; red lines and approvals unchanged; honey only for «te
necesita»; a11y 0 in light and dark; down to the app's minimum width.

## Direction contract

THESIS: the room is a workbench, not a feed: the conversation on the left, the work itself on
the right, each on its own floating panel over a quiet ground. It refuses the full-bleed chat
with a toggled side drawer, where what the bots make is a link away.

OWN-WORLD: the v4 tokens on a new step below the panels (--c-ground: near-black #0F1014 in dark,
#ECECE6 in light); panels in --c-app with 20 px corners and an 8 px gutter; the room header a
pill (sunken fill, inset hairline); the composer a raised card with two rows; segmented pill
tabs; pixel bots and their own colours as the only figures; accent blue for selection, warn
orange for clashes, honey only on «Aprobar» and what waits.

STORY: the person asks the room for something, sees the bots hand work to each other in the
chat with their faces and roles, watches the page or deck appear on the right with a pill
saying who is doing what, flips to «Lienzo», points at one button and asks for a change there.

FIRST VIEWPORT: ground; sidebar unchanged on the left; chat panel (pill header with name,
people and bots, live toggle) taking the remaining width; live panel 42 % wide (360–760 px) on
the right with «Vista previa · Lienzo · En vivo» pill tabs top-left and close top-right, the
source picker and device toggles on the second row, the preview filling the stage and the
status pill floating at its bottom centre; the composer card pinned at the chat's bottom.
Below ~1100 px the live panel is a sheet over the chat.

FORM: split workbench of floating panels, the owner's approved direction (traits pinned by the
owner from two reference photos; qualities only). seed: none (pinned) — «Floating rounded
panels with gutters on a dark ground», «Split room. Chat on the left; on the right a live panel
with tabs «Vista previa · Lienzo · En vivo»».

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the
verdict, DESIGN.md, and every shipping raster carrying its provenance

Signature interaction: on «Lienzo», hovering draws a dashed box with four handles over the
element under the pointer; a click (or Enter in «Zonas») makes it solid and raises the floating
«Pedir un cambio aquí» card; that puts a blue region chip with its capture into the composer.
Motion grammar: the sheet slides 24 px with a fast ease-out; boxes ease 120 ms; nothing else
moves; reduced motion removes both.

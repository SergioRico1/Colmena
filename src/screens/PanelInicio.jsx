import Shell from "../components/v2/Shell.jsx";
import Panel from "../components/blocks/Panel.jsx";
import PageHeader from "../components/PageHeader.jsx";

// Inicio › Panel (/panel): the live blocks you pinned (components/blocks/Panel.jsx). It was
// the last block of Inicio; it has its own page now, one click from Inicio's header, so that
// Inicio does one thing: what waits for you, a box to ask, and what is under way.
export default function PanelInicio() {
  return (
    <Shell active="inicio" background="var(--c-app)">
      <main>
        <PageHeader id="panel-t" title="Panel" sub={<><a href="/" style={{ color: "var(--c-text-3)" }}>{"Inicio"}</a>{" · Los datos que tus bots mantienen al día para ti."}</>} />
        <div style={{ maxWidth: "1040px", margin: "0 auto", padding: "20px clamp(20px, 4vw, 52px) 72px", display: "flex", flexDirection: "column", gap: "28px" }}>
          <Panel page />
        </div>
      </main>
    </Shell>
  );
}

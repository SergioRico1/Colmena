import { useLayoutEffect, useRef } from "react";
import { css } from "../../design/V2Hoy.jsx";
import Sidebar from "../v3/Sidebar.jsx";
import "../../styles/conversation.css";

// Every place: the Colmena sidebar on the left (never moves), lying on the ground, and the content
// beside it as floating panels (styles/app-shell.css). Only a panel scrolls; the window as a whole
// never does. In the desktop app the sidebar's title strip, the gutter along the top and each
// panel's pill header drag the window.
//   default  the screen is one panel (.c-page) that scrolls when `scroll`; `background` is its
//            surface (Colmena 3 screens: the paper `page`; v4 screens: `app`)
//   split    the screen lays out its own panels in a .c-split (a room, a chat and its side panel,
//            the Bandeja, Código's task, Ajustes); `background` and `scroll` do not apply
export default function Shell({ active, children, background = "var(--c-page)", scroll = true, extraCss = null, split = false }) {
  useLayoutEffect(() => {
    document.documentElement.dataset.v2 = "1";
    return () => { delete document.documentElement.dataset.v2; };
  }, []);
  // The sidebar's «Ir a la conversación» lands here. Screens that bring their own <main> keep it
  // as the landmark; the ones that do not (the conversations) get it from this box.
  const content = useRef(null);
  useLayoutEffect(() => {
    const el = content.current;
    if (!el) return;
    // A <main> that is drawn (Ajustes on a phone hides its own while you pick a section).
    if ([...el.querySelectorAll("main")].some((m) => m.getClientRects().length)) el.removeAttribute("role");
    else el.setAttribute("role", "main");
  });
  const desktop = typeof window !== "undefined" && !!window.colmenaWindow;
  return (
    <>
      <style>{css}</style>
      {extraCss ? <style>{extraCss}</style> : null}
      {/* .c-shell (styles/responsive.css): on a phone the bar becomes a drawer and a top bar sits
          above the content; below a laptop's width the height follows the visible viewport. */}
      <div className="c-shell" style={{ position: "relative", display: "flex", height: "100vh", overflow: "hidden" }}>
        <Sidebar active={active} />
        <div ref={content} id="contenido" data-v2-content="" className="c-ground" style={{ position: "relative", flex: "1", minWidth: "0", height: "100%", overflow: "hidden" }}>
          {split ? children : <div className="c-panel c-page" style={{ overflowY: scroll ? "auto" : "hidden", background, "--c-panel-bg": background }}>{children}</div>}
        </div>
        {desktop ? <div aria-hidden="true" style={{ position: "fixed", top: 0, left: "0", right: 0, height: "var(--c-gap)", zIndex: 30, WebkitAppRegion: "drag" }} /> : null}
      </div>
    </>
  );
}

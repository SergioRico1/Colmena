// A place's first row, as the room has it (styles/app-shell.css › .c-pill-header): a pill at the
// top of the panel with the place's name, one line about it, and its buttons on the right. It
// stays at the top while the panel scrolls and drags the window in the desktop app.
//   title    the h1 (a string or nodes); `icon` goes before it
//   sub      one line beside the name (hidden in a narrow panel and on a phone)
//   actions  the buttons on the right
//   below    what belongs to the header under the pill (a search row)
// On a phone the top bar already names the place: the name is kept for screen readers, and a pill
// with no buttons is not drawn at all.
export default function PageHeader({ title, icon = null, sub = null, actions = null, below = null, sticky = true, id = undefined, className = "" }) {
  return (
    <header className={`c-pill-header${sticky ? " is-sticky" : ""}${actions || below ? "" : " r-sr-phone"}${className ? " " + className : ""}`}>
      <div className="c-pill r-wrap">
        <h1 id={id} className="c-pill-title r-grow r-sr-phone">{icon}<span>{title}</span></h1>
        {sub ? <p className="c-pill-sub r-hide-phone" style={{ margin: 0 }}>{sub}</p> : null}
        {actions ? <div className="c-pill-acts">{actions}</div> : null}
      </div>
      {below}
    </header>
  );
}

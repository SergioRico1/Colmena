// Route table. Each route names a screen in src/screens/<screen>.jsx; while a live
// screen is missing the generated design (src/design/<screen>.jsx) is shown instead.
export const routes = [
  // Colmena 3 (design/V3*.dc.html): six places — Inicio, Chats, Trabajo (Tareas, Rutinas,
  // Objetivos), Código, Equipo, Biblioteca (Archivos, Notas, Habilidades, Memoria) — plus Actividad and Ajustes.
  { path: "/", screen: "Hoy" },
  { path: "/inicio", screen: "Hoy" },
  { path: "/panel", screen: "PanelInicio" }, // Inicio › Panel: the live blocks you pinned
  { path: "/actividad", screen: "Actividad" },
  { path: "/trabajo", screen: "Tareas" },
  { path: "/trabajo/tareas", screen: "Tareas" },
  { path: "/trabajo/rutinas", screen: "RutinasV2" },
  { path: "/trabajo/objetivos", screen: "ObjetivosV2" },
  { path: "/trabajo/objetivos/:id", screen: "ObjetivosV2" },
  { path: "/biblioteca/:tab", screen: "ArchivoV2" },
  { path: "/biblioteca/notas/:slug", screen: "ArchivoV2" }, // one note of «Notas» (slug, title or an old name)
  // Colmena 2.0 addresses, still valid.
  { path: "/encargo/:id", screen: "Encargo" },
  { path: "/ordenador/:id", screen: "OrdenadorV2" },
  { path: "/debate/:id", screen: "DebateV2" },
  { path: "/revisar/:id", screen: "Revisar" },
  // «Chats» is no longer a place: its address opens the last conversation (src/screens/Chats.jsx).
  { path: "/conversaciones", screen: "Chats" },
  { path: "/chats", screen: "Chats" },
  { path: "/despues", screen: "Despues" }, // saved messages and what is planned (server/room-plus.mjs)
  { path: "/codigo", screen: "CodigoV2" },
  { path: "/codigo/comparar/:group", screen: "CodigoV2" },
  { path: "/codigo/compartida/:shared", screen: "CodigoV2" },
  { path: "/codigo/traspaso/:handoff", screen: "CodigoV2" },
  { path: "/codigo/:task", screen: "CodigoV2" },
  { path: "/colmena", screen: "ColmenaV2" },
  { path: "/colmena/nuevo", screen: "ColmenaV2" },
  { path: "/colmena/:bot", screen: "ColmenaV2" },
  { path: "/rutinas", screen: "RutinasV2" },
  { path: "/archivo", screen: "ArchivoV2" },
  { path: "/bienvenida", screen: "BienvenidaV2" },
  // A request of v1 opens in Revisar.
  { path: "/bandeja", screen: "Bandeja" }, // one list of what is for you (server/inbox.mjs)
  { path: "/bandeja/:id/editar", screen: "Revisar" },
  { path: "/chat/:bot", screen: "Conversacion" },
  { path: "/sala/:id", screen: "Room" }, // every room, private or with people (docs/CONTRACT.md §18)
  { path: "/con/:id", screen: "PeopleChat" }, // a direct conversation with a person; a group opens as its room (/sala/:id)
  // Hosted team messaging (src/chat/, docs/CLOUD.md › Phase 2): channels, search, people, admin.
  { path: "/canales", screen: "Canales" },
  { path: "/canal/:id", screen: "Canal" },
  { path: "/buscar", screen: "Buscar" },
  { path: "/personas", screen: "Personas" },
  { path: "/admin", screen: "AdminEmpresa" },
  { path: "/admin/:tab", screen: "AdminEmpresa" },
  { path: "/personas/como-funciona", screen: "PeopleHelp" },
  { path: "/sala/:id/directo", screen: "Room" },
  { path: "/sala/:id/debate", screen: "DebateV2" },
  { path: "/misiones", screen: "Tareas" }, // the old list of tasks: now Trabajo
  { path: "/misiones/:id", screen: "Encargo" },
  { path: "/objetivos", screen: "ObjetivosV2" },
  { path: "/objetivos/:id", screen: "ObjetivosV2" },
  { path: "/automatizaciones", screen: "RutinasV2" }, // the old list of rules: now Trabajo › Rutinas (?id= opens one)
  { path: "/automatizaciones/disparadores", screen: "RutinasV2" },
  { path: "/equipo", screen: "ColmenaV2" },
  { path: "/equipo/nuevo", screen: "ColmenaV2" },
  { path: "/equipo/nuevo/ajusta", screen: "ColmenaV2" },
  { path: "/equipo/:bot", screen: "ColmenaV2" },
  { path: "/biblioteca", screen: "ArchivoV2" },
  { path: "/ajustes", screen: "AjustesV2" },
  { path: "/ajustes/permisos", screen: "Ajustes" },
  { path: "/ajustes/ia", screen: "AjustesIAV2" },
  { path: "/ajustes/conexiones", screen: "Connections" },
  // Sections (/ajustes/avisos…) and the detail pages that live below one (ordenador, personas, seguridad).
  { path: "/ajustes/:section", screen: "AjustesV2" },
  { path: "/permisos/:id", screen: "Permissions" },
  { path: "/rapida", screen: "QuickAsk" },
  { path: "/_design", screen: "DesignGallery" },
  { path: "/_design/:name", screen: "DesignGallery" },
];

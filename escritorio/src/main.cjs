// Konpify para escritorio: una ventana segura que abre el panel alojado (konpify.vercel.app).
// El panel, el inicio de sesión (Clerk) y los datos viven en el servidor; aquí no se guarda nada
// de la tienda. Lo propio de la app: ventana, menús, enlaces externos, sin conexión y actualizaciones.
const { app, BrowserWindow, Menu, shell, session, dialog } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { prepararActualizaciones, buscarActualizaciones } = require("./actualizaciones.cjs");

const URL_PANEL = (!app.isPackaged && process.env.KONPIFY_URL) || "https://konpify.vercel.app";
const ORIGEN_PANEL = new URL(URL_PANEL).origin;

// Hosts que pueden abrirse dentro de la ventana: el panel y el inicio de sesión (Clerk y Google).
// Todo lo demás se abre en el navegador del sistema.
function permitidoDentro(url) {
  let u;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.origin === ORIGEN_PANEL) return true;
  if (u.protocol !== "https:") return false;
  return (
    u.hostname.endsWith(".clerk.accounts.dev") ||
    u.hostname.endsWith(".accounts.dev") ||
    u.hostname === "accounts.google.com" ||
    /^(clerk|accounts)\./.test(u.hostname)
  );
}

function abrirFuera(url) {
  try {
    const u = new URL(url);
    if (u.protocol === "https:" || u.protocol === "http:" || u.protocol === "mailto:") shell.openExternal(u.toString());
  } catch {
    /* URL no válida: se ignora */
  }
}

// Tamaño y posición de la ventana entre sesiones.
const archivoEstado = () => path.join(app.getPath("userData"), "ventana.json");
function leerEstado() {
  try {
    return JSON.parse(fs.readFileSync(archivoEstado(), "utf8"));
  } catch {
    return { width: 1320, height: 860 };
  }
}
function guardarEstado(ventana) {
  if (ventana.isDestroyed() || ventana.isMinimized()) return;
  const datos = { ...ventana.getNormalBounds(), maximizada: ventana.isMaximized() };
  try {
    fs.writeFileSync(archivoEstado(), JSON.stringify(datos));
  } catch {
    /* sin permisos de escritura: no pasa nada */
  }
}

let ventana = null;

function crearVentana() {
  const estado = leerEstado();
  ventana = new BrowserWindow({
    width: estado.width,
    height: estado.height,
    x: estado.x,
    y: estado.y,
    minWidth: 960,
    minHeight: 640,
    title: "Konpify",
    backgroundColor: "#111111",
    show: false,
    autoHideMenuBar: process.platform !== "darwin",
    webPreferences: {
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      webSecurity: true,
      spellcheck: true,
    },
  });
  if (estado.maximizada) ventana.maximize();
  ventana.once("ready-to-show", () => ventana.show());
  for (const ev of ["resize", "move", "close"]) ventana.on(ev, () => guardarEstado(ventana));

  const wc = ventana.webContents;
  // Enlaces que abren ventanas nuevas (target=_blank): los del panel en la misma ventana, el resto fuera.
  wc.setWindowOpenHandler(({ url }) => {
    if (new URL(url).origin === ORIGEN_PANEL) wc.loadURL(url);
    else abrirFuera(url);
    return { action: "deny" };
  });
  const vigilar = (evento, url) => {
    if (!permitidoDentro(url)) {
      evento.preventDefault();
      abrirFuera(url);
    }
  };
  wc.on("will-navigate", vigilar);
  wc.on("will-redirect", vigilar);

  // Sin conexión: página propia con «Reintentar».
  wc.on("did-fail-load", (_e, codigo, _desc, url, principal) => {
    if (!principal || codigo === -3) return; // -3 = navegación cancelada (normal)
    wc.loadFile(path.join(__dirname, "sin-conexion.html"), { query: { volver: url.startsWith(ORIGEN_PANEL) ? url : URL_PANEL } });
  });

  wc.loadURL(URL_PANEL);
}

function crearMenu() {
  const esMac = process.platform === "darwin";
  const plantilla = [
    ...(esMac
      ? [
          {
            label: "Konpify",
            submenu: [
              { role: "about", label: "Acerca de Konpify" },
              { label: "Buscar actualizaciones…", click: () => buscarActualizaciones(true) },
              { type: "separator" },
              { role: "hide", label: "Ocultar Konpify" },
              { role: "hideOthers", label: "Ocultar otras" },
              { role: "unhide", label: "Mostrar todo" },
              { type: "separator" },
              { role: "quit", label: "Salir de Konpify" },
            ],
          },
        ]
      : [{ label: "Archivo", submenu: [{ label: "Buscar actualizaciones…", click: () => buscarActualizaciones(true) }, { type: "separator" }, { role: "quit", label: "Salir" }] }]),
    {
      label: "Edición",
      submenu: [
        { role: "undo", label: "Deshacer" },
        { role: "redo", label: "Rehacer" },
        { type: "separator" },
        { role: "cut", label: "Cortar" },
        { role: "copy", label: "Copiar" },
        { role: "paste", label: "Pegar" },
        { role: "selectAll", label: "Seleccionar todo" },
      ],
    },
    {
      label: "Ver",
      submenu: [
        { role: "reload", label: "Recargar" },
        { label: "Ir al inicio", accelerator: "CmdOrCtrl+Shift+H", click: () => ventana?.webContents.loadURL(URL_PANEL) },
        { type: "separator" },
        { role: "resetZoom", label: "Tamaño real" },
        { role: "zoomIn", label: "Ampliar" },
        { role: "zoomOut", label: "Reducir" },
        { type: "separator" },
        { role: "togglefullscreen", label: "Pantalla completa" },
        ...(app.isPackaged ? [] : [{ role: "toggleDevTools", label: "Herramientas de desarrollo" }]),
      ],
    },
    {
      label: "Ventana",
      submenu: [{ role: "minimize", label: "Minimizar" }, { role: "zoom", label: "Zoom" }, ...(esMac ? [{ role: "front", label: "Traer todo al frente" }] : [{ role: "close", label: "Cerrar" }])],
    },
    { label: "Ayuda", submenu: [{ label: "Abrir Konpify en el navegador", click: () => abrirFuera(URL_PANEL) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(plantilla));
}

// Una sola instancia: si se abre otra, se enfoca la que ya está.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (!ventana) return;
    if (ventana.isMinimized()) ventana.restore();
    ventana.focus();
  });

  app.whenReady().then(() => {
    // Agente de usuario de Chrome sin «Electron/…»: Google rechaza el inicio de sesión desde
    // navegadores integrados que se identifican como tales.
    const ua = session.defaultSession.getUserAgent().replace(/\s(Electron|konpify-escritorio|Konpify)\/\S+/gi, "");
    session.defaultSession.setUserAgent(ua);
    // El panel no necesita cámara, micrófono, ubicación ni notificaciones: se deniega todo salvo copiar.
    session.defaultSession.setPermissionRequestHandler((_wc, permiso, responder) => responder(permiso === "clipboard-sanitized-write"));

    app.setAboutPanelOptions({ applicationName: "Konpify", applicationVersion: app.getVersion(), copyright: "© Konverso" });
    crearMenu();
    crearVentana();
    prepararActualizaciones(() => ventana, dialog);

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) crearVentana();
    });
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

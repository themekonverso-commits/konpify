// Konpify para escritorio: una ventana segura que abre el panel alojado (konpify.vercel.app).
// El panel, el inicio de sesión (Clerk) y los datos viven en el servidor; aquí no se guarda nada
// de la tienda. Lo propio de la app: ventana, menús, enlaces externos, sin conexión, actualizaciones
// y los avisos de pedidos (notificación nativa, contador en el icono y seguir abierta al cerrar).
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, Notification, Tray, nativeImage } = require("electron");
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
let bandeja = null;
let saliendo = false;
const RECURSOS = path.join(__dirname, "recursos");

// La ventana se oculta al cerrarla para seguir avisando de pedidos; «Salir» la cierra de verdad.
function mostrarVentana() {
  if (!ventana || ventana.isDestroyed()) return crearVentana();
  if (ventana.isMinimized()) ventana.restore();
  ventana.show();
  ventana.focus();
}

function avisarQueSigueAbierta() {
  const archivo = path.join(app.getPath("userData"), "aviso-segundo-plano");
  if (fs.existsSync(archivo) || !Notification.isSupported()) return;
  try {
    fs.writeFileSync(archivo, "1");
  } catch {
    /* sin permisos: se volverá a avisar, no pasa nada */
  }
  new Notification({
    title: "Konpify sigue abierto",
    body:
      process.platform === "darwin"
        ? "Te seguirá avisando de los pedidos. Para cerrarlo del todo: Konpify › Salir (⌘Q)."
        : "Te seguirá avisando de los pedidos. Lo tienes junto al reloj; para cerrarlo del todo: clic derecho › Salir.",
    icon: path.join(RECURSOS, "icono.png"),
  }).show();
}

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
      preload: path.join(__dirname, "preload.cjs"),
      // Los avisos de pedidos tienen que llegar al instante con la ventana oculta o minimizada,
      // y el sonido tiene que poder sonar sin un clic previo en la página.
      backgroundThrottling: false,
      autoplayPolicy: "no-user-gesture-required",
    },
  });
  if (estado.maximizada) ventana.maximize();
  ventana.once("ready-to-show", () => ventana.show());
  for (const ev of ["resize", "move", "close"]) ventana.on(ev, () => guardarEstado(ventana));
  ventana.on("close", (e) => {
    if (saliendo) return;
    e.preventDefault();
    ventana.hide();
    avisarQueSigueAbierta();
  });
  ventana.on("focus", () => ventana.flashFrame(false));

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

// Avisos de pedidos (desde el panel, por el preload) ------------------------------------------
const notificaciones = new Set(); // se guardan para que el recolector no se lleve el «click»
const RUTA_AVISO = /^\/pedidos(\/[0-9a-f-]{36})?$/;

function delPanel(evento) {
  try {
    return new URL(evento.senderFrame?.url ?? "").origin === ORIGEN_PANEL;
  } catch {
    return false;
  }
}

function prepararAvisos() {
  if (process.platform === "win32") app.setAppUserModelId("com.konverso.konpify");

  ipcMain.on("konpify:notificar", (evento, aviso) => {
    if (!delPanel(evento) || !Notification.isSupported() || typeof aviso !== "object" || aviso === null) return;
    const titulo = String(aviso.titulo ?? "").slice(0, 120);
    const cuerpo = String(aviso.cuerpo ?? "").slice(0, 400);
    const ruta = RUTA_AVISO.test(String(aviso.ruta)) ? String(aviso.ruta) : "/pedidos";
    if (!titulo) return;
    // Sin sonido del sistema: suena el del panel.
    const n = new Notification({ title: titulo, body: cuerpo, silent: true, icon: path.join(RECURSOS, "icono.png") });
    notificaciones.add(n);
    const soltar = () => notificaciones.delete(n);
    n.on("click", () => {
      soltar();
      mostrarVentana();
      ventana?.webContents.loadURL(ORIGEN_PANEL + ruta);
    });
    n.on("close", soltar);
    n.show();
    if (ventana && !ventana.isFocused()) ventana.flashFrame(true);
  });

  ipcMain.on("konpify:contador", (evento, valor) => {
    if (!delPanel(evento)) return;
    const n = Math.max(0, Math.min(999, Math.floor(Number(valor) || 0)));
    if (process.platform === "win32") {
      ventana?.setOverlayIcon(n > 0 ? nativeImage.createFromPath(path.join(RECURSOS, "punto.png")) : null, n > 0 ? `${n} pedidos nuevos` : "");
      bandeja?.setToolTip(n > 0 ? `Konpify · ${n} pedidos nuevos` : "Konpify");
    } else {
      app.setBadgeCount(n);
    }
  });
}

// Icono junto al reloj (Windows y Linux): la app sigue ahí al cerrar la ventana.
function crearBandeja() {
  if (process.platform === "darwin") return; // en Mac se queda en el Dock
  bandeja = new Tray(nativeImage.createFromPath(path.join(RECURSOS, "bandeja.png")));
  bandeja.setToolTip("Konpify");
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: "Abrir Konpify", click: mostrarVentana },
      { label: "Ver pedidos", click: () => (mostrarVentana(), ventana?.webContents.loadURL(`${ORIGEN_PANEL}/pedidos`)) },
      { type: "separator" },
      { label: "Salir", click: () => app.quit() },
    ]),
  );
  bandeja.on("click", mostrarVentana);
}

function abrirAlIniciar() {
  return app.getLoginItemSettings().openAtLogin;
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
              { label: "Abrir al iniciar el Mac", type: "checkbox", checked: abrirAlIniciar(), click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
              { type: "separator" },
              { role: "hide", label: "Ocultar Konpify" },
              { role: "hideOthers", label: "Ocultar otras" },
              { role: "unhide", label: "Mostrar todo" },
              { type: "separator" },
              { role: "quit", label: "Salir de Konpify" },
            ],
          },
        ]
      : [
          {
            label: "Archivo",
            submenu: [
              { label: "Buscar actualizaciones…", click: () => buscarActualizaciones(true) },
              { label: "Abrir al iniciar Windows", type: "checkbox", checked: abrirAlIniciar(), click: (i) => app.setLoginItemSettings({ openAtLogin: i.checked }) },
              { type: "separator" },
              { role: "quit", label: "Salir" },
            ],
          },
        ]),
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
      submenu: [
        { role: "minimize", label: "Minimizar" },
        { role: "zoom", label: "Zoom" },
        { role: "close", label: esMac ? "Cerrar ventana" : "Cerrar" },
        ...(esMac ? [{ type: "separator" }, { role: "front", label: "Traer todo al frente" }] : []),
      ],
    },
    { label: "Ayuda", submenu: [{ label: "Abrir Konpify en el navegador", click: () => abrirFuera(URL_PANEL) }] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(plantilla));
}

// Una sola instancia: si se abre otra, se enfoca la que ya está.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", mostrarVentana);
  app.on("before-quit", () => {
    saliendo = true;
  });

  app.whenReady().then(() => {
    // Agente de usuario de Chrome sin «Electron/…»: Google rechaza el inicio de sesión desde
    // navegadores integrados que se identifican como tales.
    const ua = session.defaultSession.getUserAgent().replace(/\s(Electron|konpify-escritorio|Konpify)\/\S+/gi, "");
    session.defaultSession.setUserAgent(ua);
    // El panel no necesita cámara, micrófono ni ubicación: se deniega todo salvo copiar. Las
    // notificaciones de pedidos son nativas (proceso principal), no las del navegador.
    session.defaultSession.setPermissionRequestHandler((_wc, permiso, responder) => responder(permiso === "clipboard-sanitized-write"));

    app.setAboutPanelOptions({ applicationName: "Konpify", applicationVersion: app.getVersion(), copyright: "© Konverso" });
    crearMenu();
    prepararAvisos();
    crearVentana();
    crearBandeja();
    prepararActualizaciones(() => ventana, dialog);

    // Mac: clic en el icono del Dock con la ventana oculta.
    app.on("activate", mostrarVentana);
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

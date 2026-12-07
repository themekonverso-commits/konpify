// Konpify para escritorio: una ventana segura que abre el panel alojado (konpify.vercel.app).
// El panel, el inicio de sesión (Clerk) y los datos viven en el servidor; aquí no se guarda nada
// de la tienda. Lo propio de la app: ventana, menús, enlaces externos, sin conexión, actualizaciones
// y los avisos de pedidos (notificación nativa, contador en el icono y seguir abierta al cerrar).
const { app, BrowserWindow, Menu, shell, session, dialog, ipcMain, Notification, Tray, nativeImage } = require("electron");
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { prepararActualizaciones, buscarActualizaciones } = require("./actualizaciones.cjs");

const URL_PANEL = (!app.isPackaged && process.env.KONPIFY_URL) || "https://konpify.vercel.app";
const ORIGEN_PANEL = new URL(URL_PANEL).origin;
const PROTOCOLO = "konpify";

// Hosts que pueden abrirse dentro de la ventana: el panel y el inicio de sesión de Clerk. Google
// no: no deja iniciar sesión en navegadores integrados, así que se hace en el del sistema.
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
    if (esInicioGoogle(url)) {
      // «Continuar con Google» de Clerk: se hace en el navegador del sistema.
      evento.preventDefault();
      iniciarAccesoNavegador();
      // Clerk se queda «cargando» con la navegación cortada: se recarga la pantalla de acceso limpia.
      const actual = (() => {
        try {
          return new URL(wc.getURL()).pathname;
        } catch {
          return "/acceso";
        }
      })();
      wc.loadURL(`${ORIGEN_PANEL}${actual.startsWith("/registro") ? "/registro" : "/acceso"}?navegador=abierto`);
      return;
    }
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

// Inicio de sesión en el navegador del sistema ---------------------------------------------
// Patrón PKCE: la app guarda un secreto (verificador) y manda al navegador solo su SHA-256. Tras
// iniciar sesión, el navegador abre konpify://acceso?codigo=…, y la ventana canjea el código con el
// secreto (/acceso/escritorio/canjear). Quien intercepte el enlace no tiene el secreto.
let accesoPendiente = null; // { verificador, creado }
const VIGENCIA_ACCESO_MS = 15 * 60 * 1000;
const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;

function esInicioGoogle(url) {
  try {
    return new URL(url).hostname === "accounts.google.com";
  } catch {
    return false;
  }
}

function iniciarAccesoNavegador() {
  const verificador = crypto.randomBytes(32).toString("base64url");
  const reto = crypto.createHash("sha256").update(verificador).digest("base64url");
  accesoPendiente = { verificador, creado: Date.now() };
  shell.openExternal(`${ORIGEN_PANEL}/acceso/escritorio?reto=${reto}`);
}

function abrirEnlaceApp(enlace) {
  let u;
  try {
    u = new URL(enlace);
  } catch {
    return;
  }
  if (u.protocol !== `${PROTOCOLO}:`) return;
  mostrarVentana();
  if (u.hostname !== "acceso") return;
  const codigo = u.searchParams.get("codigo") ?? "";
  const pendiente = accesoPendiente;
  accesoPendiente = null;
  if (!FORMATO_TOKEN.test(codigo) || !pendiente || Date.now() - pendiente.creado > VIGENCIA_ACCESO_MS) {
    dialog.showMessageBox({
      type: "info",
      message: "Vuelve a iniciar sesión desde la app",
      detail: "Este enlace no corresponde a un inicio de sesión abierto en esta app o ha caducado. Pulsa «Iniciar sesión en el navegador» otra vez.",
    });
    return;
  }
  ventana?.webContents.loadURL(`${ORIGEN_PANEL}/acceso/escritorio/canjear#codigo=${codigo}&verificador=${pendiente.verificador}`);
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

  ipcMain.on("konpify:acceso-navegador", (evento) => {
    if (delPanel(evento)) iniciarAccesoNavegador();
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

// Enlaces konpify:// (vuelta del inicio de sesión en el navegador). En desarrollo se registra el
// Electron de node_modules con la ruta del proyecto.
if (app.isPackaged) app.setAsDefaultProtocolClient(PROTOCOLO);
else app.setAsDefaultProtocolClient(PROTOCOLO, process.execPath, [path.resolve(process.argv[1] ?? ".")]);

let enlacePendiente = null;
const enlaceDeArgs = (args) => args.find((a) => typeof a === "string" && a.startsWith(`${PROTOCOLO}://`)) ?? null;
// Mac: llega por open-url (también con la app cerrada, antes de estar lista).
app.on("open-url", (evento, enlace) => {
  evento.preventDefault();
  if (app.isReady()) abrirEnlaceApp(enlace);
  else enlacePendiente = enlace;
});

// Una sola instancia: si se abre otra, se enfoca la que ya está (en Windows trae el enlace en argv).
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on("second-instance", (_evento, args) => {
    const enlace = enlaceDeArgs(args);
    if (enlace) abrirEnlaceApp(enlace);
    else mostrarVentana();
  });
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

    // La app se abrió con un enlace konpify:// (Windows: en argv; Mac: open-url antes de estar lista).
    const inicial = enlacePendiente ?? enlaceDeArgs(process.argv);
    enlacePendiente = null;
    if (inicial) abrirEnlaceApp(inicial);
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });
}

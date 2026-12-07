// Actualizaciones desde GitHub Releases del repositorio público konpify (etiquetas escritorio-vX.Y.Z).
//  * Windows: se descargan solas y se instalan al reiniciar (pregunta antes).
//  * Mac: sin firma de Apple (Developer ID) macOS no deja instalar la actualización en segundo
//    plano, así que se avisa y se abre la página de descarga. Con firma, basta con poner
//    MAC_FIRMADA = true y se comporta como en Windows.
const { app, shell } = require("electron");
const { autoUpdater } = require("electron-updater");

const MAC_FIRMADA = false;
const PAGINA_DESCARGAS = "https://github.com/themekonverso-commits/konpify/releases/latest";
const CADA = 6 * 60 * 60 * 1000;

let manual = false;
let obtenerVentana = () => null;
let dialogo = null;

function instalacionSilenciosa() {
  return process.platform !== "darwin" || MAC_FIRMADA;
}

function avisar(opciones) {
  const v = obtenerVentana();
  return v && !v.isDestroyed() ? dialogo.showMessageBox(v, opciones) : dialogo.showMessageBox(opciones);
}

function prepararActualizaciones(ventana, dialog) {
  obtenerVentana = ventana;
  dialogo = dialog;
  if (!app.isPackaged) return; // en desarrollo no hay nada que actualizar
  autoUpdater.autoDownload = instalacionSilenciosa();
  autoUpdater.autoInstallOnAppQuit = instalacionSilenciosa();

  autoUpdater.on("update-available", async (info) => {
    if (instalacionSilenciosa()) return; // se descarga sola; se pregunta al terminar
    const { response } = await avisar({
      type: "info",
      buttons: ["Descargar", "Más tarde"],
      defaultId: 0,
      cancelId: 1,
      message: `Hay una versión nueva de Konpify (${info.version})`,
      detail: `Tienes la ${app.getVersion()}. Descárgala e instálala encima de la actual: tus datos están en la nube y no se pierden.`,
    });
    if (response === 0) shell.openExternal(PAGINA_DESCARGAS);
  });

  autoUpdater.on("update-downloaded", async (info) => {
    const { response } = await avisar({
      type: "info",
      buttons: ["Reiniciar ahora", "Al cerrar"],
      defaultId: 0,
      cancelId: 1,
      message: `Konpify ${info.version} está lista`,
      detail: "Se instalará al reiniciar la aplicación.",
    });
    if (response === 0) autoUpdater.quitAndInstall();
  });

  autoUpdater.on("update-not-available", () => {
    if (manual) avisar({ type: "info", message: "Tienes la última versión", detail: `Konpify ${app.getVersion()}` });
    manual = false;
  });

  autoUpdater.on("error", (error) => {
    if (manual) avisar({ type: "warning", message: "No se pudo buscar actualizaciones", detail: "Comprueba la conexión e inténtalo más tarde." });
    manual = false;
    console.error("[actualizaciones]", error?.message ?? error);
  });

  buscarActualizaciones(false);
  setInterval(() => buscarActualizaciones(false), CADA);
}

function buscarActualizaciones(desdeMenu) {
  if (!app.isPackaged) {
    if (desdeMenu) avisar({ type: "info", message: "En desarrollo no se buscan actualizaciones." });
    return;
  }
  manual = desdeMenu;
  autoUpdater.checkForUpdates().catch(() => {});
}

module.exports = { prepararActualizaciones, buscarActualizaciones };

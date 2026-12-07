// Puente mínimo entre el panel y la app: tres funciones, sin acceso a Node ni a archivos.
// El proceso principal comprueba que la llamada viene del panel y valida cada dato.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("konpifyEscritorio", {
  /** Notificación nativa de pedido nuevo. Al pulsarla, la app se muestra y abre `ruta`. */
  notificar: (aviso) => ipcRenderer.send("konpify:notificar", aviso),
  /** Pedidos nuevos sin mirar: número en el icono del Dock (Mac) o marca en la barra de tareas (Windows). */
  contador: (n) => ipcRenderer.send("konpify:contador", n),
  /** Inicio de sesión en el navegador del sistema (Google no deja hacerlo dentro de la app). */
  iniciarSesionEnNavegador: () => ipcRenderer.send("konpify:acceso-navegador"),
});

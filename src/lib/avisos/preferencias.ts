/**
 * Avisos de pedidos nuevos (sonido y notificación). Las preferencias son de este dispositivo
 * (localStorage): cada ordenador decide si suena y a qué volumen. El sonido es de la tienda: el
 * MP3 que suba el dueño o, si no, el de Konpify.
 */

export type PreferenciasAvisos = {
  /** Suena al entrar un pedido. */
  sonido: boolean;
  /** 0–1. */
  volumen: number;
  /** Notificación del sistema (Mac, Windows o el navegador). */
  notificaciones: boolean;
  /** Avisar también de los pedidos de prueba (Stripe en modo prueba). */
  prueba: boolean;
};

export const PREFERENCIAS_POR_DEFECTO: PreferenciasAvisos = { sonido: true, volumen: 0.8, notificaciones: true, prueba: true };

/** Sonido de Konpify, para las tiendas que no han subido el suyo. */
export const RUTA_SONIDO = "/sonidos/pedido.mp3";
export const EVENTO_AVISOS = "konpify:avisos";
const CLAVE_PREFERENCIAS = "konpify:avisos";
const CLAVE_PENDIENTES = "konpify:avisos-pendientes";
export const CLAVE_PERMISO_DESCARTADO = "konpify:avisos-permiso-descartado";

export function leerPreferencias(): PreferenciasAvisos {
  try {
    const p = { ...PREFERENCIAS_POR_DEFECTO, ...JSON.parse(localStorage.getItem(CLAVE_PREFERENCIAS) ?? "{}") } as PreferenciasAvisos;
    return { ...p, volumen: Math.min(1, Math.max(0, Number(p.volumen) || 0)) };
  } catch {
    return PREFERENCIAS_POR_DEFECTO;
  }
}

export function guardarPreferencias(p: PreferenciasAvisos) {
  localStorage.setItem(CLAVE_PREFERENCIAS, JSON.stringify(p));
  window.dispatchEvent(new Event(EVENTO_AVISOS));
}

/** Pedidos nuevos que aún no se han mirado (contador del icono y de la pestaña). */
export function leerPendientes(): number {
  const n = Number(localStorage.getItem(CLAVE_PENDIENTES));
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

export function guardarPendientes(n: number) {
  localStorage.setItem(CLAVE_PENDIENTES, String(Math.max(0, Math.floor(n))));
  window.dispatchEvent(new Event(EVENTO_AVISOS));
}

/** Puente con la app de escritorio (preload de Electron). Null en el navegador. */
export type PuenteEscritorio = {
  notificar(aviso: { titulo: string; cuerpo: string; ruta: string }): void;
  contador(n: number): void;
};

export function puenteEscritorio(): PuenteEscritorio | null {
  if (typeof window === "undefined") return null;
  return (window as unknown as { konpifyEscritorio?: PuenteEscritorio }).konpifyEscritorio ?? null;
}

let audio: HTMLAudioElement | null = null;
/** Huella del MP3 propio de la tienda activa; null = el de Konpify; undefined = aún no se sabe. */
let sonidoTienda: string | null | undefined;

/** URL del sonido: el MP3 propio de la tienda (por su huella, para que la caché no sirva uno viejo) o el de Konpify. */
export function rutaSonido(huella: string | null | undefined): string {
  if (huella === undefined) return "/api/panel/sonido";
  return huella ? `/api/panel/sonido?v=${huella}` : RUTA_SONIDO;
}

/** Fija el sonido de la tienda (lo dicen /api/panel/avisos y Configuración › Notificaciones). */
export function usarSonidoDeTienda(huella: string | null) {
  sonidoTienda = huella;
}

/** Reproduce el sonido del pedido, entero. false si el navegador no lo deja (falta un clic en la página). */
export async function reproducirSonido(volumen: number): Promise<boolean> {
  try {
    const ruta = rutaSonido(sonidoTienda);
    if (!audio || audio.dataset.ruta !== ruta) {
      audio?.pause();
      audio = new Audio(ruta);
      audio.dataset.ruta = ruta;
    }
    audio.volume = Math.min(1, Math.max(0, volumen));
    audio.currentTime = 0;
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

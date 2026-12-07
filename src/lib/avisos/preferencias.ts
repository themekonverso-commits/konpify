/**
 * Avisos de pedidos nuevos (sonido y notificación). Las preferencias son de este dispositivo
 * (localStorage): cada ordenador decide si suena y a qué volumen. Sin dependencias de servidor.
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

/** Reproduce el sonido del pedido. false si el navegador no lo deja (falta un clic en la página). */
export async function reproducirSonido(volumen: number): Promise<boolean> {
  try {
    audio ??= new Audio(RUTA_SONIDO);
    audio.volume = Math.min(1, Math.max(0, volumen));
    audio.currentTime = 0;
    await audio.play();
    return true;
  } catch {
    return false;
  }
}

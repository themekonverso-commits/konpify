"use client";

import { useEffect, useSyncExternalStore } from "react";

/**
 * Número de pedidos por preparar del menú. Un solo almacén para toda la página (el menú de
 * escritorio y el del móvil leen el mismo valor) y una sola consulta a la vez.
 * Se vuelve a pedir: cada 15 s con la pestaña visible, al volver a ella, al cambiar de página,
 * al entrar un pedido nuevo (aviso de pedidos) y tras preparar, cancelar o archivar desde el panel.
 */
export const EVENTO_PEDIDOS_CAMBIADOS = "konpify:pedidos-cambiados";
const INTERVALO = 15_000;

let valor: number | null = null;
let enCurso: Promise<void> | null = null;
const oyentes = new Set<() => void>();

function avisar() {
  for (const o of oyentes) o();
}

export function actualizarContadorPedidos() {
  if (enCurso) return enCurso;
  enCurso = (async () => {
    try {
      const r = await fetch("/api/panel/pedidos/sin-preparar", { cache: "no-store" });
      if (!r.ok) return;
      const { n } = (await r.json()) as { n: number };
      if (typeof n === "number" && n !== valor) {
        valor = n;
        avisar();
      }
    } catch {
      // Sin conexión: se queda el último número conocido.
    } finally {
      enCurso = null;
    }
  })();
  return enCurso;
}

/** Llamar tras preparar, cancelar o archivar pedidos para que el número cambie al momento. */
export function avisarCambioPedidos() {
  window.dispatchEvent(new Event(EVENTO_PEDIDOS_CAMBIADOS));
}

function suscribir(oyente: () => void) {
  oyentes.add(oyente);
  return () => oyentes.delete(oyente);
}

/** Número actual (null hasta la primera respuesta). `ruta` dispara una consulta al navegar. */
export function useContadorPedidos(ruta: string): number | null {
  const n = useSyncExternalStore(suscribir, () => valor, () => null);

  useEffect(() => {
    void actualizarContadorPedidos();
  }, [ruta]);

  useEffect(() => {
    const revisar = () => {
      if (document.visibilityState === "visible") void actualizarContadorPedidos();
    };
    const id = window.setInterval(revisar, INTERVALO);
    // konpify:avisos: llega un pedido nuevo (o cambia el contador en otra pestaña).
    window.addEventListener("konpify:avisos", revisar);
    window.addEventListener(EVENTO_PEDIDOS_CAMBIADOS, revisar);
    window.addEventListener("storage", revisar);
    document.addEventListener("visibilitychange", revisar);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("konpify:avisos", revisar);
      window.removeEventListener(EVENTO_PEDIDOS_CAMBIADOS, revisar);
      window.removeEventListener("storage", revisar);
      document.removeEventListener("visibilitychange", revisar);
    };
  }, []);

  return n;
}

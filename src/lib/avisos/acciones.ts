"use server";

import { refresh } from "next/cache";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";

/** Tope del MP3 propio (igual que en la base de datos): unos 2 minutos a 128 kbps. */
const MAX_BYTES = 2 * 1024 * 1024;

export type EstadoSonido = { error?: string; ok?: string };

/** Sube el MP3 propio de la tienda activa para los avisos de pedido (solo el dueño). Suena entero. */
export async function subirSonidoPedido(_prev: EstadoSonido, form: FormData): Promise<EstadoSonido> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño de la tienda cambia el sonido de los pedidos." };

  const archivo = form.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elige un archivo MP3." };
  if (!/\.mp3$/i.test(archivo.name) && archivo.type !== "audio/mpeg") return { error: "El archivo tiene que ser un MP3." };
  if (archivo.size > MAX_BYTES) return { error: "El archivo pesa más de 2 MB. Usa uno más corto o con menos calidad." };
  const duracion = Math.round(Number(form.get("duracion_ms")));

  try {
    const datos = Buffer.from(await archivo.arrayBuffer());
    await comoUsuario((tx) => tx`select public.guardar_sonido_pedido(${tienda.id}, ${archivo.name}, ${datos}, ${Number.isFinite(duracion) && duracion > 0 ? duracion : null})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar el sonido.") };
  }
  refresh();
  return { ok: "Sonido guardado. Sonará en todos los ordenadores de tu equipo." };
}

/** Vuelve al sonido de Konpify. */
export async function quitarSonidoPedido(): Promise<EstadoSonido> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño de la tienda cambia el sonido de los pedidos." };
  try {
    await comoUsuario((tx) => tx`select public.quitar_sonido_pedido(${tienda.id})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo quitar el sonido.") };
  }
  refresh();
  return { ok: "Vuelve a sonar el sonido de Konpify." };
}

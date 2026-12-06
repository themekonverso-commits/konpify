"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { borrarWebhook, clienteStripe, prepararConexion } from "./stripe";

export type EstadoPagos = { error?: string; ok?: string; aviso?: string };

/** Conecta la cuenta de Stripe de la tienda activa con la clave pegada (solo el dueño). */
export async function conectarStripe(_prev: EstadoPagos, form: FormData): Promise<EstadoPagos> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño de la tienda conecta los pagos." };
  const clave = String(form.get("clave") ?? "").trim();
  if (!clave) return { error: "Pega la clave de Stripe." };

  let c: Awaited<ReturnType<typeof prepararConexion>>;
  try {
    c = await prepararConexion(clave, tienda.id);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "No se pudo conectar con Stripe." };
  }
  try {
    await comoUsuario((tx) => tx`select public.guardar_proveedor_pago(${tienda.id}, ${c.modo}, ${c.tipo}, ${c.last4}, ${c.claveCifrada},
      ${c.cuenta}, ${c.nombre}, ${c.webhookId}, ${c.webhookCifrado})`);
  } catch (error) {
    // Si no se pudo guardar, el webhook recién creado no debe quedarse huérfano.
    if (c.webhookId) await clienteStripe(clave).webhookEndpoints.del(c.webhookId).catch(() => null);
    return { error: mensajeDeError(error, "No se pudo guardar la conexión.") };
  }
  refresh();
  return {
    ok: `Stripe conectado en modo ${c.modo === "test" ? "prueba" : "real"}.`,
    aviso: c.webhookId
      ? undefined
      : "Sin URL pública (estás en local): no se ha creado el webhook. Los pedidos se crean cuando la tienda consulta el checkout al volver el cliente o con la tarea diaria.",
  };
}

export async function desconectarStripe(): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño de la tienda conecta los pagos." };
  try {
    await borrarWebhook(tienda.id);
    await comoUsuario((tx) => tx`select public.quitar_proveedor_pago(${tienda.id})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo desconectar.") };
  }
  refresh();
  return {};
}

/** Marca como resuelto un pago sin pedido (después de crearlo a mano o reembolsarlo en Stripe). */
export async function resolverCheckout(id: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(id).success) return { error: "Pago no válido." };
  try {
    await comoUsuario((tx) => tx`select public.resolver_checkout(${id})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo marcar como resuelto.") };
  }
  refresh();
  return {};
}

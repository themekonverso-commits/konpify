"use server";

import { randomBytes } from "node:crypto";
import { refresh } from "next/cache";
import { z } from "zod";
import { cifrar } from "@/lib/cifrado";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { urlPermitida } from "./entregar";
import { TEMAS_WEBHOOK } from "./temas";

export type EstadoWebhook = { error?: string; secreto?: string };

const esquema = z.object({
  url: z.url({ error: "Escribe una URL completa (https://…)." }).max(2048),
  temas: z.array(z.enum(TEMAS_WEBHOOK)).min(1, { error: "Elige al menos un tema." }),
});

export async function crearWebhook(_prev: EstadoWebhook, form: FormData): Promise<EstadoWebhook> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño gestiona los webhooks." };
  const datos = esquema.safeParse({ url: String(form.get("url") ?? "").trim(), temas: form.getAll("temas") });
  if (!datos.success) return { error: datos.error.issues[0]?.message };
  if (!urlPermitida(datos.data.url)) return { error: "Esa dirección no está permitida (en producción: solo https y nada de redes internas)." };

  const secreto = `kp_whsec_${randomBytes(24).toString("base64url")}`;
  try {
    await comoUsuario(
      (tx) => tx`insert into public.webhook_endpoints (store_id, url, secret_enc, topics)
        values (${tienda.id}, ${datos.data.url}, ${cifrar(secreto)}, ${datos.data.temas})`,
    );
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo crear el webhook.") };
  }
  refresh();
  return { secreto };
}

export async function cambiarWebhook(id: string, activo: boolean): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Webhook no encontrado." };
  try {
    await comoUsuario((tx) => tx`update public.webhook_endpoints set active = ${activo} where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  refresh();
  return {};
}

export async function eliminarWebhook(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Webhook no encontrado." };
  try {
    await comoUsuario((tx) => tx`delete from public.webhook_endpoints where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  refresh();
  return {};
}

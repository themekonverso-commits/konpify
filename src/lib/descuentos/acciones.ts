"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { esquemaDescuento, type DescuentoEntrada } from "./esquemas";
import { prepararDescuento } from "./preparar";

/** Crea o actualiza un descuento. Devuelve el id para que el editor navegue a él. */
export async function guardarDescuento(entrada: DescuentoEntrada): Promise<{ error?: string; id?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const r = esquemaDescuento.safeParse(entrada);
  if (!r.success) return { error: r.error.issues[0]?.message ?? "Revisa los datos." };
  const { id, datos, objetivos, codigos, clientes } = prepararDescuento(r.data);

  try {
    const [{ id: guardado }] = await comoUsuario(
      (tx) => tx<{ id: string }[]>`
        select public.guardar_descuento(${tienda.id}, ${id}, ${JSON.stringify(datos)}::text::jsonb,
          ${codigos}::text[], ${JSON.stringify(objetivos)}::text::jsonb, ${clientes}::uuid[]) as id`,
    );
    refresh();
    return { id: guardado };
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar el descuento.") };
  }
}

const esquemaAccion = z.object({ ids: z.array(z.uuid()).min(1).max(250), accion: z.enum(["activar", "desactivar", "borrar"]) });

/** Activar, desactivar o borrar varios descuentos a la vez. */
export async function cambiarDescuentos(ids: string[], accion: "activar" | "desactivar" | "borrar"): Promise<{ error?: string; n?: number }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const r = esquemaAccion.safeParse({ ids, accion });
  if (!r.success) return { error: "Selección no válida." };
  try {
    const [{ n }] = await comoUsuario(
      (tx) => tx<{ n: number }[]>`select public.cambiar_descuentos(${tienda.id}, ${r.data.ids}::uuid[], ${r.data.accion}) as n`,
    );
    refresh();
    return { n };
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo aplicar la acción.") };
  }
}

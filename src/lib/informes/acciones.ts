"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { esquemaConsulta } from "./motor";
import { predefinido } from "./predefinidos";
import { consultaDe, esquemaEstado } from "./vista";

/**
 * Acciones de los informes (fase D). Todo como el usuario de la sesión: RLS y las funciones de
 * Postgres deciden. La definición de un informe se valida contra el registro cerrado antes de
 * guardarla, así que en la base de datos nunca entra un informe que el motor no sepa ejecutar.
 */

export type Respuesta = { ok: true; id?: string } | { ok: false; error: string };

const uuid = z.uuid();
const nombre = z.string().trim().min(1, { error: "Ponle un nombre." }).max(120, { error: "Como mucho 120 caracteres." });

/** Una clave de informe válida: un predefinido o el id de uno guardado. */
const esClave = (clave: string) => predefinido(clave) !== null || uuid.safeParse(clave).success;

export async function guardarInforme(entrada: { id?: string; nombre: string; descripcion?: string; estado: unknown }): Promise<Respuesta> {
  const tienda = await tiendaActiva();
  if (!tienda) return { ok: false, error: "Primero crea una tienda." };
  const n = nombre.safeParse(entrada.nombre);
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  const e = esquemaEstado.safeParse(entrada.estado);
  if (!e.success) return { ok: false, error: "El informe no es válido." };
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: tienda.timezone });
  const c = esquemaConsulta.safeParse(consultaDe(e.data, hoy));
  if (!c.success) return { ok: false, error: c.error.issues[0]?.message ?? "El informe no es válido." };
  if (entrada.id && !uuid.safeParse(entrada.id).success) return { ok: false, error: "Informe no encontrado." };
  const descripcion = (entrada.descripcion ?? "").trim().slice(0, 500);
  const definicion = JSON.stringify(e.data);

  try {
    const id = await comoUsuario(async (tx) => {
      if (entrada.id) {
        const r = await tx<{ id: string }[]>`
          update public.saved_reports set name = ${n.data}, description = ${descripcion}, definition = ${definicion}::text::jsonb
          where id = ${entrada.id} and store_id = ${tienda.id} returning id`;
        return r[0]?.id ?? null;
      }
      const [r] = await tx<{ id: string }[]>`
        insert into public.saved_reports (store_id, name, description, definition)
        values (${tienda.id}, ${n.data}, ${descripcion}, ${definicion}::text::jsonb) returning id`;
      return r.id;
    });
    if (!id) return { ok: false, error: "Informe no encontrado." };
    return { ok: true, id };
  } catch (error) {
    return { ok: false, error: mensajeDeError(error, "No se pudo guardar el informe.") };
  }
}

export async function renombrarInforme(id: string, nuevo: string): Promise<Respuesta> {
  const tienda = await tiendaActiva();
  if (!tienda) return { ok: false, error: "Primero crea una tienda." };
  const n = nombre.safeParse(nuevo);
  if (!n.success) return { ok: false, error: n.error.issues[0].message };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Informe no encontrado." };
  const r = await comoUsuario((tx) => tx`update public.saved_reports set name = ${n.data} where id = ${id} and store_id = ${tienda.id} returning id`);
  if (r.length === 0) return { ok: false, error: "Informe no encontrado." };
  refresh();
  return { ok: true, id };
}

export async function eliminarInforme(id: string): Promise<Respuesta> {
  const tienda = await tiendaActiva();
  if (!tienda) return { ok: false, error: "Primero crea una tienda." };
  if (!uuid.safeParse(id).success) return { ok: false, error: "Informe no encontrado." };
  const r = await comoUsuario((tx) => tx`delete from public.saved_reports where id = ${id} and store_id = ${tienda.id} returning id`);
  if (r.length === 0) return { ok: false, error: "Informe no encontrado." };
  return { ok: true };
}

export async function fijarInforme(clave: string, fijado: boolean): Promise<Respuesta> {
  const tienda = await tiendaActiva();
  if (!tienda) return { ok: false, error: "Primero crea una tienda." };
  if (!esClave(clave)) return { ok: false, error: "Informe no encontrado." };
  try {
    await comoUsuario((tx) => tx`select public.fijar_informe(${tienda.id}, ${clave}, ${fijado})`);
  } catch (error) {
    return { ok: false, error: mensajeDeError(error, "No se pudo fijar el informe.") };
  }
  refresh();
  return { ok: true };
}

/** La pantalla de informe la llama al abrirse. Nunca rompe la pantalla si falla. */
export async function registrarVista(clave: string): Promise<void> {
  const tienda = await tiendaActiva();
  if (!tienda || !esClave(clave)) return;
  try {
    await comoUsuario((tx) => tx`select public.registrar_vista_informe(${tienda.id}, ${clave})`);
  } catch {
    // Solo es la «última visualización»: no merece un error en pantalla.
  }
}

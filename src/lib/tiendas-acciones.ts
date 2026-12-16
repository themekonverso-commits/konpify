"use server";

import { refresh } from "next/cache";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { generarClave } from "@/lib/claves-api";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { IDIOMAS, MONEDAS, ZONAS } from "@/lib/opciones-tienda";
import { COOKIE_TIENDA, misTiendas, tiendaActiva } from "@/lib/tiendas";

export type EstadoFormulario = { error?: string; ok?: boolean; campos?: Record<string, string> };

const OPCIONES_COOKIE = {
  httpOnly: true,
  sameSite: "lax" as const,
  secure: process.env.NODE_ENV === "production",
  path: "/",
  maxAge: 60 * 60 * 24 * 365,
};

const esquemaSlug = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9-]{1,38}[a-z0-9]$/, {
    error: "Entre 3 y 40 caracteres: letras sin tilde, números y guiones (sin guion al principio ni al final).",
  });

// Crear tienda ----------------------------------------------------------------

const esquemaNuevaTienda = z.object({
  nombre: z.string().trim().min(1, { error: "Ponle un nombre a la tienda." }).max(80, { error: "Máximo 80 caracteres." }),
  slug: esquemaSlug,
});

export async function crearTienda(_prev: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const campos = { nombre: String(form.get("nombre") ?? ""), slug: String(form.get("slug") ?? "") };
  const datos = esquemaNuevaTienda.safeParse(campos);
  if (!datos.success) return { error: datos.error.issues[0]?.message, campos };

  let id: string;
  try {
    id = await comoUsuario(async (tx) => {
      const [fila] = await tx<{ id: string }[]>`select public.crear_tienda(${datos.data.nombre}, ${datos.data.slug}) as id`;
      return fila.id;
    });
  } catch (error) {
    const codigo = (error as { code?: string }).code;
    if (codigo === "23505") return { error: "Ese identificador ya está en uso. Prueba con otro.", campos };
    return { error: mensajeDeError(error, "No se pudo crear la tienda."), campos };
  }

  (await cookies()).set(COOKIE_TIENDA, id, OPCIONES_COOKIE);
  redirect("/");
}

// Cambiar de tienda -----------------------------------------------------------

export async function cambiarTienda(id: string) {
  const tiendas = await misTiendas();
  if (!tiendas.some((t) => t.id === id)) return;
  (await cookies()).set(COOKIE_TIENDA, id, OPCIONES_COOKIE);
  refresh();
}

// Configuración general -------------------------------------------------------

const esquemaOrigen = z
  .string()
  .trim()
  .refine(
    (v) => {
      try {
        const u = new URL(v);
        const local = u.hostname === "localhost" || u.hostname === "127.0.0.1";
        return (u.protocol === "https:" || (local && u.protocol === "http:")) && u.origin === v.replace(/\/$/, "");
      } catch {
        return false;
      }
    },
    { error: "Cada origen debe ser como https://mitienda.com (sin ruta). http solo para localhost." },
  )
  .transform((v) => v.replace(/\/$/, ""));

const esquemaGeneral = z.object({
  nombre: z.string().trim().min(1, { error: "El nombre no puede quedar vacío." }).max(80),
  moneda: z.enum(MONEDAS, { error: "Moneda no válida." }),
  idioma: z.enum(IDIOMAS, { error: "Idioma no válido." }),
  zona: z.enum(ZONAS, { error: "Zona horaria no válida." }),
  prefijo: z.string().trim().max(10, { error: "El prefijo admite hasta 10 caracteres." }),
  impuestosIncluidos: z.boolean(),
  origenes: z.array(esquemaOrigen).max(10, { error: "Máximo 10 orígenes." }),
  dominio: z
    .string()
    .trim()
    .max(253)
    .refine((v) => v === "" || /^(?!-)[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(v), { error: "Escribe un dominio como mitienda.com." }),
});

export async function guardarGeneral(_prev: EstadoFormulario, form: FormData): Promise<EstadoFormulario> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño puede cambiar la configuración." };

  const datos = esquemaGeneral.safeParse({
    nombre: form.get("nombre"),
    moneda: form.get("moneda"),
    idioma: form.get("idioma"),
    zona: form.get("zona"),
    prefijo: form.get("prefijo") ?? "",
    impuestosIncluidos: form.get("impuestosIncluidos") === "on",
    origenes: String(form.get("origenes") ?? "")
      .split(/\s+/)
      .filter(Boolean),
    dominio: form.get("dominio") ?? "",
  });
  if (!datos.success) return { error: datos.error.issues[0]?.message };

  const d = datos.data;
  try {
    await comoUsuario(
      (tx) => tx`
        update public.stores set
          name = ${d.nombre}, currency = ${d.moneda}, locale = ${d.idioma}, timezone = ${d.zona},
          order_prefix = ${d.prefijo}, taxes_included = ${d.impuestosIncluidos},
          allowed_origins = ${d.origenes}, public_domain = ${d.dominio || null}
        where id = ${tienda.id}
      `,
    );
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  refresh();
  return { ok: true };
}

// Claves de API ---------------------------------------------------------------

export type EstadoClave = { error?: string; claveNueva?: { clave: string; tipo: "read" | "server" | "public" | "mcp_read" | "mcp_write" | "server_reparto"; nombre: string } };

const esquemaClave = z.object({
  tipo: z.enum(["read", "server", "public", "mcp_read", "mcp_write", "server_reparto"], { error: "Elige el tipo de clave." }),
  nombre: z.string().trim().min(1, { error: "Ponle un nombre (por ejemplo, «Web en Vercel»)." }).max(60),
});

export async function crearClave(_prev: EstadoClave, form: FormData): Promise<EstadoClave> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };

  const datos = esquemaClave.safeParse({ tipo: form.get("tipo"), nombre: form.get("nombre") });
  if (!datos.success) return { error: datos.error.issues[0]?.message };

  const { clave, prefijo, hash } = generarClave(datos.data.tipo);
  try {
    await comoUsuario(
      (tx) => tx`select public.crear_clave_api(${tienda.id}, ${datos.data.tipo}, ${datos.data.nombre}, ${prefijo}, ${hash})`,
    );
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo crear la clave.") };
  }
  refresh();
  return { claveNueva: { clave, tipo: datos.data.tipo, nombre: datos.data.nombre } };
}

export async function revocarClave(id: string): Promise<{ error?: string }> {
  if (!z.uuid().safeParse(id).success) return { error: "Clave no válida." };
  try {
    await comoUsuario((tx) => tx`select public.revocar_clave_api(${id})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo revocar la clave.") };
  }
  refresh();
  return {};
}

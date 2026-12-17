"use server";

import { refresh } from "next/cache";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { aCentimos } from "@/lib/catalogo/formato";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";

export type Estado = { error?: string; ok?: boolean; n?: number };

const esquemaRepartidor = z.object({
  id: z.union([z.literal(""), z.uuid()]),
  nombre: z.string().trim().min(1, { error: "Escribe el nombre." }).max(120),
  telefono: z.union([z.literal(""), z.string().trim().regex(/^[+0-9 ()-]{5,30}$/, { error: "El teléfono no es válido." })]),
  email: z.email({ error: "El email no es válido." }).max(254),
  vehiculo: z.enum(["moto", "coche", "bici", "a_pie"]),
  activo: z.boolean(),
});

async function ejecutar(fn: Parameters<typeof comoUsuario>[0], porDefecto: string): Promise<Estado> {
  try {
    await comoUsuario(fn);
  } catch (error) {
    return { error: mensajeDeError(error, porDefecto) };
  }
  // El repartidor recibe el aviso en su app (webhooks deliveries/*).
  programarEntregaWebhooks();
  refresh();
  return { ok: true };
}

export async function guardarRepartidor(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const d = esquemaRepartidor.safeParse({
    id: form.get("id") ?? "",
    nombre: form.get("nombre") ?? "",
    telefono: String(form.get("telefono") ?? "").trim(),
    email: String(form.get("email") ?? "").trim(),
    vehiculo: form.get("vehiculo") ?? "moto",
    activo: form.get("activo") !== "no",
  });
  if (!d.success) return { error: d.error.issues[0]?.message };
  const r = d.data;
  return ejecutar(
    (tx) => tx`select public.guardar_repartidor(${tienda.id}, ${r.id || null}, ${r.nombre}, ${r.telefono}, ${r.email}, ${r.vehiculo}, ${r.activo})`,
    "No se pudo guardar el repartidor.",
  );
}

/** Activa o desactiva sin tocar el resto de datos. Nunca se borra: sus entregas quedan en el historial. */
export async function activarRepartidor(id: string, activo: boolean): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Repartidor no encontrado." };
  return ejecutar(async (tx) => {
    const [c] = await tx<{ name: string; phone: string | null; email: string; vehicle: string }[]>`
      select name, phone, email, vehicle from public.couriers where id = ${id} and store_id = ${tienda.id}`;
    if (!c) throw Object.assign(new Error("Repartidor no encontrado."), { code: "P0002" });
    await tx`select public.guardar_repartidor(${tienda.id}, ${id}, ${c.name}, ${c.phone ?? ""}, ${c.email}, ${c.vehicle}, ${activo})`;
  }, "No se pudo cambiar el repartidor.");
}

const esquemaAjustes = z.object({
  listo: z.enum(["aceptar", "recoger"]),
  emisor: z.union([z.literal(""), z.string().trim().regex(/^https:\/\/[A-Za-z0-9.-]+$/, { error: "El emisor de Clerk es una dirección https sin ruta (p. ej. https://algo.clerk.accounts.dev)." }).max(200)]),
  jwks: z.union([z.literal(""), z.url({ protocol: /^https$/, error: "La dirección del JWKS tiene que empezar por https://" }).max(300)]),
  partes: z.array(z.string().regex(/^https?:\/\/[A-Za-z0-9.:-]+$/, { error: "Cada origen es una dirección sin ruta (p. ej. https://reparto.mitienda.es)." })).max(10),
  salida: z.string().trim().max(200),
  lat: z.number().min(-90).max(90).nullable(),
  lng: z.number().min(-180).max(180).nullable(),
});

const numero = (v: FormDataEntryValue | null) => {
  const t = String(v ?? "").trim().replace(",", ".");
  if (t === "") return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : Number.NaN;
};

export async function guardarAjustesReparto(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const d = esquemaAjustes.safeParse({
    listo: form.get("listo") ?? "aceptar",
    emisor: String(form.get("emisor") ?? "").trim().replace(/\/+$/, ""),
    jwks: String(form.get("jwks") ?? "").trim(),
    partes: String(form.get("partes") ?? "").split(/[\s,]+/).map((p) => p.trim().replace(/\/+$/, "")).filter(Boolean),
    salida: form.get("salida") ?? "",
    lat: numero(form.get("lat")),
    lng: numero(form.get("lng")),
  });
  if (!d.success) return { error: d.error.issues[0]?.message ?? "Revisa los datos." };
  const a = d.data;
  if ((a.lat === null) !== (a.lng === null)) return { error: "Pon la latitud y la longitud del punto de salida, o deja las dos vacías." };
  if ((a.emisor === "") !== (a.jwks === "")) return { error: "El emisor y el JWKS de Clerk van juntos: rellena los dos o ninguno." };
  return ejecutar(
    (tx) => tx`select public.guardar_ajustes_reparto(${tienda.id}, ${a.listo}, ${a.emisor}, ${a.jwks}, ${a.partes}::text[], ${a.salida}, ${a.lat}, ${a.lng})`,
    "No se pudieron guardar los ajustes.",
  );
}

/** Lo que cobra el repartidor por cada entrega hecha (se copia en la entrega al entregarla). */
export async function guardarPagoRepartidor(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  if (tienda.role !== "owner") return { error: "Solo el dueño cambia el pago a los repartidores." };
  const cents = aCentimos(String(form.get("pago") ?? "").trim() || "0");
  if (cents === null || cents < 0 || cents > 100000) return { error: "Escribe un importe entre 0 y 1.000 € (por ejemplo, 2,99)." };
  try {
    await comoUsuario((tx) => tx`select public.guardar_pago_repartidor(${tienda.id}, ${cents})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar el pago.") };
  }
  refresh();
  return { ok: true };
}

export async function asignarRepartidor(pedido: string, repartidor: string): Promise<Estado> {
  if (!z.uuid().safeParse(pedido).success || !z.uuid().safeParse(repartidor).success) return { error: "Elige un repartidor." };
  return ejecutar((tx) => tx`select public.reparto_asignar(${pedido}, ${repartidor})`, "No se pudo asignar el repartidor.");
}

export async function quitarRepartidor(pedido: string): Promise<Estado> {
  if (!z.uuid().safeParse(pedido).success) return { error: "Pedido no encontrado." };
  return ejecutar((tx) => tx`select public.reparto_desasignar(${pedido})`, "No se pudo quitar el repartidor.");
}

export async function asignarRepartidorVarios(ids: string[], repartidor: string): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.array(z.uuid()).min(1).max(250).safeParse(ids).success || !z.uuid().safeParse(repartidor).success) {
    return { error: "Selección no válida." };
  }
  let n = 0;
  try {
    n = await comoUsuario(async (tx) => (await tx<{ n: number }[]>`select public.reparto_asignar_varios(${tienda.id}, ${ids}::uuid[], ${repartidor}) as n`)[0].n);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo asignar el repartidor.") };
  }
  programarEntregaWebhooks();
  refresh();
  return { ok: true, n };
}

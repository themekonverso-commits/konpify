"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { aCentimos } from "@/lib/catalogo/formato";
import { esquemaDireccion, type DireccionEntrada } from "@/lib/clientes/esquemas";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { MOTIVOS_CANCELACION } from "./estados";

export type Estado = { error?: string; ok?: boolean };

const uuid = (id: string) => z.uuid().safeParse(id).success;

const CODIGO = /^[A-Za-z0-9_-]{3,64}$/;

const esquemaLineas = z
  .array(z.object({ variant_id: z.uuid(), quantity: z.number().int().min(1).max(10000) }))
  .min(1, { error: "Añade al menos un producto." })
  .max(250);

const esquemaPedido = z.object({
  lineas: esquemaLineas,
  cliente: z.uuid().nullable(),
  email: z.union([z.literal(""), z.email({ error: "El email no es válido." })]),
  tarifa: z.uuid().nullable(),
  conEnvio: z.boolean(),
  direccion: z.unknown().optional(),
  borrador: z.uuid().nullable().optional(),
  pagado: z.boolean(),
  nota: z.string().max(5000),
  etiquetas: z.array(z.string().trim().min(1).max(40)).max(50),
  codigos: z.array(z.string().trim().regex(CODIGO, { error: "Código de descuento no válido." })).max(10).default([]),
});

export type PedidoEntrada = z.input<typeof esquemaPedido>;

export type AplicacionDescuento = {
  discount_id: string;
  source: "code" | "automatic";
  code: string | null;
  title: string;
  class: "product" | "order" | "shipping";
  amount_cents: number;
};

export type Presupuesto = {
  currency: string;
  taxes_included: boolean;
  lines: {
    variant_id: string;
    title: string;
    variant_title: string | null;
    sku: string | null;
    image_url: string | null;
    quantity: number;
    unit_price_cents: number;
    tracks_inventory: boolean;
    inventory_policy: string;
    available: number;
    discount_cents?: number;
  }[];
  subtotal_cents: number;
  shipping_cents: number;
  shipping_title: string | null;
  tax_cents: number;
  tax_lines: { title: string; rate: number; amount_cents: number }[];
  discount_cents: number;
  product_discount_cents: number;
  order_discount_cents: number;
  shipping_discount_cents: number;
  discount_applications: AplicacionDescuento[];
  discount_codes: string[];
  discount_codes_rejected: { code: string; reason: string }[];
  total_cents: number;
  requires_shipping: boolean;
  warning: string | null;
};

/** Vista previa de totales: la misma función de Postgres que crea el pedido, sin escribir nada. */
export async function presupuestar(entrada: {
  lineas: { variant_id: string; quantity: number }[];
  tarifa: string | null;
  pais: string | null;
  cliente: string | null;
  codigos?: string[];
  email?: string;
}): Promise<{ presupuesto?: Presupuesto; error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const lineas = esquemaLineas.safeParse(entrada.lineas);
  if (!lineas.success) return {};
  const tarifa = z.uuid().nullable().safeParse(entrada.tarifa);
  const cliente = z.uuid().nullable().safeParse(entrada.cliente);
  const pais = entrada.pais && /^[A-Z]{2}$/.test(entrada.pais) ? entrada.pais : null;
  const codigos = (entrada.codigos ?? []).map((c) => c.trim()).filter((c) => CODIGO.test(c)).slice(0, 10);
  const email = z.email().safeParse(entrada.email?.trim());
  try {
    const [{ r }] = await comoUsuario(
      (tx) => tx<{ r: Presupuesto }[]>`
        select public.presupuesto_pedido(${tienda.id}, ${JSON.stringify(lineas.data)}::text::jsonb,
          ${tarifa.success ? tarifa.data : null}, ${pais}, ${cliente.success ? cliente.data : null},
          ${codigos}::text[], ${email.success ? email.data : null}) as r`,
    );
    return { presupuesto: r };
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo calcular el total.") };
  }
}

/** En un borrador la dirección puede estar a medias: solo se limitan longitudes y el país. */
const texto = (max: number) => z.string().trim().max(max).default("");
const direccionBorrador = z.object({
  nombre: texto(100),
  apellido: texto(100),
  empresa: texto(255),
  direccion1: texto(255),
  direccion2: texto(255),
  ciudad: texto(120),
  provincia: texto(120),
  codigoPostal: texto(20),
  pais: z.string().regex(/^[A-Z]{2}$/, { error: "País no válido." }).default("ES"),
});

/** Dirección del formulario → jsonb del pedido (claves en inglés, como la API). */
function aEnvio(d: Partial<DireccionEntrada>) {
  return {
    first_name: d.nombre ?? "",
    last_name: d.apellido ?? "",
    company: d.empresa ?? "",
    address1: d.direccion1 ?? "",
    address2: d.direccion2 ?? "",
    city: d.ciudad ?? "",
    province: d.provincia ?? "",
    zip: d.codigoPostal ?? "",
    country_code: d.pais ?? "ES",
  };
}

/**
 * Formulario de «Crear pedido» y de los borradores. El botón pulsado decide:
 * `intencion=borrador` guarda el borrador (datos incompletos permitidos) y
 * `intencion=crear` crea el pedido (si viene de un borrador, lo completa).
 */
export async function crearPedido(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  let crudo: unknown;
  try {
    crudo = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return { error: "No se pudieron leer los datos." };
  }
  const datos = esquemaPedido.safeParse(crudo);
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const p = datos.data;
  const esBorrador = form.get("intencion") === "borrador";

  let envio: ReturnType<typeof aEnvio> | null = null;
  if (p.conEnvio) {
    const d = (esBorrador ? direccionBorrador : esquemaDireccion).safeParse(p.direccion ?? {});
    if (!d.success) return { error: d.error.issues[0]?.message ?? "Revisa la dirección de envío." };
    envio = aEnvio(d.data);
  }
  if (!esBorrador && !p.cliente && !p.email) return { error: "Elige un cliente o escribe un email." };
  if (p.codigos.length > 0 && (esBorrador || p.borrador))
    return { error: "Los códigos de descuento solo se aplican al crear un pedido directamente, no en borradores." };
  const etiquetas = [...new Set(p.etiquetas)];

  let destino: string;
  try {
    destino = await comoUsuario(async (tx) => {
      const guardar = async () =>
        (
          await tx<{ id: string }[]>`
            select public.guardar_borrador(${tienda.id}, ${p.borrador ?? null}, ${JSON.stringify(p.lineas)}::text::jsonb, ${p.tarifa},
              ${p.cliente}, ${p.email || null}, ${envio && JSON.stringify(envio)}::text::jsonb, ${p.nota}, ${etiquetas}::text[]) as id`
        )[0].id;
      if (esBorrador) {
        await guardar();
        return "/pedidos/borradores";
      }
      if (p.borrador) {
        const borrador = await guardar();
        const [{ id }] = await tx<{ id: string }[]>`select public.completar_borrador(${borrador}, ${p.pagado}) as id`;
        return `/pedidos/${id}`;
      }
      const [{ id }] = await tx<{ id: string }[]>`
        select public.crear_pedido_manual(${tienda.id}, ${JSON.stringify(p.lineas)}::text::jsonb, ${p.tarifa}, ${p.cliente},
          ${p.email || null}, null, ${envio && JSON.stringify(envio)}::text::jsonb, ${p.pagado}, ${p.nota}, ${etiquetas}::text[], ${p.codigos}::text[]) as id`;
      return `/pedidos/${id}`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, esBorrador ? "No se pudo guardar el borrador." : "No se pudo crear el pedido.") };
  }
  if (!esBorrador) programarEntregaWebhooks();
  redirect(destino);
}

export async function eliminarBorrador(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !uuid(id)) return { error: "Borrador no encontrado." };
  try {
    await comoUsuario((tx) => tx`delete from public.draft_orders where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar el borrador.") };
  }
  redirect("/pedidos/borradores");
}

// Acciones masivas ---------------------------------------------------------------------

const esquemaIds = z.array(z.uuid()).min(1).max(250);

export async function accionMasivaPedidos(
  ids: string[],
  accion: "preparar" | "archivar" | "desarchivar" | "etiquetar" | "desetiquetar" | "eliminar",
  etiqueta = "",
): Promise<{ error?: string; n?: number }> {
  const tienda = await tiendaActiva();
  if (!tienda || !esquemaIds.safeParse(ids).success) return { error: "Selección no válida." };
  const tag = etiqueta.trim().slice(0, 40);
  if ((accion === "etiquetar" || accion === "desetiquetar") && !tag) return { error: "Escribe una etiqueta." };
  let n = 0;
  try {
    n = await comoUsuario(async (tx) => {
      if (accion === "preparar") return (await tx<{ n: number }[]>`select public.preparar_pedidos(${tienda.id}, ${ids}::uuid[]) as n`)[0].n;
      // para siempre: solo el dueño y solo pedidos cancelados o archivados (lo comprueba public.eliminar_pedidos)
      if (accion === "eliminar") return (await tx<{ n: number }[]>`select public.eliminar_pedidos(${tienda.id}, ${ids}::uuid[]) as n`)[0].n;
      if (accion === "archivar" || accion === "desarchivar")
        return (await tx<{ n: number }[]>`select public.archivar_pedidos(${tienda.id}, ${ids}::uuid[], ${accion === "archivar"}) as n`)[0].n;
      const filas =
        accion === "etiquetar"
          ? await tx`update public.orders set tags = array_append(tags, ${tag}::text)
              where store_id = ${tienda.id} and id = any(${ids}::uuid[]) and not (${tag}::text = any(tags)) and cardinality(tags) < 250 returning id`
          : await tx`update public.orders set tags = array_remove(tags, ${tag}::text)
              where store_id = ${tienda.id} and id = any(${ids}::uuid[]) and ${tag}::text = any(tags) returning id`;
      return filas.length;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo aplicar la acción.") };
  }
  programarEntregaWebhooks();
  refresh();
  return { n };
}

// Acciones sobre un pedido -------------------------------------------------------------

async function ejecutar(fn: Parameters<typeof comoUsuario>[0], porDefecto: string): Promise<Estado> {
  try {
    await comoUsuario(fn);
  } catch (error) {
    return { error: mensajeDeError(error, porDefecto) };
  }
  programarEntregaWebhooks();
  refresh();
  return { ok: true };
}


export async function marcarPagado(id: string): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  return ejecutar((tx) => tx`select public.marcar_pedido_pagado(${id})`, "No se pudo registrar el pago.");
}

const ESTADOS_ENTREGA = ["preparing", "ready", "on_the_way", "delivered"] as const;

export async function cambiarEstadoEntrega(id: string, estado: string): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  if (!(ESTADOS_ENTREGA as readonly string[]).includes(estado)) return { error: "Estado de entrega no válido." };
  return ejecutar((tx) => tx`select public.cambiar_estado_entrega(${id}, ${estado})`, "No se pudo cambiar el estado de entrega.");
}

const esquemaSeguimiento = z.object({
  empresa: z.string().trim().max(120),
  numero: z.string().trim().max(120),
  url: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "El enlace de seguimiento no es válido." }).max(2048)]),
});

export async function prepararPedido(id: string, _prev: Estado, form: FormData): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  const s = esquemaSeguimiento.safeParse({ empresa: form.get("empresa") ?? "", numero: form.get("numero") ?? "", url: form.get("url") ?? "" });
  if (!s.success) return { error: s.error.issues[0]?.message };
  return ejecutar(
    (tx) => tx`select public.preparar_pedido(${id}, ${s.data.empresa}, ${s.data.numero}, ${s.data.url})`,
    "No se pudo preparar el pedido.",
  );
}

export async function reembolsarPedido(id: string, _prev: Estado, form: FormData): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  const texto = String(form.get("importe") ?? "").trim();
  const importe = texto === "" ? 0 : aCentimos(texto);
  if (importe === null) return { error: "Importe no válido (ej. 12,50)." };
  const nota = String(form.get("nota") ?? "").slice(0, 1000);
  return ejecutar(
    (tx) => tx`select public.reembolsar_pedido(${id}, ${importe}, ${form.get("reponer") === "on"}, ${nota})`,
    "No se pudo hacer el reembolso.",
  );
}

export async function cancelarPedido(id: string, _prev: Estado, form: FormData): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  const motivo = String(form.get("motivo") ?? "");
  if (!(motivo in MOTIVOS_CANCELACION)) return { error: "Elige un motivo." };
  return ejecutar(
    (tx) => tx`select public.cancelar_pedido(${id}, ${motivo}, ${form.get("reponer") === "on"}, ${form.get("reembolsar") === "on"})`,
    "No se pudo cancelar el pedido.",
  );
}

export async function comentarPedido(id: string, _prev: Estado, form: FormData): Promise<Estado> {
  if (!uuid(id)) return { error: "Pedido no encontrado." };
  const texto = String(form.get("texto") ?? "").trim();
  if (!texto) return { error: "Escribe un comentario." };
  return ejecutar((tx) => tx`select public.comentar_pedido(${id}, ${texto.slice(0, 2000)})`, "No se pudo publicar el comentario.");
}

export async function guardarNotasPedido(id: string, _prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda || !uuid(id)) return { error: "Pedido no encontrado." };
  const nota = String(form.get("nota") ?? "").slice(0, 5000);
  const etiquetas = [
    ...new Set(
      String(form.get("etiquetas") ?? "")
        .split(",")
        .map((t) => t.trim())
        .filter(Boolean)
        .map((t) => t.slice(0, 40)),
    ),
  ].slice(0, 50);
  return ejecutar(
    (tx) => tx`update public.orders set note = ${nota}, tags = ${etiquetas}::text[] where id = ${id} and store_id = ${tienda.id}`,
    "No se pudo guardar la nota.",
  );
}

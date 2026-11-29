"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { guardarValores } from "@/lib/metacampos/consultas";
import { tiendaActiva } from "@/lib/tiendas";
import { esquemaCliente, normalizarTelefono } from "./esquemas";

export type Estado = { error?: string; ok?: boolean };

/** Casilla → estado de marketing, sin convertir un «no suscrito» en «se dio de baja». */
function estadoMarketing(marcado: boolean, anterior?: string) {
  if (marcado) return "subscribed";
  return anterior === "subscribed" || anterior === "unsubscribed" ? "unsubscribed" : "not_subscribed";
}

export async function guardarCliente(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  let crudo: unknown;
  try {
    crudo = JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return { error: "No se pudieron leer los datos." };
  }
  const datos = esquemaCliente.safeParse(crudo);
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const c = datos.data;
  const telefono = normalizarTelefono(c.prefijo, c.telefono);

  let id: string;
  try {
    id = await comoUsuario(async (tx) => {
      const [anterior] = c.id
        ? await tx<{ email_marketing_state: string; sms_marketing_state: string; whatsapp_marketing_state: string; default_address_id: string | null }[]>`
            select email_marketing_state, sms_marketing_state, whatsapp_marketing_state, default_address_id
            from public.customers where id = ${c.id} and store_id = ${tienda.id}`
        : [];
      if (c.id && !anterior) throw Object.assign(new Error("Cliente no encontrado."), { code: "P0002" });

      const valores = {
        first_name: c.nombre,
        last_name: c.apellido,
        email: c.email || null,
        phone: telefono,
        locale: c.idioma,
        note: c.nota,
        tags: [...new Set(c.etiquetas)],
        tax_exempt: c.exentoImpuestos,
        tax_id: c.iva || null,
        email_marketing_state: estadoMarketing(c.marketingEmail, anterior?.email_marketing_state),
        sms_marketing_state: estadoMarketing(c.marketingSms, anterior?.sms_marketing_state),
        whatsapp_marketing_state: estadoMarketing(c.marketingWhatsapp, anterior?.whatsapp_marketing_state),
      };

      let clienteId: string;
      if (c.id) {
        await tx`update public.customers set ${tx(valores)} where id = ${c.id} and store_id = ${tienda.id}`;
        clienteId = c.id;
      } else {
        [{ id: clienteId }] = await tx<{ id: string }[]>`insert into public.customers ${tx({ ...valores, store_id: tienda.id })} returning id`;
      }

      // Dirección predeterminada: se actualiza la existente o se crea.
      if (c.conDireccion && c.direccion) {
        const d = c.direccion;
        const fila = {
          first_name: d.nombre,
          last_name: d.apellido,
          company: d.empresa,
          address1: d.direccion1,
          address2: d.direccion2,
          city: d.ciudad,
          province: d.provincia,
          zip: d.codigoPostal,
          country_code: d.pais,
        };
        if (anterior?.default_address_id) {
          await tx`update public.customer_addresses set ${tx(fila)} where id = ${anterior.default_address_id}`;
        } else {
          const [{ id: dir }] = await tx<{ id: string }[]>`
            insert into public.customer_addresses ${tx({ ...fila, store_id: tienda.id, customer_id: clienteId })} returning id`;
          await tx`update public.customers set default_address_id = ${dir} where id = ${clienteId}`;
        }
      } else if (anterior?.default_address_id) {
        await tx`delete from public.customer_addresses where id = ${anterior.default_address_id}`;
      }

      await guardarValores(tx, tienda.id, "CUSTOMER", clienteId, c.metacampos);
      return clienteId;
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: "Ya hay un cliente con ese email o teléfono." };
    return { error: mensajeDeError(error, "No se pudo guardar el cliente.") };
  }
  if (!c.id) redirect(`/clientes/${id}`);
  refresh();
  return { ok: true };
}

export async function eliminarCliente(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Cliente no encontrado." };
  try {
    // RGPD: borra la ficha y anonimiza sus pedidos (se conservan importes y artículos).
    await comoUsuario((tx) => tx`select public.borrar_cliente_rgpd(${id})`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudieron borrar los datos del cliente.") };
  }
  redirect("/clientes");
}

export async function etiquetarClientes(ids: string[], etiqueta: string, quitar: boolean): Promise<{ error?: string; n?: number }> {
  const tienda = await tiendaActiva();
  const tag = etiqueta.trim().slice(0, 40);
  if (!tienda || !z.array(z.uuid()).min(1).max(250).safeParse(ids).success) return { error: "Selección no válida." };
  if (!tag) return { error: "Escribe una etiqueta." };
  let n = 0;
  try {
    n = await comoUsuario(async (tx) =>
      (quitar
        ? await tx`update public.customers set tags = array_remove(tags, ${tag}::text)
            where store_id = ${tienda.id} and id = any(${ids}::uuid[]) and ${tag}::text = any(tags) returning id`
        : await tx`update public.customers set tags = array_append(tags, ${tag}::text)
            where store_id = ${tienda.id} and id = any(${ids}::uuid[]) and not (${tag}::text = any(tags)) returning id`
      ).length,
    );
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudieron cambiar las etiquetas.") };
  }
  refresh();
  return { n };
}

// Envío e impuestos ------------------------------------------------------------------

const esquemaTarifa = z.object({
  nombre: z.string().trim().min(1, { error: "Ponle un nombre a la tarifa." }).max(120),
  precio: z.string().trim().regex(/^\d{1,7}([.,]\d{1,2})?$/, { error: "Precio no válido (ej. 4,95)." }),
  paises: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1, { error: "Elige al menos un país." }),
  minimo: z.string().trim().regex(/^(\d{1,7}([.,]\d{1,2})?)?$/, { error: "Mínimo no válido." }),
});

const aCent = (v: string) => Math.round(Number(v.replace(",", ".")) * 100);

export async function crearTarifa(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const datos = esquemaTarifa.safeParse({
    nombre: form.get("nombre"),
    precio: form.get("precio"),
    paises: form.getAll("paises"),
    minimo: form.get("minimo") ?? "",
  });
  if (!datos.success) return { error: datos.error.issues[0]?.message };
  try {
    await comoUsuario(
      (tx) => tx`insert into public.shipping_rates (store_id, name, price_cents, country_codes, min_subtotal_cents)
        values (${tienda.id}, ${datos.data.nombre}, ${aCent(datos.data.precio)}, ${datos.data.paises},
          ${datos.data.minimo ? aCent(datos.data.minimo) : null})`,
    );
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo crear la tarifa (solo el dueño puede).") };
  }
  refresh();
  return { ok: true };
}

const esquemaImpuesto = z.object({
  pais: z.string().regex(/^[A-Z]{2}$/, { error: "Elige un país." }),
  nombre: z.string().trim().min(1).max(60),
  tipo: z.string().trim().regex(/^\d{1,2}([.,]\d{1,2})?$/, { error: "Porcentaje no válido (ej. 21)." }),
  envio: z.boolean(),
});

export async function crearImpuesto(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const datos = esquemaImpuesto.safeParse({
    pais: form.get("pais"),
    nombre: form.get("nombre"),
    tipo: form.get("tipo"),
    envio: form.get("envio") === "on",
  });
  if (!datos.success) return { error: datos.error.issues[0]?.message };
  try {
    await comoUsuario(
      (tx) => tx`insert into public.tax_rates (store_id, country_code, name, rate, applies_to_shipping)
        values (${tienda.id}, ${datos.data.pais}, ${datos.data.nombre}, ${Number(datos.data.tipo.replace(",", ".")) / 100}, ${datos.data.envio})`,
    );
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: "Ya hay un impuesto para ese país." };
    return { error: mensajeDeError(error, "No se pudo crear el impuesto (solo el dueño puede).") };
  }
  refresh();
  return { ok: true };
}

export async function eliminarTarifa(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "No encontrada." };
  try {
    await comoUsuario((tx) => tx`delete from public.shipping_rates where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  refresh();
  return {};
}

export async function eliminarImpuesto(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "No encontrado." };
  try {
    await comoUsuario((tx) => tx`delete from public.tax_rates where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error) };
  }
  refresh();
  return {};
}

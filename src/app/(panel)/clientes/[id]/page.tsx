import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import type { ClienteEntrada } from "@/lib/clientes/esquemas";
import { comoUsuario } from "@/lib/db/sesion";
import { definicionesDe, opcionesReferencia, valoresDe } from "@/lib/metacampos/consultas";
import Link from "next/link";
import { Pastilla } from "@/components/panel/pastilla";
import { ESTADO_PAGO, ESTADO_PREPARACION } from "@/lib/pedidos/estados";
import { tiendaActiva } from "@/lib/tiendas";
import { EditorCliente } from "../editor-cliente";

export const metadata: Metadata = { title: "Cliente" };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" });

export default function FichaCliente({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;

  const datos = await comoUsuario(async (tx) => {
    const [c] = await tx<
      {
        first_name: string;
        last_name: string;
        email: string | null;
        phone: string | null;
        locale: ClienteEntrada["idioma"];
        note: string;
        tags: string[];
        tax_exempt: boolean;
        tax_id: string | null;
        email_marketing_state: string;
        sms_marketing_state: string;
        whatsapp_marketing_state: string;
        orders_count: number;
        amount_spent_cents: string;
        created_at: Date;
        default_address_id: string | null;
      }[]
    >`select * from public.customers where id = ${id} and store_id = ${tienda.id}`;
    if (!c) return null;
    const [d] = c.default_address_id
      ? await tx<{ first_name: string; last_name: string; company: string; address1: string; address2: string; city: string; province: string; zip: string; country_code: string }[]>`
          select first_name, last_name, company, address1, address2, city, province, zip, country_code
          from public.customer_addresses where id = ${c.default_address_id}`
      : [];
    const pedidos = await tx<{ id: string; name: string; processed_at: Date; total_cents: string; financial_status: string; fulfillment_status: string; cancelled_at: Date | null }[]>`
      select id, name, processed_at, total_cents, financial_status, fulfillment_status, cancelled_at
      from public.orders where customer_id = ${id} and store_id = ${tienda.id} order by processed_at desc limit 10`;
    return { c, d, pedidos, metacampos: await valoresDe(tx, "CUSTOMER", id) };
  });
  if (!datos) notFound();
  const { c, d, pedidos, metacampos } = datos;
  const [definiciones, referencias] = await Promise.all([definicionesDe(tienda.id, "CUSTOMER"), opcionesReferencia(tienda.id)]);

  // El teléfono se guarda en E.164; en el formulario se separa el prefijo si es uno conocido.
  const prefijo = ["+351", "+34", "+57", "+52", "+54", "+56", "+51", "+33", "+44", "+1"].find((p) => c.phone?.startsWith(p)) ?? "+34";

  return (
    <>
    <EditorCliente
      key={id}
      definiciones={definiciones}
      referencias={referencias}
      resumen={{
        pedidos: c.orders_count,
        gastado: formatoDinero(Number(c.amount_spent_cents), tienda.currency, tienda.locale),
        desde: fecha.format(c.created_at),
      }}
      inicial={{
        id,
        nombre: c.first_name,
        apellido: c.last_name,
        email: c.email ?? "",
        prefijo,
        telefono: c.phone ? c.phone.slice(prefijo.length) : "",
        idioma: c.locale,
        nota: c.note,
        etiquetas: c.tags,
        exentoImpuestos: c.tax_exempt,
        iva: c.tax_id ?? "",
        marketingEmail: c.email_marketing_state === "subscribed",
        marketingSms: c.sms_marketing_state === "subscribed",
        marketingWhatsapp: c.whatsapp_marketing_state === "subscribed",
        conDireccion: Boolean(d),
        direccion: d
          ? {
              nombre: d.first_name,
              apellido: d.last_name,
              empresa: d.company,
              direccion1: d.address1,
              direccion2: d.address2,
              ciudad: d.city,
              provincia: d.province,
              codigoPostal: d.zip,
              pais: d.country_code,
            }
          : undefined,
        metacampos,
      }}
    />
      <section className="mt-5 overflow-hidden rounded-xl border bg-card shadow-xs lg:mr-[320px]">
        <header className="flex items-center justify-between px-5 py-3.5">
          <h2 className="text-sm font-semibold">Pedidos recientes</h2>
          <Link href={`/pedidos/nuevo`} className="text-[13px] font-medium text-rojo-texto hover:underline">
            Crear pedido
          </Link>
        </header>
        {pedidos.length === 0 ? (
          <p className="border-t px-5 py-4 text-sm text-muted-foreground">Este cliente aún no tiene pedidos.</p>
        ) : (
          <ul className="divide-y border-t">
            {pedidos.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center gap-2 px-5 py-2.5 text-sm">
                <Link href={`/pedidos/${o.id}`} className="font-medium hover:underline">
                  {o.name}
                </Link>
                <span className="text-[13px] text-muted-foreground">{fecha.format(o.processed_at)}</span>
                <span className="ml-auto flex items-center gap-2">
                  <Pastilla tono={ESTADO_PAGO[o.financial_status]?.tono}>{ESTADO_PAGO[o.financial_status]?.texto}</Pastilla>
                  {o.cancelled_at ? (
                    <Pastilla>Cancelado</Pastilla>
                  ) : (
                    <Pastilla tono={ESTADO_PREPARACION[o.fulfillment_status]?.tono}>{ESTADO_PREPARACION[o.fulfillment_status]?.texto}</Pastilla>
                  )}
                  <span className="cifras w-24 text-right">{formatoDinero(Number(o.total_cents), tienda.currency, tienda.locale)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </>
  );
}

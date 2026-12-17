import { ImageIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { Tarjeta } from "@/components/panel/tarjeta";
import { formatoDinero } from "@/lib/catalogo/formato";
import { PAISES } from "@/lib/clientes/esquemas";
import { comoUsuario } from "@/lib/db/sesion";
import { ESTADO_PAGO, ESTADO_PREPARACION, METODO_PAGO, MOTIVOS_CANCELACION, ORIGEN } from "@/lib/pedidos/estados";
import { tiendaActiva } from "@/lib/tiendas";
import { METODO_COBRO, VIVAS } from "@/lib/reparto/estados";
import { AccionesPedido, EntregaPedido, FormComentario, FormNotas } from "./acciones-pedido";
import { RepartoPedido } from "./reparto-pedido";

export const metadata: Metadata = { title: "Pedido" };

const fechaLarga = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", timeZone: "Europe/Madrid" });
const fechaHora = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid" });
const fechaCorta = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });

export default function DetallePedido({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

type Pedido = {
  id: string;
  name: string;
  processed_at: Date;
  currency: string;
  email: string | null;
  phone: string | null;
  customer_id: string | null;
  cliente_nombre: string | null;
  cliente_pedidos: number | null;
  shipping_address: Record<string, string> | null;
  subtotal_cents: string;
  shipping_cents: string;
  tax_cents: string;
  total_cents: string;
  total_received_cents: string;
  total_refunded_cents: string;
  taxes_included: boolean;
  tax_lines: { title: string; rate: number; amount_cents: number }[];
  financial_status: string;
  payment_method: string | null;
  fulfillment_status: string;
  cancelled_at: Date | null;
  cancel_reason: string | null;
  delivery_status: string | null;
  preparing_at: Date | null;
  ready_at: Date | null;
  on_the_way_at: Date | null;
  delivered_at: Date | null;
  note: string;
  tags: string[];
  source_name: string;
};

type Linea = {
  id: string;
  title: string;
  variant_title: string | null;
  sku: string | null;
  image_url: string | null;
  quantity: number;
  unit_price_cents: string;
  fulfilled_quantity: number;
  restocked_quantity: number;
  product_id: string | null;
};

type Evento = { id: string; kind: string; message: string; is_comment: boolean; author_type: string; author_id: string | null; created_at: Date; critical: boolean };
type EntregaFila = {
  status: string; courier_id: string; repartidor: string; phone: string | null; assigned_at: Date; accepted_at: Date | null; picked_up_at: Date | null;
  started_at: Date | null; arrived_at: Date | null; delivered_at: Date | null; failed_at: Date | null; reject_reason: string | null; fail_reason: string | null;
  collected_method: string | null; collected_amount_cents: string | null;
};

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;

  const datos = await comoUsuario(async (tx, usuario) => {
    const [o] = await tx<Pedido[]>`
      select o.*, nullif(btrim(c.first_name || ' ' || c.last_name), '') as cliente_nombre, c.orders_count as cliente_pedidos
      from public.orders o left join public.customers c on c.id = o.customer_id
      where o.id = ${id} and o.store_id = ${tienda.id}`;
    if (!o) return null;
    const lineas = await tx<Linea[]>`
      select id, title, variant_title, sku, image_url, quantity, unit_price_cents, fulfilled_quantity, restocked_quantity, product_id
      from public.order_line_items where order_id = ${id} order by position`;
    const [envio] = await tx<{ title: string }[]>`select title from public.order_shipping_lines where order_id = ${id} limit 1`;
    const descuentos = await tx<{ id: string; discount_id: string | null; code: string | null; title: string; discount_class: string; amount_cents: string }[]>`
      select id, discount_id, code, title, discount_class, amount_cents from public.order_discount_applications
      where order_id = ${id} order by position`;
    const preparaciones = await tx<{ id: string; tracking_company: string | null; tracking_number: string | null; tracking_url: string | null; created_at: Date }[]>`
      select id, tracking_company, tracking_number, tracking_url, created_at from public.fulfillments where order_id = ${id} order by created_at`;
    const eventos = await tx<Evento[]>`
      select e.id, e.kind, e.message, e.is_comment, e.author_type, e.author_id, e.created_at, e.critical
      from public.events e
      where e.subject_type = 'order' and e.subject_id = ${id} order by e.created_at desc, e.id desc limit 200`;
    // Reparto: la última entrega del pedido (viva o no) y los repartidores a los que se puede asignar (activos y conectados en la app).
    const [entrega] = await tx<EntregaFila[]>`
      select d.status, d.courier_id, c.name as repartidor, c.phone, d.assigned_at, d.accepted_at, d.picked_up_at, d.started_at, d.arrived_at,
        d.delivered_at, d.failed_at, d.reject_reason, d.fail_reason, d.collected_method, d.collected_amount_cents
      from public.deliveries d join public.couriers c on c.id = d.courier_id
      where d.order_id = ${id} order by d.created_at desc limit 1`;
    const repartidores = await tx<{ id: string; name: string; en_curso: number }[]>`
      select c.id, c.name,
        (select count(*)::int from public.deliveries d where d.courier_id = c.id and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')) as en_curso
      from public.couriers c where c.store_id = ${tienda.id} and c.active and c.online order by c.name`;
    return { o, lineas, envio, descuentos, preparaciones, eventos, entrega, repartidores, yo: usuario.id };
  });
  if (!datos) notFound();
  const { o, lineas, envio, descuentos, preparaciones, eventos, entrega, repartidores, yo } = datos;
  const dinero = (c: string | number) => formatoDinero(Number(c), o.currency, tienda.locale);

  const recibido = Number(o.total_received_cents);
  const reembolsado = Number(o.total_refunded_cents);
  const cancelado = o.cancelled_at !== null;
  const quedanSinPreparar = lineas.some((l) => l.quantity - l.fulfilled_quantity - l.restocked_quantity > 0);
  const pago = ESTADO_PAGO[o.financial_status];
  const prep = ESTADO_PREPARACION[o.fulfillment_status];
  const dir = o.shipping_address;
  // Recogida en tienda: sin dirección o con una tarifa de envío que lo dice. Se salta «En camino».
  const recogida = !dir || /recog/i.test(envio?.title ?? "");
  const hora = (d: Date | null) => (d ? fechaHora.format(d) : null);
  const pasosEntrega = [
    { clave: "received" as const, texto: "Recibido", hora: hora(o.processed_at) },
    { clave: "preparing" as const, texto: "En preparación", hora: hora(o.preparing_at) },
    { clave: "ready" as const, texto: recogida ? "Listo para recoger" : "Listo", hora: hora(o.ready_at) },
    ...(recogida ? [] : [{ clave: "on_the_way" as const, texto: "En camino", hora: hora(o.on_the_way_at) }]),
    { clave: "delivered" as const, texto: recogida ? "Recogido" : "Entregado", hora: hora(o.delivered_at) },
  ];
  const horasReparto = entrega
    ? ([
        ["Asignado", entrega.assigned_at], ["Aceptado", entrega.accepted_at], ["Recogido", entrega.picked_up_at], ["Salió", entrega.started_at],
        ["Llegó", entrega.arrived_at], ["Entregado", entrega.delivered_at], ["No entregado", entrega.failed_at],
      ] as const).flatMap(([texto, d]) => (d ? [{ texto, hora: fechaHora.format(d) }] : []))
    : [];
  const pasoActual = Math.max(0, pasosEntrega.findIndex((p) => p.clave === (o.delivery_status ?? "received")));

  return (
    <>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <Link href="/pedidos" className="text-sm text-muted-foreground hover:text-foreground">
              Pedidos
            </Link>
            <span className="text-muted-foreground">/</span>
            <h1 className="text-xl font-semibold tracking-tight">{o.name}</h1>
            <Pastilla tono={pago?.tono}>{pago?.texto}</Pastilla>
            {o.payment_method && <Pastilla>{METODO_PAGO[o.payment_method] ?? o.payment_method}</Pastilla>}
            {cancelado ? <Pastilla tono="critico">Cancelado</Pastilla> : <Pastilla tono={prep?.tono}>{prep?.texto}</Pastilla>}
          </div>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {fechaLarga.format(o.processed_at)} · {ORIGEN[o.source_name] ?? o.source_name}
            {cancelado && o.cancel_reason && ` · Cancelado: ${MOTIVOS_CANCELACION[o.cancel_reason] ?? o.cancel_reason}`}
          </p>
        </div>
        <AccionesPedido
          id={o.id}
          pendientePago={!cancelado && o.financial_status === "pending"}
          puedePreparar={!cancelado && quedanSinPreparar}
          puedeCancelar={!cancelado && o.fulfillment_status !== "fulfilled"}
          disponibleReembolso={recibido - reembolsado}
          quedanSinPreparar={quedanSinPreparar}
          disponibleTexto={dinero(recibido - reembolsado)}
        />
      </div>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-5">
          <Tarjeta
            titulo={cancelado ? "Artículos" : (prep?.texto ?? "Artículos")}
            accion={<span className="cifras text-[13px] text-muted-foreground">{lineas.reduce((s, l) => s + l.quantity, 0)} artículos</span>}
            sinRelleno
          >
            <ul className="divide-y border-t">
              {lineas.map((l) => (
                <li key={l.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                  <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
                    {l.image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element -- copia de la URL de la imagen del producto
                      <img src={l.image_url} alt="" className="size-full object-cover" />
                    ) : (
                      <ImageIcon className="size-4 text-muted-foreground" aria-hidden />
                    )}
                  </span>
                  <span className="min-w-0 flex-1">
                    {l.product_id ? (
                      <Link href={`/productos/${l.product_id}`} className="block truncate font-medium hover:underline">
                        {l.title}
                      </Link>
                    ) : (
                      <span className="block truncate font-medium">{l.title}</span>
                    )}
                    <span className="block text-[13px] text-muted-foreground">
                      {[l.variant_title, l.sku && `SKU: ${l.sku}`].filter(Boolean).join(" · ")}
                      {l.fulfilled_quantity > 0 && ` · ${l.fulfilled_quantity} preparado${l.fulfilled_quantity > 1 ? "s" : ""}`}
                      {l.restocked_quantity > 0 && ` · ${l.restocked_quantity} repuesto${l.restocked_quantity > 1 ? "s" : ""}`}
                    </span>
                  </span>
                  <span className="cifras text-muted-foreground">
                    {dinero(l.unit_price_cents)} × {l.quantity}
                  </span>
                  <span className="cifras w-24 text-right">{dinero(Number(l.unit_price_cents) * l.quantity)}</span>
                </li>
              ))}
            </ul>
            {preparaciones.length > 0 && (
              <div className="grid gap-1 border-t px-5 py-3 text-[13px]">
                {preparaciones.map((f) => (
                  <p key={f.id} className="text-muted-foreground">
                    Preparado el {fechaCorta.format(f.created_at)}
                    {f.tracking_company && ` · ${f.tracking_company}`}
                    {f.tracking_number &&
                      (f.tracking_url ? (
                        <>
                          {" · "}
                          <a href={f.tracking_url} target="_blank" rel="noreferrer noopener" className="font-mono font-medium text-rojo-texto hover:underline">
                            {f.tracking_number}
                          </a>
                        </>
                      ) : (
                        <span className="font-mono"> · {f.tracking_number}</span>
                      ))}
                  </p>
                ))}
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo={pago?.texto ?? "Pago"}>
            <dl className="grid gap-1.5 text-sm">
              <Fila etiqueta="Subtotal" detalle={`${lineas.reduce((s, l) => s + l.quantity, 0)} artículos`} valor={dinero(o.subtotal_cents)} />
              {descuentos.map((d) => (
                <Fila
                  key={d.id}
                  etiqueta={d.discount_class === "shipping" ? "Descuento de envío" : "Descuento"}
                  detalle={d.code ?? d.title}
                  valor={`−${dinero(d.amount_cents)}`}
                />
              ))}
              <Fila etiqueta="Envío" detalle={envio?.title} valor={envio ? dinero(o.shipping_cents) : "—"} />
              {o.tax_lines.map((t) => (
                <Fila
                  key={t.title}
                  etiqueta={o.taxes_included ? "Impuestos incluidos" : "Impuestos"}
                  detalle={`${t.title} ${(t.rate * 100).toLocaleString("es-ES")} %`}
                  valor={dinero(t.amount_cents)}
                />
              ))}
              <div className="mt-1 flex justify-between border-t pt-2 font-semibold">
                <dt>Total</dt>
                <dd className="cifras">{dinero(o.total_cents)}</dd>
              </div>
              <div className="mt-1 grid gap-1.5 border-t pt-2">
                {o.payment_method && <Fila etiqueta="Método de pago" valor={METODO_PAGO[o.payment_method] ?? o.payment_method} />}
                <Fila etiqueta="Pagado por el cliente" valor={dinero(recibido)} />
                {reembolsado > 0 && <Fila etiqueta="Reembolsado" valor={`−${dinero(reembolsado)}`} />}
                <Fila etiqueta="Neto" valor={dinero(recibido - reembolsado)} />
              </div>
            </dl>
          </Tarjeta>

          <Tarjeta titulo="Cronología">
            <FormComentario id={o.id} />
            <ol className="relative grid gap-4 border-l pl-5">
              {eventos.map((e) => (
                <li key={e.id} className="relative text-sm">
                  <span
                    aria-hidden
                    className={`absolute top-1.5 -left-[25px] size-2.5 rounded-full border-2 border-card ${e.is_comment || e.critical ? "bg-primary" : "bg-tinta"}`}
                  />
                  <p className={e.is_comment ? "rounded-lg bg-muted px-3 py-2 whitespace-pre-wrap" : e.critical ? "rounded-lg bg-rojo-suave px-3 py-2 font-medium text-rojo-texto" : ""}>{e.message}</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">
                    {fechaCorta.format(e.created_at)}
                    {e.author_type === "staff" && (e.author_id === yo ? " · Tú" : " · Personal de la tienda")}
                    {e.author_type === "system" && " · Konpify"}
                    {e.author_type === "api" && e.kind.startsWith("delivery.") && " · App de reparto"}
                  </p>
                </li>
              ))}
            </ol>
          </Tarjeta>
        </div>

        <div className="grid gap-5">
          {!cancelado && (
            <Tarjeta titulo={recogida ? "Recogida" : "Entrega"}>
              <EntregaPedido id={o.id} pasos={pasosEntrega} actual={pasoActual} />
            </Tarjeta>
          )}
          {!cancelado && !recogida && (o.delivery_status !== "delivered" || entrega) && (
            <Tarjeta titulo="Repartidor">
              <RepartoPedido
                key={`${entrega?.courier_id ?? ""}-${entrega?.status ?? ""}`}
                id={o.id}
                repartidores={o.delivery_status === "delivered" ? [] : repartidores.map((r) => ({ id: r.id, nombre: r.name, enCurso: r.en_curso }))}
                entrega={
                  entrega
                    ? {
                        estado: entrega.status,
                        repartidorId: entrega.courier_id,
                        repartidor: entrega.repartidor,
                        telefono: entrega.phone,
                        viva: (VIVAS as readonly string[]).includes(entrega.status),
                        horas: horasReparto,
                        motivo: entrega.fail_reason ?? entrega.reject_reason,
                        cobro: entrega.collected_method
                          ? `Cobró ${dinero(entrega.collected_amount_cents ?? 0)} ${METODO_COBRO[entrega.collected_method] ?? ""}`
                          : null,
                      }
                    : null
                }
              />
            </Tarjeta>
          )}
          <Tarjeta titulo="Notas">
            <FormNotas id={o.id} nota={o.note} etiquetas={o.tags} />
          </Tarjeta>

          <Tarjeta titulo="Cliente">
            {o.customer_id ? (
              <div className="text-sm">
                <Link href={`/clientes/${o.customer_id}`} className="font-medium text-rojo-texto hover:underline">
                  {o.cliente_nombre ?? o.email ?? "Ver cliente"}
                </Link>
                {o.cliente_pedidos !== null && (
                  <p className="text-[13px] text-muted-foreground">
                    {o.cliente_pedidos} {o.cliente_pedidos === 1 ? "pedido" : "pedidos"}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">Sin cliente guardado</p>
            )}
            <div className="grid gap-0.5 text-sm">
              <p className="text-[13px] font-medium">Información de contacto</p>
              <p className="break-all text-muted-foreground">{o.email ?? "Sin email"}</p>
              {o.phone && <p className="text-muted-foreground">{o.phone}</p>}
            </div>
            <div className="grid gap-0.5 text-sm">
              <p className="text-[13px] font-medium">Dirección de envío</p>
              {dir ? (
                <address className="text-muted-foreground not-italic">
                  {[`${dir.first_name ?? ""} ${dir.last_name ?? ""}`.trim(), dir.company, dir.address1, dir.address2, `${dir.zip ?? ""} ${dir.city ?? ""}`.trim(), dir.province, PAISES[dir.country_code] ?? dir.country_code]
                    .filter(Boolean)
                    .map((t, i) => (
                      <span key={i} className="block">
                        {t}
                      </span>
                    ))}
                </address>
              ) : (
                <p className="text-muted-foreground">No necesita envío</p>
              )}
            </div>
          </Tarjeta>

          {o.tags.length > 0 && (
            <Tarjeta titulo="Etiquetas">
              <div className="flex flex-wrap gap-1.5">
                {o.tags.map((t) => (
                  <Pastilla key={t}>{t}</Pastilla>
                ))}
              </div>
            </Tarjeta>
          )}
        </div>
      </div>
    </>
  );
}

function Fila({ etiqueta, detalle, valor }: { etiqueta: string; detalle?: string; valor: string }) {
  return (
    <div className="grid grid-cols-[1fr_auto] gap-3 sm:grid-cols-[160px_1fr_auto]">
      <dt>{etiqueta}</dt>
      <dd className="hidden text-muted-foreground sm:block">{detalle}</dd>
      <dd className="cifras text-right">{valor}</dd>
    </div>
  );
}

import { InboxIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { comoUsuario } from "@/lib/db/sesion";
import { FILTROS_PEDIDOS, type FiltroPedidos } from "@/lib/pedidos/estados";
import { tiendaActiva } from "@/lib/tiendas";
import { cn } from "@/lib/utils";
import { TablaPedidos } from "./tabla-pedidos";

export const metadata: Metadata = { title: "Pedidos" };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default function Pedidos({ searchParams }: { searchParams: Params }) {
  return (
    <Pagina
      titulo="Pedidos"
      acciones={
        <>
          <Button variant="outline" asChild>
            <a href="/api/panel/exportar/pedidos" download>
              Exportar
            </a>
          </Button>
          <Button variant="outline" asChild>
            <Link href="/pedidos/borradores">Borradores</Link>
          </Button>
          <Button asChild>
            <Link href="/pedidos/nuevo">Crear pedido</Link>
          </Button>
        </>
      }
    >
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

type Fila = {
  id: string;
  name: string;
  processed_at: Date;
  cliente: string | null;
  total_cents: string;
  financial_status: string;
  payment_method: string | null;
  fulfillment_status: string;
  cancelled_at: Date | null;
  closed_at: Date | null;
  source_name: string;
  articulos: number;
};

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });

async function Lista({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const filtro: FiltroPedidos = typeof sp.estado === "string" && sp.estado in FILTROS_PEDIDOS ? (sp.estado as FiltroPedidos) : "todos";
  const numero = q.replace(/^#/, "");

  const filas = await comoUsuario(
    (tx) => tx<Fila[]>`
      select o.id, o.name, o.processed_at, o.total_cents, o.financial_status, o.payment_method, o.fulfillment_status, o.cancelled_at, o.closed_at, o.source_name,
        coalesce(nullif(btrim(c.first_name || ' ' || c.last_name), ''), c.email, o.email, nullif(btrim(concat(o.shipping_address ->> 'first_name', ' ', o.shipping_address ->> 'last_name')), '')) as cliente,
        (select coalesce(sum(quantity), 0)::int from public.order_line_items l where l.order_id = o.id) as articulos
      from public.orders o left join public.customers c on c.id = o.customer_id
      where o.store_id = ${tienda.id}
        ${filtro === "sin-preparar" ? tx`and o.fulfillment_status in ('unfulfilled', 'partially_fulfilled') and o.cancelled_at is null and o.closed_at is null` : tx``}
        ${filtro === "sin-pagar" ? tx`and o.financial_status in ('pending', 'authorized', 'partially_paid') and o.cancelled_at is null` : tx``}
        ${filtro === "abiertos" ? tx`and o.closed_at is null and o.cancelled_at is null` : tx``}
        ${filtro === "cancelados" ? tx`and o.cancelled_at is not null` : tx``}
        ${filtro === "archivados" ? tx`and o.closed_at is not null and o.cancelled_at is null` : tx``}
        ${
          q
            ? tx`and (${/^\d+$/.test(numero) ? tx`o.number = ${Number(numero)} or` : tx``}
                o.email ilike ${"%" + q + "%"} or c.first_name ilike ${"%" + q + "%"} or c.last_name ilike ${"%" + q + "%"}
                or exists (select 1 from public.order_line_items l where l.order_id = o.id and (l.title ilike ${"%" + q + "%"} or l.sku ilike ${"%" + q + "%"})))`
            : tx``
        }
      order by o.processed_at desc limit 250`,
  );

  if (filas.length === 0 && !q && filtro === "todos") {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <InboxIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Aún no hay pedidos</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">
          Los de la tienda llegarán con el checkout de Stripe (bloque 6). Mientras, puedes crear pedidos manuales: ventas por teléfono, en persona o por transferencia.
        </p>
        <Button asChild className="mt-5">
          <Link href="/pedidos/nuevo">Crear pedido</Link>
        </Button>
      </section>
    );
  }

  const enlace = (estado: FiltroPedidos) => {
    const p = new URLSearchParams();
    if (estado !== "todos") p.set("estado", estado);
    if (q) p.set("q", q);
    const s = p.toString();
    return s ? `/pedidos?${s}` : "/pedidos";
  };

  return (
    <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <nav aria-label="Filtros" className="flex gap-1 overflow-x-auto border-b px-2 pt-2">
        {(Object.keys(FILTROS_PEDIDOS) as FiltroPedidos[]).map((k) => (
          <Link
            key={k}
            href={enlace(k)}
            aria-current={filtro === k ? "page" : undefined}
            className={cn(
              "rounded-t-md px-3 py-1.5 text-[13px] font-medium whitespace-nowrap",
              filtro === k ? "border-b-2 border-tinta text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {FILTROS_PEDIDOS[k]}
          </Link>
        ))}
      </nav>
      <form role="search" className="flex items-center gap-2 border-b px-3 py-2">
        {filtro !== "todos" && <input type="hidden" name="estado" value={filtro} />}
        <input
          type="search"
          name="q"
          defaultValue={q}
          aria-label="Buscar pedidos"
          placeholder="Buscar por número, cliente, email, producto o SKU"
          className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
        />
      </form>
      {filas.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-medium">No hay pedidos que coincidan</p>
          <Link href="/pedidos" className="mt-1 inline-block text-[13px] font-medium text-rojo-texto hover:underline">
            Ver todos
          </Link>
        </div>
      ) : (
        <TablaPedidos
          key={filas.map((f) => f.id).join()}
          esDueno={tienda.role === "owner"}
          filas={filas.map((o) => ({
            id: o.id,
            name: o.name,
            fecha: fecha.format(o.processed_at),
            cliente: o.cliente,
            total: formatoDinero(Number(o.total_cents), tienda.currency, tienda.locale),
            financial_status: o.financial_status,
            payment_method: o.payment_method,
            fulfillment_status: o.fulfillment_status,
            cancelado: o.cancelled_at !== null,
            archivado: o.closed_at !== null && o.cancelled_at === null,
            source_name: o.source_name,
            articulos: o.articulos,
          }))}
        />
      )}
    </section>
  );
}

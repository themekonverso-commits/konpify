import { UsersIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { PAISES } from "@/lib/clientes/esquemas";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { TablaClientes } from "./tabla-clientes";

export const metadata: Metadata = { title: "Clientes" };

export default function Clientes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <Pagina
      titulo="Clientes"
      acciones={
        <>
          <Button variant="outline" asChild>
            <a href="/api/panel/exportar/clientes" download>
              Exportar
            </a>
          </Button>
          <Button asChild>
            <Link href="/clientes/nuevo">Agregar cliente</Link>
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
  nombre: string;
  email: string | null;
  email_marketing_state: string;
  ciudad: string | null;
  pais: string | null;
  orders_count: number;
  amount_spent_cents: string;
  updated_at: Date;
  tags: string[];
};

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" });

async function Lista({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const q = typeof sp.q === "string" ? sp.q.trim().slice(0, 100) : "";
  const filas = await comoUsuario(
    (tx) => tx<Fila[]>`
      select c.id, nullif(btrim(c.first_name || ' ' || c.last_name), '') as nombre, c.email, c.email_marketing_state,
        a.city as ciudad, a.country_code as pais, c.orders_count, c.amount_spent_cents, c.updated_at, c.tags
      from public.customers c left join public.customer_addresses a on a.id = c.default_address_id
      where c.store_id = ${tienda.id}
        ${q ? tx`and (c.first_name ilike ${"%" + q + "%"} or c.last_name ilike ${"%" + q + "%"} or c.email ilike ${"%" + q + "%"} or c.phone like ${"%" + q.replace(/\D/g, "") + "%"} or ${q}::text = any(c.tags))` : tx``}
      order by c.updated_at desc limit 250`,
  );

  if (filas.length === 0 && !q) {
    return (
      <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-14 text-center shadow-xs">
        <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
          <UsersIcon className="size-5" aria-hidden />
        </span>
        <h2 className="mt-3 text-base font-semibold">Aún no hay clientes</h2>
        <p className="mt-1 max-w-sm text-sm text-muted-foreground">Aparecerán solos al llegar pedidos. También puedes añadirlos a mano.</p>
        <Button asChild className="mt-5">
          <Link href="/clientes/nuevo">Agregar cliente</Link>
        </Button>
      </section>
    );
  }

  return (
    <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
      <form role="search" className="flex items-center gap-2 border-b px-3 py-2">
        <input
          type="search"
          name="q"
          defaultValue={q}
          aria-label="Buscar clientes"
          placeholder="Buscar por nombre, email, teléfono o etiqueta"
          className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
        />
      </form>
      {filas.length === 0 ? (
        <div className="px-5 py-12 text-center">
          <p className="text-sm font-medium">No hay clientes que coincidan</p>
          <Link href="/clientes" className="mt-1 inline-block text-[13px] font-medium text-rojo-texto hover:underline">
            Borrar búsqueda
          </Link>
        </div>
      ) : (
        <TablaClientes
          key={filas.map((c) => c.id).join()}
          filas={filas.map((c) => ({
            id: c.id,
            nombre: c.nombre ?? c.email ?? "Sin nombre",
            email: c.email,
            suscrito: c.email_marketing_state === "subscribed",
            ubicacion: c.ciudad ? `${c.ciudad}, ${PAISES[c.pais ?? ""] ?? c.pais}` : "—",
            pedidos: c.orders_count,
            gastado: formatoDinero(Number(c.amount_spent_cents), tienda.currency, tienda.locale),
            actualizado: fecha.format(c.updated_at),
            etiquetas: c.tags,
          }))}
        />
      )}
    </section>
  );
}

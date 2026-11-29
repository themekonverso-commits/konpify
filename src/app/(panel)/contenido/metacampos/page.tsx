import { ChevronRightIcon, ListPlusIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { DUENOS, type SlugDueno } from "@/lib/metacampos/duenos";
import { nombreTipo } from "@/lib/metacampos/tipos";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Metacampos" };

/** Dónde se rellena el valor de cada tipo de dueño. */
const DONDE: Record<SlugDueno, { texto: string; href: string }> = {
  productos: { texto: "en la ficha de cada producto, tarjeta «Metacampos»", href: "/productos" },
  variantes: { texto: "en la ficha del producto, en cada variante", href: "/productos" },
  colecciones: { texto: "en la ficha de cada colección", href: "/productos/colecciones" },
  clientes: { texto: "en la ficha de cada cliente", href: "/clientes" },
  pedidos: { texto: "por la API (los pedidos no se editan a mano)", href: "/pedidos" },
};

export default function Metacampos() {
  return (
    <Pagina
      titulo="Metacampos"
      descripcion="Campos propios que añades a productos, variantes, colecciones, clientes y pedidos. Aquí defines los campos; el valor se rellena en la ficha de cada uno."
      acciones={
        <Button variant="outline" asChild>
          <Link href="/configuracion/datos-personalizados">Configuración</Link>
        </Button>
      }
    >
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Lista />
      </Suspense>
    </Pagina>
  );
}

type Definicion = { id: string; owner_type: string; namespace: string; key: string; name: string; type: string; storefront_access: boolean; con_valor: number };

async function Lista() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;

  const { definiciones, totales } = await comoUsuario(async (tx) => ({
    definiciones: await tx<Definicion[]>`
      select d.id, d.owner_type, d.namespace, d.key, d.name, d.type, d.storefront_access,
        (select count(*)::int from public.metafields m where m.definition_id = d.id) as con_valor
      from public.metafield_definitions d
      where d.store_id = ${tienda.id}
      order by d.pinned_position nulls last, d.name`,
    totales: (
      await tx<{ productos: number; variantes: number; colecciones: number; clientes: number; pedidos: number }[]>`
        select
          (select count(*)::int from public.products where store_id = ${tienda.id}) as productos,
          (select count(*)::int from public.product_variants where store_id = ${tienda.id}) as variantes,
          (select count(*)::int from public.collections where store_id = ${tienda.id}) as colecciones,
          (select count(*)::int from public.customers where store_id = ${tienda.id}) as clientes,
          (select count(*)::int from public.orders where store_id = ${tienda.id}) as pedidos`
    )[0],
  }));

  return (
    <div className="grid gap-5">
      {(Object.keys(DUENOS) as SlugDueno[]).map((slug) => {
        const dueno = DUENOS[slug];
        const propias = definiciones.filter((d) => d.owner_type === dueno.tipo);
        const total = totales[slug];
        return (
          <section key={slug} className="overflow-hidden rounded-xl border bg-card shadow-xs">
            <header className="flex flex-wrap items-start justify-between gap-3 border-b px-5 py-3.5">
              <div className="min-w-0">
                <h2 className="text-sm font-semibold">
                  {dueno.nombre} <span className="cifras font-normal text-muted-foreground">· {propias.length}</span>
                </h2>
                <p className="mt-0.5 text-[13px] text-muted-foreground">
                  El valor se rellena{" "}
                  <Link href={DONDE[slug].href} className="font-medium text-rojo-texto hover:underline">
                    {DONDE[slug].texto}
                  </Link>
                  .
                </p>
              </div>
              <Button size="sm" variant="outline" asChild>
                <Link href={`/configuracion/datos-personalizados/${slug}/nueva`}>
                  <ListPlusIcon aria-hidden /> Agregar campo
                </Link>
              </Button>
            </header>
            {propias.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">Aún no hay campos para {dueno.nombre.toLowerCase()}.</p>
            ) : (
              <ul className="divide-y">
                {propias.map((d) => (
                  <li key={d.id}>
                    <Link
                      href={`/configuracion/datos-personalizados/${slug}/${d.id}`}
                      className="flex flex-wrap items-center gap-x-4 gap-y-1 px-5 py-3 text-sm outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="font-medium">{d.name}</span>
                        <span className="block font-mono text-[12px] text-muted-foreground">
                          {d.namespace}.{d.key}
                        </span>
                      </span>
                      <span className="text-[13px] text-muted-foreground">{nombreTipo(d.type)}</span>
                      {!d.storefront_access && <Pastilla>Solo en el panel</Pastilla>}
                      <span className="cifras w-40 text-right text-[13px] text-muted-foreground">
                        {total === 0 ? "—" : `Rellenado en ${d.con_valor} de ${total}`}
                      </span>
                      <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

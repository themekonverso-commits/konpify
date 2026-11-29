import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { PAISES } from "@/lib/clientes/esquemas";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { BotonEliminarFila, FormImpuesto, FormTarifa } from "./envio-cliente";

export const metadata: Metadata = { title: "Envío e impuestos" };

export default function EnvioImpuestos() {
  return (
    <Pagina titulo="Envío e impuestos" descripcion="Lo mínimo para que el checkout calcule el total. Sin IVA por categoría ni regímenes especiales.">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const esDueno = tienda.role === "owner";
  const { tarifas, impuestos } = await comoUsuario(async (tx) => ({
    tarifas: await tx<{ id: string; name: string; price_cents: string; country_codes: string[]; min_subtotal_cents: string | null }[]>`
      select id, name, price_cents, country_codes, min_subtotal_cents from public.shipping_rates
      where store_id = ${tienda.id} order by position, price_cents`,
    impuestos: await tx<{ id: string; country_code: string; name: string; rate: string; applies_to_shipping: boolean }[]>`
      select id, country_code, name, rate, applies_to_shipping from public.tax_rates where store_id = ${tienda.id} order by country_code`,
  }));
  const dinero = (c: string | number) => formatoDinero(Number(c), tienda.currency, tienda.locale);

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Tarifas de envío</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">En el checkout se ofrecen las que encajan con el país y el subtotal del pedido.</p>
        </header>
        {tarifas.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">Sin tarifas: los pedidos con productos físicos no se podrán cobrar hasta que añadas una.</p>
        ) : (
          <ul className="divide-y">
            {tarifas.map((t) => (
              <li key={t.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{t.name}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {t.country_codes.map((c) => PAISES[c] ?? c).join(", ")}
                    {t.min_subtotal_cents !== null && ` · pedidos desde ${dinero(t.min_subtotal_cents)}`}
                  </span>
                </span>
                <span className="cifras font-medium">{Number(t.price_cents) === 0 ? "Gratis" : dinero(t.price_cents)}</span>
                {esDueno && <BotonEliminarFila tipo="tarifa" id={t.id} nombre={t.name} />}
              </li>
            ))}
          </ul>
        )}
        {esDueno && <FormTarifa moneda={tienda.currency} />}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Impuestos</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Un tipo por país de envío. Los precios de la tienda {tienda.taxes_included ? "incluyen" : "no incluyen"} impuestos (Configuración › General).
          </p>
        </header>
        {impuestos.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">Sin impuestos configurados: el checkout no añadirá ninguno.</p>
        ) : (
          <ul className="divide-y">
            {impuestos.map((i) => (
              <li key={i.id} className="flex flex-wrap items-center gap-3 px-5 py-3 text-sm">
                <span className="min-w-0 flex-1">
                  <span className="font-medium">{PAISES[i.country_code] ?? i.country_code}</span>
                  <span className="block text-[13px] text-muted-foreground">
                    {i.name} · {i.applies_to_shipping ? "también al envío" : "no se aplica al envío"}
                  </span>
                </span>
                <span className="cifras font-medium">{(Number(i.rate) * 100).toLocaleString("es-ES")} %</span>
                {esDueno && <BotonEliminarFila tipo="impuesto" id={i.id} nombre={i.name} />}
              </li>
            ))}
          </ul>
        )}
        {esDueno && <FormImpuesto />}
      </section>

      <p className="text-[13px] text-muted-foreground">
        Los tipos de IVA y las obligaciones fiscales dependen de tu situación: confírmalos con tu asesoría antes de cobrar de verdad.
      </p>
    </div>
  );
}

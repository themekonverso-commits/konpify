import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Button } from "@/components/ui/button";
import { ControlesPanel } from "@/components/estadisticas/controles";
import { Tarjeta } from "@/components/estadisticas/tarjeta";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { cargarPanel, leerPeriodo } from "@/lib/informes/panel";
import { tiendaActiva } from "@/lib/tiendas";

export const metadata: Metadata = { title: "Estadísticas" };

type Params = Promise<Record<string, string | string[] | undefined>>;

export default function Estadisticas({ searchParams }: { searchParams: Params }) {
  return (
    <Pagina
      titulo="Estadísticas"
      descripcion="Cómo va tu tienda: ventas, pedidos, visitas y clientes. Toca ⓘ en cada tarjeta para ver qué mide y su fórmula."
      className="max-w-[1400px]"
      acciones={
        <>
          <Button variant="outline" asChild>
            <Link href="/estadisticas/en-vivo">Vista en tiempo real</Link>
          </Button>
          <Button asChild>
            <Link href="/estadisticas/informes">Informes</Link>
          </Button>
        </>
      }
    >
      <Suspense fallback={<Esqueleto />}>
        <Panel searchParams={searchParams} />
      </Suspense>
    </Pagina>
  );
}

function Esqueleto() {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
      {Array.from({ length: 8 }, (_, i) => (
        <div key={i} className={`h-40 animate-pulse rounded-xl bg-card shadow-xs ${i >= 4 ? "md:col-span-2" : ""}`} />
      ))}
    </div>
  );
}

async function Panel({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const sp = await searchParams;
  const { rango, comparar } = leerPeriodo(typeof sp.r === "string" ? sp.r : undefined, typeof sp.c === "string" ? sp.c : undefined);
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: tienda.timezone });
  const actualizado = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit", timeZone: tienda.timezone });
  const tarjetas = await cargarPanel(tienda, rango, comparar, hoy);
  return (
    <>
      <ControlesPanel rango={rango} comparar={comparar} hoy={hoy} actualizado={actualizado} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {tarjetas.map((t) => (
          <Tarjeta key={t.id} t={t} moneda={tienda.currency} idioma={tienda.locale} />
        ))}
      </div>
    </>
  );
}

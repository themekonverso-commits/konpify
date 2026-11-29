import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { datosEnVivo } from "@/lib/informes/servidor";
import { tiendaActiva } from "@/lib/tiendas";
import { PanelEnVivo, type DatosEnVivo } from "./panel-en-vivo";

export const metadata: Metadata = { title: "Vista en tiempo real" };

export default function EnVivo() {
  return (
    <Pagina titulo="Vista en tiempo real" descripcion="Lo que pasa ahora en tu tienda. Se actualiza solo cada 10 segundos." className="max-w-[1200px]">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const r = (await datosEnVivo(tienda)) as unknown as DatosEnVivo;
  return <PanelEnVivo inicial={r} moneda={tienda.currency} idioma={tienda.locale} />;
}

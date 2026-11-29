import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import { tiendaActiva } from "@/lib/tiendas";
import { FormGeneral } from "./form-general";

export const metadata: Metadata = { title: "General" };

export default function General() {
  return (
    <Pagina titulo="General" descripcion="Datos básicos de la tienda y desde qué webs puede llamarse a su API.">
      <Suspense fallback={<div className="h-96 max-w-3xl animate-pulse rounded-xl bg-card shadow-xs" />}>
        <ContenidoGeneral />
      </Suspense>
    </Pagina>
  );
}

async function ContenidoGeneral() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  return (
    <FormGeneral
      esDueno={tienda.role === "owner"}
      tienda={{
        nombre: tienda.name,
        slug: tienda.slug,
        moneda: tienda.currency,
        idioma: tienda.locale,
        zona: tienda.timezone,
        prefijo: tienda.order_prefix,
        impuestosIncluidos: tienda.taxes_included,
        origenes: tienda.allowed_origins,
        dominio: tienda.public_domain ?? "",
      }}
    />
  );
}

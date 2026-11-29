import type { Metadata } from "next";
import { Suspense } from "react";
import { SinTienda } from "@/components/panel/sin-tienda";
import { opcionesPedido } from "@/lib/pedidos/opciones";
import { tiendaActiva } from "@/lib/tiendas";
import { FormPedido } from "./form-pedido";

export const metadata: Metadata = { title: "Crear pedido" };

export default function NuevoPedido() {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </div>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;

  const { variantes, clientes, tarifas } = await opcionesPedido(tienda);
  return <FormPedido variantes={variantes} clientes={clientes} tarifas={tarifas} moneda={tienda.currency} idioma={tienda.locale} />;
}

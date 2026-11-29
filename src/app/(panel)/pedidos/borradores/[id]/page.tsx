import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { Suspense } from "react";
import { z } from "zod";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { SinTienda } from "@/components/panel/sin-tienda";
import type { DireccionEntrada } from "@/lib/clientes/esquemas";
import { comoUsuario } from "@/lib/db/sesion";
import { eliminarBorrador } from "@/lib/pedidos/acciones";
import { opcionesPedido } from "@/lib/pedidos/opciones";
import { tiendaActiva } from "@/lib/tiendas";
import { FormPedido } from "../../nuevo/form-pedido";

export const metadata: Metadata = { title: "Borrador" };

export default function EditarBorrador({ params }: { params: Promise<{ id: string }> }) {
  return (
    <div className="mx-auto w-full max-w-[1100px] px-4 py-6 md:px-8 md:py-8">
      <Suspense fallback={<div className="h-[500px] animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido params={params} />
      </Suspense>
    </div>
  );
}

type Borrador = {
  id: string;
  name: string;
  status: string;
  completed_order_id: string | null;
  customer_id: string | null;
  email: string | null;
  shipping_address: Record<string, string> | null;
  shipping_rate_id: string | null;
  lines: { variant_id: string; quantity: number }[];
  note: string;
  tags: string[];
};

async function Contenido({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;

  const [b] = await comoUsuario((tx) => tx<Borrador[]>`select * from public.draft_orders where id = ${id} and store_id = ${tienda.id}`);
  if (!b) notFound();
  if (b.status !== "open") redirect(b.completed_order_id ? `/pedidos/${b.completed_order_id}` : "/pedidos/borradores");

  const { variantes, clientes, tarifas } = await opcionesPedido(tienda);
  const a = b.shipping_address;
  const direccion: Partial<DireccionEntrada> | null = a
    ? {
        nombre: a.first_name ?? "",
        apellido: a.last_name ?? "",
        empresa: a.company ?? "",
        direccion1: a.address1 ?? "",
        direccion2: a.address2 ?? "",
        ciudad: a.city ?? "",
        provincia: a.province ?? "",
        codigoPostal: a.zip ?? "",
        pais: a.country_code ?? "ES",
      }
    : null;

  return (
    <FormPedido
      key={b.id}
      variantes={variantes}
      clientes={clientes}
      tarifas={tarifas}
      moneda={tienda.currency}
      idioma={tienda.locale}
      borrador={{
        id: b.id,
        name: b.name,
        // Las líneas de productos que ya no existen se descartan al abrir el borrador.
        lineas: b.lines.filter((l) => variantes.some((v) => v.id === l.variant_id)),
        cliente: b.customer_id,
        email: b.email,
        direccion,
        tarifa: b.shipping_rate_id,
        nota: b.note,
        etiquetas: b.tags,
      }}
      acciones={
        <ConfirmarEliminacion
          titulo={`¿Eliminar el borrador ${b.name}?`}
          descripcion="Se borra el borrador. No afecta a ningún pedido ni a las existencias."
          accion={eliminarBorrador.bind(null, b.id)}
        />
      }
    />
  );
}

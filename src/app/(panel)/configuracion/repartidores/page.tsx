import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { centimosATexto, formatoDinero } from "@/lib/catalogo/formato";
import { VEHICULOS } from "@/lib/reparto/estados";
import { tiendaActiva } from "@/lib/tiendas";
import { BotonActivar, FormAjustes, FormPago, FormRepartidor } from "./repartidores-cliente";

export const metadata: Metadata = { title: "Repartidores" };

export default function Repartidores() {
  return (
    <Pagina titulo="Repartidores" descripcion="Quién reparte los pedidos a domicilio y cómo se conecta su app.">
      <Suspense fallback={<div className="h-96 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

type Repartidor = { id: string; name: string; phone: string | null; email: string; vehicle: string; active: boolean; online: boolean; vinculado: boolean; en_curso: number; entregadas: number; ganado_30: number };
type Ajustes = { ready_on: string; clerk_issuer: string | null; clerk_jwks_url: string | null; clerk_authorized_parties: string[]; start_label: string | null; start_lat: number | null; start_lng: number | null; courier_fee_cents: number };

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const esDueno = tienda.role === "owner";
  const { repartidores, ajustes } = await comoUsuario(async (tx) => ({
    repartidores: await tx<Repartidor[]>`
      select c.id, c.name, c.phone, c.email, c.vehicle, c.active, c.online, c.clerk_user_id is not null as vinculado,
        (select count(*)::int from public.deliveries d where d.courier_id = c.id and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')) as en_curso,
        (select count(*)::int from public.deliveries d where d.courier_id = c.id and d.status = 'entregada') as entregadas,
        (select coalesce(sum(d.courier_fee_cents), 0)::int from public.deliveries d
          where d.courier_id = c.id and d.status = 'entregada' and d.delivered_at > now() - interval '30 days') as ganado_30
      from public.couriers c where c.store_id = ${tienda.id} order by c.active desc, c.name`,
    ajustes: (await tx<Ajustes[]>`
      select ready_on, clerk_issuer, clerk_jwks_url, clerk_authorized_parties, start_label, start_lat, start_lng, courier_fee_cents
      from public.store_delivery_settings where store_id = ${tienda.id}`)[0],
  }));

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Repartidores</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Cada uno entra en la app con su email. Los pedidos se le asignan desde el pedido o desde la lista de pedidos.
          </p>
        </header>
        {repartidores.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">Aún no hay repartidores. Añade el primero con su nombre y el email con el que entrará en la app.</p>
        ) : (
          <ul className="divide-y">
            {repartidores.map((r) => (
              <li key={r.id} className="px-5 py-3 text-sm">
                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                  <div className="min-w-0 flex-1">
                    <p className="flex flex-wrap items-center gap-2 font-medium">
                      <span className={r.active ? "" : "text-muted-foreground line-through"}>{r.name}</span>
                      {!r.active && <Pastilla>Desactivado</Pastilla>}
                      {r.active && !r.vinculado && <Pastilla tono="atencion">Aún no ha entrado en la app</Pastilla>}
                      {r.active && r.vinculado && <Pastilla tono={r.online ? "hecho" : "neutro"}>{r.online ? "Conectado" : "Desconectado"}</Pastilla>}
                    </p>
                    <p className="mt-0.5 break-all text-[13px] text-muted-foreground">
                      {[r.email, r.phone, VEHICULOS[r.vehicle] ?? r.vehicle].filter(Boolean).join(" · ")}
                    </p>
                    <p className="cifras mt-0.5 text-[12px] text-muted-foreground">
                      {r.en_curso} en curso · {r.entregadas} {r.entregadas === 1 ? "entregada" : "entregadas"} · {formatoDinero(r.ganado_30, tienda.currency)} ganados en 30 días
                    </p>
                  </div>
                  <BotonActivar id={r.id} nombre={r.name} activo={r.active} enCurso={r.en_curso} />
                </div>
                <FormRepartidor repartidor={{ id: r.id, nombre: r.name, telefono: r.phone ?? "", email: r.email, vehiculo: r.vehicle, activo: r.active }} />
              </li>
            ))}
          </ul>
        )}
        <div className="border-t bg-muted/30 px-5 py-4">
          <p className="mb-3 text-sm font-medium">Añadir repartidor</p>
          <FormRepartidor />
        </div>
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Pago a los repartidores</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Lo que gana cada repartidor por pedido entregado. Lo ve en su app, en «Ganancias».</p>
        </header>
        {esDueno ? (
          <FormPago pago={centimosATexto(ajustes?.courier_fee_cents ?? 0)} />
        ) : (
          <p className="px-5 py-6 text-sm text-muted-foreground">
            {formatoDinero(ajustes?.courier_fee_cents ?? 0, tienda.currency)} por entrega. Solo el dueño de la tienda lo cambia.
          </p>
        )}
      </section>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Ajustes de reparto</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">Cuándo pasa el pedido a «Listo» y los datos con los que la app de reparto demuestra quién es cada repartidor.</p>
        </header>
        {esDueno ? (
          <FormAjustes
            ajustes={{
              listo: ajustes?.ready_on ?? "aceptar",
              emisor: ajustes?.clerk_issuer ?? "",
              jwks: ajustes?.clerk_jwks_url ?? "",
              partes: (ajustes?.clerk_authorized_parties ?? []).join("\n"),
              salida: ajustes?.start_label ?? "",
              lat: ajustes?.start_lat == null ? "" : String(ajustes.start_lat),
              lng: ajustes?.start_lng == null ? "" : String(ajustes.start_lng),
            }}
          />
        ) : (
          <p className="px-5 py-6 text-sm text-muted-foreground">Solo el dueño de la tienda cambia estos ajustes.</p>
        )}
      </section>

      <p className="text-[13px] text-muted-foreground">
        La app necesita además una clave del tipo «App de reparto» (Configuración › Claves de API) y un webhook con los temas
        <span className="font-mono text-[12px]"> deliveries/assigned, deliveries/unassigned</span> y <span className="font-mono text-[12px]">deliveries/updated</span> (Configuración › Webhooks).
      </p>
    </div>
  );
}

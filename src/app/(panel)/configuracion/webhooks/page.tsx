import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { AccionesWebhook, DialogoNuevoWebhook } from "./webhooks-cliente";

export const metadata: Metadata = { title: "Webhooks" };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "short", timeStyle: "medium", timeZone: "Europe/Madrid" });

export default function Webhooks() {
  return (
    <Pagina
      titulo="Webhooks"
      descripcion="Konpify avisa a tu tienda cuando cambia el catálogo, para que actualice su caché al momento."
      acciones={<DialogoNuevoWebhook />}
    >
      <Suspense fallback={<div className="h-60 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  if (tienda.role !== "owner") {
    return <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground shadow-xs">Solo el dueño de la tienda gestiona los webhooks.</p>;
  }
  const { endpoints, entregas } = await comoUsuario(async (tx) => ({
    endpoints: await tx<{ id: string; url: string; topics: string[]; active: boolean; failing_since: Date | null }[]>`
      select id, url, topics, active, failing_since from public.webhook_endpoints where store_id = ${tienda.id} order by created_at`,
    entregas: await tx<{ id: string; topic: string; status: string; attempts: number; last_status_code: number | null; last_error: string | null; created_at: Date; url: string }[]>`
      select d.id, d.topic, d.status, d.attempts, d.last_status_code, d.last_error, d.created_at, e.url
      from public.webhook_deliveries d join public.webhook_endpoints e on e.id = d.endpoint_id
      where d.store_id = ${tienda.id} order by d.created_at desc limit 25`,
  }));

  return (
    <div className="grid gap-6">
      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        {endpoints.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Aún no hay webhooks.</p>
        ) : (
          <ul className="divide-y">
            {endpoints.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate font-mono text-[13px]">{e.url}</p>
                  <p className="mt-0.5 text-[13px] text-muted-foreground">{e.topics.join(" · ")}</p>
                </div>
                {!e.active ? (
                  <Pastilla>Desactivado</Pastilla>
                ) : e.failing_since ? (
                  <Pastilla tono="atencion">Fallando</Pastilla>
                ) : (
                  <Pastilla tono="hecho">Activo</Pastilla>
                )}
                <AccionesWebhook id={e.id} activo={e.active} url={e.url} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
        <h2 className="border-b px-5 py-3.5 text-sm font-semibold">Últimas entregas</h2>
        {entregas.length === 0 ? (
          <p className="px-5 py-8 text-center text-sm text-muted-foreground">Todavía no se ha enviado ningún aviso.</p>
        ) : (
          <table className="w-full min-w-[560px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-b">
                <th className="px-5 py-2 font-medium">Tema</th>
                <th className="px-2 py-2 font-medium">Estado</th>
                <th className="px-2 py-2 font-medium">Respuesta</th>
                <th className="px-2 py-2 pr-5 font-medium">Creado</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {entregas.map((d) => (
                <tr key={d.id}>
                  <td className="px-5 py-2 font-mono text-[13px]">{d.topic}</td>
                  <td className="px-2 py-2">
                    <Pastilla tono={d.status === "delivered" ? "hecho" : d.status === "failed" ? "critico" : "atencion"}>
                      {d.status === "delivered" ? "Entregado" : d.status === "failed" ? "Fallido" : `Pendiente · ${d.attempts} intentos`}
                    </Pastilla>
                  </td>
                  <td className="px-2 py-2 text-[13px] text-muted-foreground">{d.last_status_code ?? d.last_error ?? "—"}</td>
                  <td className="px-2 py-2 pr-5 text-[13px] text-muted-foreground">{fecha.format(d.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

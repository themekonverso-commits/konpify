import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { BotonRevocar, DialogoNuevaClave } from "./claves-cliente";

export const metadata: Metadata = { title: "Claves de API" };

type Clave = {
  id: string;
  kind: "read" | "server" | "public" | "mcp";
  scopes: string[];
  name: string;
  prefix: string;
  last_used_at: Date | null;
  revoked_at: Date | null;
  created_at: Date;
};

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeZone: "Europe/Madrid" });

export default function Claves() {
  return (
    <Pagina
      titulo="Claves de API"
      descripcion="Para conectar tu tienda externa. Guárdalas en variables de entorno, nunca en el código."
      acciones={<DialogoNuevaClave />}
    >
      <div className="grid gap-3 text-[13px] text-muted-foreground sm:grid-cols-2 lg:grid-cols-3">
        <p className="rounded-xl border bg-card p-4 shadow-xs">
          <span className="mb-1 block font-mono text-[11px] tracking-[0.02em] text-foreground">kp_read_…</span>
          <strong className="font-medium text-foreground">Lectura.</strong> Catálogo publicado, metacampos y eventos de visita. Guárdala en el servidor de tu tienda.
        </p>
        <p className="rounded-xl border bg-card p-4 shadow-xs">
          <span className="mb-1 block font-mono text-[11px] tracking-[0.02em] text-foreground">kp_pub_…</span>
          <strong className="font-medium text-foreground">Visitas.</strong> Solo cuenta visitas para la Vista en tiempo real. Va en el código de tu web y solo funciona desde tus orígenes permitidos.
        </p>
        <p className="rounded-xl border bg-card p-4 shadow-xs">
          <span className="mb-1 block font-mono text-[11px] tracking-[0.02em] text-foreground">kp_srv_…</span>
          <strong className="font-medium text-foreground">Servidor.</strong> Crear checkouts y consultar tus pedidos. Solo en el servidor de tu tienda; nunca en el navegador.
        </p>
      </div>
      <Suspense fallback={<div className="mt-5 h-40 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <ListaClaves />
      </Suspense>
    </Pagina>
  );
}

async function ListaClaves() {
  const tienda = await tiendaActiva();
  if (!tienda) {
    return (
      <div className="mt-5">
        <SinTienda />
      </div>
    );
  }
  if (tienda.role !== "owner") {
    return (
      <p className="mt-5 rounded-xl border bg-card p-5 text-sm text-muted-foreground shadow-xs">
        Solo el dueño de la tienda gestiona las claves de API.
      </p>
    );
  }

  const claves = await comoUsuario(
    (tx) => tx<Clave[]>`
      select id, kind, name, prefix, scopes, last_used_at, revoked_at, created_at
      from public.api_keys where store_id = ${tienda.id}
      order by revoked_at is not null, created_at desc
    `,
  );

  return (
    <section className="mt-5 overflow-hidden rounded-xl border bg-card shadow-xs">
        {claves.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-muted-foreground">Aún no hay claves. Crea una para conectar tu tienda.</p>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b text-left text-[13px] text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Nombre</th>
                <th className="px-4 py-2.5 font-medium">Clave</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Creada</th>
                <th className="hidden px-4 py-2.5 font-medium md:table-cell">Último uso</th>
                <th className="px-4 py-2.5 font-medium">
                  <span className="sr-only">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {claves.map((c) => (
                <tr key={c.id} className={c.revoked_at ? "text-muted-foreground" : undefined}>
                  <td className="px-4 py-3">
                    <span className="flex flex-wrap items-center gap-2">
                      {c.name}
                      <Pastilla tono={c.revoked_at ? "neutro" : "hecho"}>
                        {c.revoked_at ? "Revocada" : c.kind === "read" ? "Lectura" : c.kind === "server" ? "Servidor" : c.kind === "public" ? "Visitas" : c.scopes.includes("mcp:write") ? "Asistente · actuar" : "Asistente · consultar"}
                      </Pastilla>
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[13px]">{c.prefix}…</td>
                  <td className="hidden px-4 py-3 md:table-cell">{fecha.format(c.created_at)}</td>
                  <td className="hidden px-4 py-3 md:table-cell">{c.last_used_at ? fecha.format(c.last_used_at) : "Nunca"}</td>
                  <td className="px-4 py-3 text-right">{!c.revoked_at && <BotonRevocar id={c.id} nombre={c.name} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
  );
}

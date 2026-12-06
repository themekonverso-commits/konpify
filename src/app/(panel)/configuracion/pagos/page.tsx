import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { formatoDinero } from "@/lib/catalogo/formato";
import { comoUsuario } from "@/lib/db/sesion";
import { urlPublica } from "@/lib/pagos/stripe";
import { tiendaActiva } from "@/lib/tiendas";
import { BotonDesconectar, BotonResolver, FormularioStripe } from "./pagos-cliente";

export const metadata: Metadata = { title: "Pagos" };

const fecha = new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Madrid" });

const ESTADOS = {
  open: { texto: "Abierto", tono: "neutro" },
  completed: { texto: "Pagado", tono: "hecho" },
  expired: { texto: "Caducado", tono: "neutro" },
  failed: { texto: "Fallido", tono: "neutro" },
  needs_review: { texto: "Pagado sin pedido", tono: "critico" },
} as const;

export default function Pagos() {
  return (
    <Pagina titulo="Pagos" descripcion="Tu cuenta de Stripe cobra los checkouts de tu tienda. Cada tienda usa la suya.">
      <Suspense fallback={<div className="h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Contenido />
      </Suspense>
    </Pagina>
  );
}

async function Contenido() {
  const tienda = await tiendaActiva();
  if (!tienda) return <SinTienda />;
  const { proveedor, checkouts } = await comoUsuario(async (tx) => ({
    proveedor: (
      await tx<{ mode: string; key_kind: string; key_last4: string; account_id: string | null; account_name: string | null; webhook_endpoint_id: string | null; updated_at: Date }[]>`
        select mode, key_kind, key_last4, account_id, account_name, webhook_endpoint_id, updated_at from public.payment_providers where store_id = ${tienda.id}`
    )[0],
    checkouts: await tx<{ id: string; status: keyof typeof ESTADOS; mode: string; email: string | null; currency: string; expected_total_cents: string; amount_paid_cents: string | null; order_id: string | null; error: string | null; created_at: Date }[]>`
      select id, status, mode, email, currency, expected_total_cents, amount_paid_cents, order_id, error, created_at
      from public.checkouts where store_id = ${tienda.id} order by (status = 'needs_review') desc, created_at desc limit 25`,
  }));
  const dueno = tienda.role === "owner";
  const conUrl = urlPublica() !== null;
  const dinero = (c: string | number) => formatoDinero(Number(c), tienda.currency, tienda.locale);
  const revisar = checkouts.filter((k) => k.status === "needs_review");

  return (
    <div className="grid gap-5">
      {revisar.length > 0 && (
        <section className="rounded-xl border border-rojo-texto/30 bg-rojo-suave/40 p-4 text-[13px]">
          <p className="font-semibold text-rojo-texto">
            {revisar.length === 1 ? "1 pago cobrado sin pedido" : `${revisar.length} pagos cobrados sin pedido`}
          </p>
          <p className="mt-1 text-muted-foreground">
            El cliente pagó, pero el pedido no se pudo crear (por ejemplo, se agotó un producto mientras pagaba). Crea el pedido a mano o reembolsa el pago en Stripe, y márcalo como resuelto.
          </p>
        </section>
      )}

      <section className="rounded-xl border bg-card p-5 shadow-xs">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">Stripe</h2>
            {proveedor ? (
              <p className="mt-1 text-[13px] text-muted-foreground">
                {proveedor.account_name ?? proveedor.account_id ?? "Cuenta conectada"} · clave {proveedor.key_kind === "restricted" ? "restringida" : "secreta"} ••••{proveedor.key_last4}
                {" · "}
                {proveedor.webhook_endpoint_id ? "webhook activo" : "sin webhook (solo en local)"}
              </p>
            ) : (
              <p className="mt-1 text-[13px] text-muted-foreground">Sin conectar. Tu tienda no puede cobrar hasta que conectes Stripe.</p>
            )}
          </div>
          {proveedor && (
            <div className="flex items-center gap-2">
              <Pastilla tono={proveedor.mode === "live" ? "hecho" : "atencion"}>{proveedor.mode === "live" ? "Modo real" : "Modo prueba"}</Pastilla>
              {dueno && <BotonDesconectar />}
            </div>
          )}
        </div>
        {dueno ? (
          <FormularioStripe conectado={Boolean(proveedor)} conUrl={conUrl} />
        ) : (
          <p className="mt-4 text-[13px] text-muted-foreground">Solo el dueño de la tienda conecta los pagos.</p>
        )}
      </section>

      <section className="overflow-x-auto rounded-xl border bg-card shadow-xs">
        <header className="px-5 pt-4 pb-2">
          <h2 className="text-sm font-semibold">Últimos checkouts</h2>
          <p className="mt-0.5 text-[13px] text-muted-foreground">
            Los crea tu tienda con <code className="font-mono text-[12px]">POST /checkouts</code>. El pedido aparece cuando Stripe confirma el cobro.
          </p>
        </header>
        {checkouts.length === 0 ? (
          <p className="px-5 pb-5 text-[13px] text-muted-foreground">Todavía no hay ninguno.</p>
        ) : (
          <table className="w-full min-w-[640px] text-sm">
            <thead className="text-left text-[13px] text-muted-foreground">
              <tr className="border-y">
                <th className="px-5 py-2 font-medium">Fecha</th>
                <th className="px-2 py-2 font-medium">Cliente</th>
                <th className="px-2 py-2 font-medium">Estado</th>
                <th className="px-2 py-2 text-right font-medium">Importe</th>
                <th className="px-5 py-2 font-medium">Pedido</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {checkouts.map((k) => (
                <tr key={k.id}>
                  <td className="px-5 py-2.5 text-muted-foreground">
                    {fecha.format(k.created_at)}
                    {k.mode === "test" && <span className="ml-1.5 font-mono text-[11px] uppercase">prueba</span>}
                  </td>
                  <td className="px-2 py-2.5">{k.email ?? "—"}</td>
                  <td className="px-2 py-2.5">
                    <Pastilla tono={ESTADOS[k.status].tono}>{ESTADOS[k.status].texto}</Pastilla>
                    {k.status === "needs_review" && k.error && <span className="mt-1 block max-w-xs text-[12px] text-muted-foreground">{k.error}</span>}
                  </td>
                  <td className="cifras px-2 py-2.5 text-right">{dinero(k.amount_paid_cents ?? k.expected_total_cents)}</td>
                  <td className="px-5 py-2.5">
                    {k.order_id ? (
                      <Link href={`/pedidos/${k.order_id}`} className="font-medium text-rojo-texto hover:underline">
                        Ver pedido
                      </Link>
                    ) : k.status === "needs_review" ? (
                      <BotonResolver id={k.id} />
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}

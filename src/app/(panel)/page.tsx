import { CheckIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { SinTienda } from "@/components/panel/sin-tienda";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { GraficaLinea } from "@/components/panel/grafica-linea";
import { formatoDinero } from "@/lib/catalogo/formato";
import { ejecutar, esquemaConsulta, type Resultado } from "@/lib/informes/motor";
import { resolverRango, textoRango, variacion } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Inicio" };

type Params = Promise<Record<string, string | string[] | undefined>>;

const PERIODOS = { hoy: { texto: "Hoy", atajo: "hoy" }, "7d": { texto: "7 días", atajo: "ult7" }, "30d": { texto: "30 días", atajo: "ult30" }, "90d": { texto: "90 días", atajo: "ult90" } } as const;
type Periodo = keyof typeof PERIODOS;

export default function Inicio({ searchParams }: { searchParams: Params }) {
  return (
    <Pagina titulo="Inicio" descripcion="Resumen de tu tienda.">
      <Suspense fallback={<div className="h-80 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <Metricas searchParams={searchParams} />
      </Suspense>
      <Suspense fallback={<div className="mt-6 h-72 animate-pulse rounded-xl bg-card shadow-xs" />}>
        <PasosPuestaEnMarcha />
      </Suspense>
    </Pagina>
  );
}

/** «+12 %», «−3 %» o null si el periodo anterior no tiene base para comparar. */
function variacionTexto(actual: number | null, anterior: number | null): string | null {
  const v = variacion(actual, anterior);
  return v ? v.texto.replace("↑", "+").replace("↓", "−") : null;
}

/**
 * Métricas del inicio, del MISMO motor que Estadísticas e Informes: así las cifras coinciden en
 * todas partes. Ventas totales = lo que pagan los clientes por los pedidos (no cancelados ni de
 * prueba) menos las devoluciones.
 */
async function Metricas({ searchParams }: { searchParams: Params }) {
  const tienda = await tiendaActiva();
  if (!tienda) return null;
  const sp = await searchParams;
  const periodo: Periodo = typeof sp.periodo === "string" && sp.periodo in PERIODOS ? (sp.periodo as Periodo) : "30d";
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: tienda.timezone });
  const rango = resolverRango({ atajo: PERIODOS[periodo].atajo }, hoy);
  const ctx = { tienda: tienda.id, zona: tienda.timezone };

  const { ventas, sesiones, enVivo } = await comoUsuario(async (tx) => {
    const ejecutor = async (sql: string, p: unknown[]) => [...(await tx.unsafe(sql, p as never[]))];
    const consulta = (c: Record<string, unknown>) => esquemaConsulta.parse({ ...rango, comparar: "periodo_anterior", ...c });
    return {
      ventas: await ejecutar(consulta({ conjunto: "ventas", metricas: ["ventas_totales", "pedidos"], dimensiones: ["dia"] }), ctx, ejecutor),
      sesiones: await ejecutar(consulta({ conjunto: "sesiones", metricas: ["sesiones", "tasa_conversion"] }), ctx, ejecutor),
      enVivo: Number(
        (await tx<{ n: number }[]>`select count(*)::int as n from public.storefront_sessions where store_id = ${tienda.id} and last_seen_at > now() - interval '5 minutes'`)[0].n,
      ),
    };
  });
  const dinero = (c: number | null) => formatoDinero(c ?? 0, tienda.currency, tienda.locale);
  const ant = (r: Resultado, i: number) => r.totalesComparacion?.[i] ?? null;
  const conv = sesiones.totales[1];

  const tarjetas = [
    { t: "Ventas totales", v: dinero(ventas.totales[0]), d: variacionTexto(ventas.totales[0], ant(ventas, 0)) },
    { t: "Pedidos", v: String(ventas.totales[1] ?? 0), d: variacionTexto(ventas.totales[1], ant(ventas, 1)) },
    { t: "Sesiones", v: String(sesiones.totales[0] ?? 0), d: variacionTexto(sesiones.totales[0], ant(sesiones, 0)) },
    { t: "Tasa de conversión", v: conv === null ? "—" : `${(conv * 100).toLocaleString("es-ES", { maximumFractionDigits: 1 })} %`, d: variacionTexto(conv, ant(sesiones, 1)) },
  ];
  const fecha = new Intl.DateTimeFormat("es-ES", { day: "numeric", month: "short", timeZone: "UTC" });
  const corta = (d: string | null) => (d ? fecha.format(new Date(`${d}T00:00:00Z`)) : "");

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <nav aria-label="Periodo" className="flex rounded-lg border bg-card p-0.5 shadow-xs">
          {(Object.keys(PERIODOS) as Periodo[]).map((k) => (
            <Link
              key={k}
              href={k === "30d" ? "/" : `/?periodo=${k}`}
              aria-current={periodo === k ? "page" : undefined}
              className={cn(
                "rounded-md px-2.5 py-1 text-[13px] font-medium",
                periodo === k ? "bg-tinta text-white" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {PERIODOS[k].texto}
            </Link>
          ))}
        </nav>
        <Pastilla tono={enVivo > 0 ? "atencion" : "neutro"} className="ml-auto">
          {enVivo} {enVivo === 1 ? "visitante" : "visitantes"} ahora
        </Pastilla>
      </div>

      <section aria-label="Métricas" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card shadow-xs lg:grid-cols-4">
        {tarjetas.map((x, i) => (
          <div
            key={x.t}
            className={`p-4 md:p-5 ${i % 2 === 1 ? "border-l" : ""} ${i >= 2 ? "border-t lg:border-t-0" : ""} ${i === 2 ? "lg:border-l" : ""}`}
          >
            <p className="text-[13px] font-medium text-muted-foreground">{x.t}</p>
            <p className="cifras mt-1 text-2xl font-semibold tracking-tight">{x.v}</p>
            <p className="cifras mt-0.5 text-[12px] text-muted-foreground">{x.d ? `${x.d} vs. periodo anterior` : "Sin datos previos"}</p>
          </div>
        ))}
      </section>

      <section className="mt-5 rounded-xl border bg-card p-5 shadow-xs md:p-6">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <p className="cifras text-3xl font-semibold tracking-tight">{dinero(ventas.totales[0])}</p>
            <h2 className="mt-1 text-sm font-semibold">Ventas totales a lo largo del tiempo</h2>
          </div>
          <Link href={`/estadisticas?r=${PERIODOS[periodo].atajo}`} className="text-[13px] font-medium text-rojo-texto hover:underline">
            Ver estadísticas
          </Link>
        </div>
        <p className="mb-5 text-[13px] text-muted-foreground">Lo que pagan los clientes por día (productos, envío e impuestos añadidos) menos las devoluciones.</p>
        <GraficaLinea
          titulo={`Ventas totales por día, ${textoRango(ventas.periodo)}`}
          moneda={tienda.currency}
          idioma={tienda.locale}
          leyendaActual={textoRango(ventas.periodo)}
          leyendaAnterior={ventas.comparacion ? textoRango(ventas.comparacion) : ""}
          puntos={ventas.filas.map((f) => ({
            etiqueta: corta(f.dimensiones[0].valor),
            etiquetaLarga: f.dimensiones[0].etiqueta,
            actual: f.valores[0] ?? 0,
            anterior: f.comparacion?.[0] ?? null,
            etiquetaAnterior: f.dimensionesComparacion?.[0]?.etiqueta ?? "",
          }))}
        />
      </section>
      <p className="mt-2 text-xs text-muted-foreground">
        Las mismas cifras que en Estadísticas e Informes. Pedidos de prueba y cancelados no cuentan; un pedido cuenta el día que se hace, aunque esté pendiente de pago.
        Sesiones: solo de visitantes que aceptaron la medición en la tienda (sin IP). La conversión cuenta las sesiones que terminan en un pedido del checkout (bloque 6).
      </p>
    </>
  );
}

async function PasosPuestaEnMarcha() {
  const tienda = await tiendaActiva();
  if (!tienda) {
    return (
      <div className="mt-6">
        <SinTienda texto="Konpify gestiona el catálogo, los pedidos y los clientes de cada tienda. Empieza por crear la tuya." />
      </div>
    );
  }

  const [c] = await comoUsuario(
    (tx) => tx<{ claves: number; productos: number; definiciones: number; conectada: boolean; pedidos: number }[]>`
      select
        (select count(*)::int from public.api_keys where store_id = ${tienda.id} and revoked_at is null) as claves,
        (select count(*)::int from public.products where store_id = ${tienda.id}) as productos,
        (select count(*)::int from public.metafield_definitions where store_id = ${tienda.id})
          + (select count(*)::int from public.metaobject_definitions where store_id = ${tienda.id}) as definiciones,
        exists (select 1 from public.api_keys where store_id = ${tienda.id} and last_used_at is not null) as conectada,
        (select count(*)::int from public.orders where store_id = ${tienda.id}) as pedidos
    `,
  );
  const pasos = [
    { titulo: "Crea tu tienda y genera sus claves de API", hecho: c.claves > 0, href: "/configuracion/claves", bloque: "1" },
    { titulo: "Añade productos y colecciones", hecho: c.productos > 0, href: "/productos", bloque: "2" },
    { titulo: "Define metacampos y metaobjetos", hecho: c.definiciones > 0, href: "/configuracion/datos-personalizados", bloque: "3" },
    { titulo: "Conecta tu tienda externa por API", hecho: c.conectada, href: "/configuracion/claves", bloque: "4" },
    { titulo: "Registra tu primer pedido", hecho: c.pedidos > 0, href: "/pedidos/nuevo", bloque: "7" },
    { titulo: "Pega tus credenciales de Stripe y cobra", hecho: false, href: "/configuracion", bloque: "6" },
  ];
  const hechos = pasos.filter((p) => p.hecho).length;

  return (
    <section className="mt-6 rounded-xl border bg-card shadow-xs">
      <header className="flex items-center justify-between gap-3 border-b px-5 py-4">
        <h2 className="text-sm font-semibold">Pon en marcha {tienda.name}</h2>
        <Pastilla tono={hechos === pasos.length ? "hecho" : "atencion"}>
          {hechos} de {pasos.length} pasos
        </Pastilla>
      </header>
      <ol className="divide-y">
        {pasos.map((paso, i) => (
          <li key={paso.titulo}>
            <Link href={paso.href} className="flex items-center gap-3 px-5 py-3.5 outline-none transition-colors hover:bg-muted/50 focus-visible:bg-muted/50">
              {paso.hecho ? (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-tinta text-white">
                  <CheckIcon className="size-3.5" aria-label="Hecho" />
                </span>
              ) : (
                <span className="flex size-6 shrink-0 items-center justify-center rounded-full border border-dashed border-input font-mono text-[11px] text-muted-foreground">
                  {i + 1}
                </span>
              )}
              <span className={`min-w-0 flex-1 text-sm ${paso.hecho ? "text-muted-foreground line-through decoration-muted-foreground/40" : ""}`}>
                {paso.titulo}
              </span>
              <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">Bloque {paso.bloque}</span>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}

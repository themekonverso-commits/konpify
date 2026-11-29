"use client";

import { useEffect, useMemo, useState } from "react";
import { NOMBRE_FUENTE, NOMBRE_PAGINA, type TipoFuente, type TipoPagina } from "@/lib/analitica/clasificar";
import { MapaVivo, type Punto } from "@/components/estadisticas/mapa-vivo";
import { cn } from "@/lib/utils";

/**
 * Vista en tiempo real. Ventanas de la referencia:
 * visitantes en los últimos 5 min · ventas, sesiones y pedidos desde la medianoche ·
 * comportamiento (carritos activos, en el pago, compras) en los últimos 10 min.
 * Sondea cada 10 s y se pausa con la pestaña oculta.
 */
type Sesion = {
  id: string;
  started_at: string;
  last_seen_at: string;
  landing_path: string | null;
  landing_type: TipoPagina;
  source_type: TipoFuente;
  source_name: string | null;
  device: string;
  country_code: string | null;
  city: string | null;
  page_views: number;
  product_views: number;
  cart_items: number;
  reached_checkout: boolean;
  compro: boolean;
};

export type DatosEnVivo = {
  zona: string;
  ahora: string;
  visitantes: number;
  hoy: { ventas_cents: number; pedidos: number; sesiones: number; sesiones_con_pedido: number };
  comportamiento: { carritos_activos: number; en_el_pago: number; compras: number };
  puntos: Punto[];
  puntos_pedidos: Punto[];
  horas: { ventas: number[]; pedidos: number[]; sesiones: number[] };
  clientes: { nuevos: number; habituales: number };
  productos: { nombre: string; ventas_cents: number; unidades: number }[];
  ubicaciones: { pais: string | null; region: string | null; ciudad: string | null; n: number }[];
  fuentes: { tipo: TipoFuente; n: number }[];
  sesiones: Sesion[];
};

const INTERVALO = 10_000;
const DISPOSITIVO: Record<string, string> = { mobile: "Móvil", tablet: "Tableta", desktop: "Ordenador", other: "Otro" };

export function PanelEnVivo({ inicial, moneda, idioma }: { inicial: DatosEnVivo; moneda: string; idioma: string }) {
  const [datos, setDatos] = useState(inicial);
  // Mismo instante en el servidor y en el navegador (evita diferencias al hidratar).
  const [actualizado, setActualizado] = useState(() => new Date(inicial.ahora).getTime());
  const [ahora, setAhora] = useState(() => new Date(inicial.ahora).getTime());
  const [error, setError] = useState(false);

  useEffect(() => {
    let vivo = true;
    const cargar = async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/panel/en-vivo", { cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as DatosEnVivo;
        if (!vivo) return;
        setDatos(d);
        setActualizado(Date.now());
        setError(false);
      } catch {
        if (vivo) setError(true);
      }
    };
    const id = setInterval(cargar, INTERVALO);
    const alVolver = () => !document.hidden && cargar();
    document.addEventListener("visibilitychange", alVolver);
    const reloj = setInterval(() => setAhora(Date.now()), 1000);
    return () => {
      vivo = false;
      clearInterval(id);
      clearInterval(reloj);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);

  const dinero = useMemo(() => new Intl.NumberFormat(idioma, { style: "currency", currency: moneda }), [idioma, moneda]);
  const paises = useMemo(() => new Intl.DisplayNames(["es"], { type: "region" }), []);
  const pais = (c: string | null) => (c ? (paises.of(c) ?? c) : "Desconocida");
  const hace = (iso: string) => {
    const s = Math.max(0, Math.round((ahora - new Date(iso).getTime()) / 1000));
    if (s < 60) return `hace ${s} s`;
    return `hace ${Math.floor(s / 60)} min`;
  };
  const maxUbicacion = Math.max(1, ...datos.ubicaciones.map((u) => u.n));
  const totalFuentes = datos.fuentes.reduce((a, f) => a + f.n, 0);

  const totalClientes = datos.clientes.nuevos + datos.clientes.habituales;
  const maxProducto = Math.max(1, ...datos.productos.map((p) => p.ventas_cents));

  return (
    <div className="grid gap-5">
      <p className="flex items-center gap-2 text-[13px] text-muted-foreground" aria-live="polite">
        <span aria-hidden className={cn("relative flex size-2", error && "opacity-40")}>
          {!error && <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary opacity-60 motion-reduce:hidden" />}
          <span className="relative inline-flex size-2 rounded-full bg-primary" />
        </span>
        {error ? "Sin conexión: reintentando…" : `En directo · actualizado ${hace(new Date(actualizado).toISOString())}`}
      </p>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
        {/* Columna de tarjetas */}
        <div className="grid gap-5">
          <section aria-label="Resumen" className="grid grid-cols-2 overflow-hidden rounded-xl border bg-card shadow-xs">
            {[
              { t: "Visitantes ahora", v: String(datos.visitantes), d: "Últimos 5 minutos", serie: null },
              { t: "Ventas totales", v: dinero.format(datos.hoy.ventas_cents / 100), d: "Desde la medianoche", serie: datos.horas.ventas },
              { t: "Sesiones", v: String(datos.hoy.sesiones), d: "Hoy", serie: datos.horas.sesiones },
              { t: "Pedidos", v: String(datos.hoy.pedidos), d: "Hoy", serie: datos.horas.pedidos },
            ].map((x, i) => (
              <div key={x.t} className={cn("p-4", i % 2 === 1 && "border-l", i >= 2 && "border-t")}>
                <p className="text-[13px] font-medium text-muted-foreground">{x.t}</p>
                <p className="cifras mt-1 text-2xl font-semibold tracking-tight">{x.v}</p>
                {x.serie ? <MiniBarras valores={x.serie} etiqueta={`${x.t} por hora`} /> : <p className="mt-0.5 text-[12px] text-muted-foreground">{x.d}</p>}
                {x.serie && <p className="text-[11px] text-muted-foreground">{x.d} · por hora</p>}
              </div>
            ))}
          </section>

          <section className="rounded-xl border bg-card shadow-xs">
            <header className="border-b px-5 py-3.5">
              <h2 className="text-sm font-semibold">Comportamiento de los clientes</h2>
              <p className="text-[13px] text-muted-foreground">Últimos 10 minutos</p>
            </header>
            <div className="grid grid-cols-3 divide-x">
              {[
                { t: "Carritos activos", v: datos.comportamiento.carritos_activos, d: "Con artículos" },
                { t: "En el pago", v: datos.comportamiento.en_el_pago, d: "En la página de pago" },
                { t: "Compras", v: datos.comportamiento.compras, d: "Pago completado" },
              ].map((x) => (
                <div key={x.t} className="p-4">
                  <p className="text-[13px] font-medium text-muted-foreground">{x.t}</p>
                  <p className="cifras mt-1 text-2xl font-semibold tracking-tight">{x.v}</p>
                  <p className="mt-0.5 text-[12px] text-muted-foreground">{x.d}</p>
                </div>
              ))}
            </div>
          </section>

          <section className="rounded-xl border bg-card shadow-xs">
            <header className="border-b px-5 py-3.5">
              <h2 className="text-sm font-semibold">Sesiones por ubicación</h2>
              <p className="text-[13px] text-muted-foreground">Hoy · aproximada, sin IP</p>
            </header>
            {datos.ubicaciones.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">Aún no hay sesiones hoy.</p>
            ) : (
              <ul className="grid gap-3 px-5 py-4">
                {datos.ubicaciones.map((u) => (
                  <li key={`${u.pais}-${u.region}-${u.ciudad}`} className="grid gap-1">
                    <span className="flex justify-between gap-3 text-[13px]">
                      <span className="truncate">{[pais(u.pais), u.ciudad].filter(Boolean).join(" · ")}</span>
                      <span className="cifras text-muted-foreground">{u.n}</span>
                    </span>
                    <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-primary transition-[width] duration-500" style={{ width: `${(u.n / maxUbicacion) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <div className="grid gap-5 sm:grid-cols-2">
            <section className="rounded-xl border bg-card shadow-xs">
              <header className="border-b px-5 py-3.5">
                <h2 className="text-sm font-semibold">Clientes nuevos y habituales</h2>
                <p className="text-[13px] text-muted-foreground">Hoy · con pedido</p>
              </header>
              <div className="grid grid-cols-2 divide-x">
                {[
                  { t: "Nuevos", v: datos.clientes.nuevos },
                  { t: "Habituales", v: datos.clientes.habituales },
                ].map((x) => (
                  <div key={x.t} className="p-4">
                    <p className="text-[13px] font-medium text-muted-foreground">{x.t}</p>
                    <p className="cifras mt-1 text-2xl font-semibold tracking-tight">{x.v}</p>
                    <p className="mt-0.5 text-[12px] text-muted-foreground">
                      {totalClientes ? `${Math.round((x.v / totalClientes) * 100)} %` : "—"}
                    </p>
                  </div>
                ))}
              </div>
            </section>

            <section className="rounded-xl border bg-card shadow-xs">
              <header className="border-b px-5 py-3.5">
                <h2 className="text-sm font-semibold">Sesiones por fuente</h2>
                <p className="text-[13px] text-muted-foreground">Hoy</p>
              </header>
              {datos.fuentes.length === 0 ? (
                <p className="px-5 py-4 text-sm text-muted-foreground">Aún no hay sesiones hoy.</p>
              ) : (
                <ul className="divide-y">
                  {datos.fuentes.map((f) => (
                    <li key={f.tipo} className="flex items-center justify-between px-5 py-2 text-[13px]">
                      <span>{NOMBRE_FUENTE[f.tipo]}</span>
                      <span className="cifras text-muted-foreground">
                        {f.n} · {Math.round((f.n / totalFuentes) * 100)} %
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          <section className="rounded-xl border bg-card shadow-xs">
            <header className="border-b px-5 py-3.5">
              <h2 className="text-sm font-semibold">Ventas totales por producto</h2>
              <p className="text-[13px] text-muted-foreground">Hoy</p>
            </header>
            {datos.productos.length === 0 ? (
              <p className="px-5 py-4 text-sm text-muted-foreground">Aún no hay ventas hoy.</p>
            ) : (
              <ul className="grid gap-3 px-5 py-4">
                {datos.productos.map((p) => (
                  <li key={p.nombre} className="grid gap-1">
                    <span className="flex justify-between gap-3 text-[13px]">
                      <span className="truncate">{p.nombre}</span>
                      <span className="cifras text-muted-foreground">
                        {dinero.format(p.ventas_cents / 100)} · {p.unidades} ud.
                      </span>
                    </span>
                    <span aria-hidden className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <span className="block h-full rounded-full bg-primary" style={{ width: `${(p.ventas_cents / maxProducto) * 100}%` }} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>

        {/* Columna del mapa: queda a la vista al bajar por las tarjetas. */}
        <div className="lg:sticky lg:top-20">
          <MapaVivo visitantes={datos.puntos} pedidos={datos.puntos_pedidos} />
        </div>
      </div>

      <section className="overflow-hidden rounded-xl border bg-card shadow-xs">
        <header className="border-b px-5 py-3.5">
          <h2 className="text-sm font-semibold">Sesiones activas</h2>
          <p className="text-[13px] text-muted-foreground">Últimos 30 minutos · sin datos que identifiquen a nadie</p>
        </header>
        {datos.sesiones.length === 0 ? (
          <p className="px-5 py-6 text-sm text-muted-foreground">
            Nadie navegando ahora. Las sesiones aparecen aquí en cuanto tu tienda envía eventos a <code className="font-mono text-[12px]">POST /events</code>.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-[13px]">
              <thead className="bg-muted/50 text-left text-muted-foreground">
                <tr>
                  <th className="px-5 py-2 font-medium">Ubicación</th>
                  <th className="px-3 py-2 font-medium">Fuente</th>
                  <th className="px-3 py-2 font-medium">Página de destino</th>
                  <th className="px-3 py-2 font-medium">Dispositivo</th>
                  <th className="px-3 py-2 text-right font-medium">Páginas</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="px-5 py-2 text-right font-medium">Última actividad</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {datos.sesiones.map((s) => (
                  <tr key={s.id}>
                    <td className="px-5 py-2.5">{s.city ? `${s.city}, ${pais(s.country_code)}` : pais(s.country_code)}</td>
                    <td className="px-3 py-2.5">
                      {NOMBRE_FUENTE[s.source_type]}
                      {s.source_name && <span className="text-muted-foreground"> · {s.source_name}</span>}
                    </td>
                    <td className="max-w-[220px] px-3 py-2.5">
                      <span className="block truncate font-mono text-[12px]">{s.landing_path ?? "—"}</span>
                      <span className="text-[12px] text-muted-foreground">{NOMBRE_PAGINA[s.landing_type]}</span>
                    </td>
                    <td className="px-3 py-2.5">{DISPOSITIVO[s.device] ?? s.device}</td>
                    <td className="cifras px-3 py-2.5 text-right">{s.page_views}</td>
                    <td className="px-3 py-2.5">
                      <Estado s={s} />
                    </td>
                    <td className="cifras px-5 py-2.5 text-right text-muted-foreground">{hace(s.last_seen_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <p className="text-xs text-muted-foreground">
        Solo cuenta visitantes que aceptaron la medición en la tienda. La ubicación sale de las cabeceras de geolocalización del alojamiento, redondeada a unos 10 km; la IP no se guarda.
        Los pedidos salen en el mapa cuando el checkout enlaza la sesión con su pedido (bloque 6).
      </p>
    </div>
  );
}

/** Minigráfica de barras por hora (24 barras, de 00:00 a 23:00 en la zona de la tienda). */
function MiniBarras({ valores, etiqueta }: { valores: number[]; etiqueta: string }) {
  const max = Math.max(1e-9, ...valores.map((v) => Math.abs(v)));
  return (
    <div role="img" aria-label={`${etiqueta}: ${valores.map((v, h) => `${h} h ${v}`).filter((_, h) => valores[h] !== 0).join(", ") || "sin datos"}`} className="mt-2 flex h-8 items-end gap-px">
      {valores.map((v, h) => (
        <span key={h} className="flex-1 rounded-t-[2px] bg-primary" style={{ height: `${Math.max(v === 0 ? 0 : 6, (Math.abs(v) / max) * 100)}%` }} />
      ))}
    </div>
  );
}

function Estado({ s }: { s: Sesion }) {
  const [texto, clase] = s.compro
    ? ["Compró", "bg-tinta text-white"]
    : s.reached_checkout
      ? ["En el pago", "bg-primary text-primary-foreground"]
      : s.cart_items > 0
        ? [`Carrito · ${s.cart_items}`, "bg-rojo-suave text-rojo-texto"]
        : ["Navegando", "bg-muted text-[#3d3d3a]"];
  return <span className={cn("inline-flex rounded-md px-1.5 py-0.5 text-[12px] font-medium", clase)}>{texto}</span>;
}

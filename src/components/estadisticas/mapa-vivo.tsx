"use client";

import createGlobe from "cobe";
import { EyeIcon, EyeOffIcon, GlobeIcon, MapIcon, MaximizeIcon, MinimizeIcon, MinusIcon, PlusIcon, SearchIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import mapa from "@/lib/analitica/mapa-mundo.json";
import { cn } from "@/lib/utils";

/**
 * Mapa de la vista en tiempo real: globo de puntos (cobe, WebGL) o mapa plano (SVG propio con la
 * rejilla precalculada en mapa-mundo.json). En rojo de marca, no en azul:
 *   tierra en rojo suave · visitantes de los últimos 5 min en #DE2A2A · pedidos de hoy en tinta.
 * Sin teselas ni servicios externos. Las ubicaciones son aproximadas (≈10 km) y sin IP.
 */
export type Punto = { lat: number; lon: number; ciudad: string | null; pais: string | null; n: number };

const ROJO: [number, number, number] = [0.871, 0.165, 0.165]; // #DE2A2A
const TINTA: [number, number, number] = [0.067, 0.067, 0.067]; // #111111
const paises = typeof Intl !== "undefined" ? new Intl.DisplayNames(["es"], { type: "region" }) : null;
const nombre = (p: { ciudad: string | null; pais: string | null }) => [p.ciudad, p.pais ? (paises?.of(p.pais) ?? p.pais) : null].filter(Boolean).join(", ") || "Desconocida";

/** Ángulos de cobe para centrar una coordenada (fórmula de los ejemplos de cobe). */
const angulos = (lat: number, lon: number): [number, number] => [Math.PI - ((lon * Math.PI) / 180 - Math.PI / 2), (lat * Math.PI) / 180];

export function MapaVivo({ visitantes, pedidos }: { visitantes: Punto[]; pedidos: Punto[] }) {
  const caja = useRef<HTMLDivElement>(null);
  const [modo, setModo] = useState<"globo" | "plano">("globo");
  const [visible, setVisible] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [completa, setCompleta] = useState(false);
  const [foco, setFoco] = useState<Punto | null>(null);
  const [buscar, setBuscar] = useState("");

  useEffect(() => {
    const cambio = () => setCompleta(document.fullscreenElement === caja.current);
    document.addEventListener("fullscreenchange", cambio);
    return () => document.removeEventListener("fullscreenchange", cambio);
  }, []);

  // Para buscar, una entrada por ciudad: las coordenadas van redondeadas a ~10 km, así que una
  // misma ciudad trae varios puntos cercanos. Se suman y se centra en su media.
  const lugares = useMemo(() => {
    const m = new Map<string, Punto & { suma: [number, number] }>();
    for (const p of [...visitantes, ...pedidos]) {
      const clave = nombre(p);
      const l = m.get(clave) ?? { ...p, n: 0, suma: [0, 0] };
      l.n += p.n;
      l.suma = [l.suma[0] + p.lat * p.n, l.suma[1] + p.lon * p.n];
      m.set(clave, l);
    }
    return [...m.values()].map(({ suma, ...l }) => ({ ...l, lat: suma[0] / l.n, lon: suma[1] / l.n })).sort((a, b) => b.n - a.n);
  }, [visitantes, pedidos]);
  const sugerencias = buscar.trim()
    ? lugares.filter((l) => nombre(l).toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "").includes(buscar.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, ""))).slice(0, 6)
    : [];

  const pantallaCompleta = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void caja.current?.requestFullscreen?.();
  };

  const totalVisitantes = visitantes.reduce((a, p) => a + p.n, 0);
  const totalPedidos = pedidos.reduce((a, p) => a + p.n, 0);

  return (
    <div ref={caja} className={cn("relative flex flex-col rounded-xl border bg-card shadow-xs", completa && "h-full rounded-none border-0")}>
      <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
        <div role="radiogroup" aria-label="Tipo de mapa" className="flex rounded-lg border p-0.5">
          {(
            [
              ["globo", "Globo", GlobeIcon],
              ["plano", "Plano", MapIcon],
            ] as const
          ).map(([id, t, Icono]) => (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={modo === id}
              onClick={() => setModo(id)}
              className={cn("flex items-center gap-1.5 rounded-md px-2 py-1 text-[12px] font-medium", modo === id ? "bg-tinta text-white" : "text-muted-foreground hover:text-foreground")}
            >
              <Icono aria-hidden className="size-3.5" /> {t}
            </button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <SearchIcon aria-hidden className="pointer-events-none absolute left-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            value={buscar}
            onChange={(e) => setBuscar(e.target.value)}
            placeholder="Buscar ubicación"
            aria-label="Buscar ubicación"
            className="h-8 w-full rounded-lg border bg-background pl-7 pr-2 text-[13px]"
          />
          {sugerencias.length > 0 && (
            <ul className="absolute inset-x-0 top-9 z-20 overflow-hidden rounded-lg border bg-popover shadow-lg">
              {sugerencias.map((s) => (
                <li key={`${s.lat},${s.lon}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setFoco(s);
                      setBuscar("");
                      setZoom((z) => Math.max(z, 1.6));
                    }}
                    className="flex w-full justify-between px-3 py-1.5 text-left text-[13px] hover:bg-muted"
                  >
                    {nombre(s)} <span className="cifras text-muted-foreground">{s.n}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {buscar.trim() && sugerencias.length === 0 && <p className="absolute inset-x-0 top-9 z-20 rounded-lg border bg-popover px-3 py-1.5 text-[12px] text-muted-foreground shadow-lg">Sin visitas desde ahí ahora.</p>}
        </div>
        <div className="flex items-center gap-0.5">
          <Boton etiqueta="Alejar" onClick={() => setZoom((z) => Math.max(1, Math.round((z - 0.3) * 10) / 10))} disabled={zoom <= 1}>
            <MinusIcon aria-hidden />
          </Boton>
          <Boton etiqueta="Acercar" onClick={() => setZoom((z) => Math.min(3, Math.round((z + 0.3) * 10) / 10))} disabled={zoom >= 3}>
            <PlusIcon aria-hidden />
          </Boton>
          <Boton etiqueta={visible ? "Ocultar mapa" : "Mostrar mapa"} onClick={() => setVisible(!visible)}>
            {visible ? <EyeOffIcon aria-hidden /> : <EyeIcon aria-hidden />}
          </Boton>
          <Boton etiqueta={completa ? "Salir de pantalla completa" : "Pantalla completa"} onClick={pantallaCompleta}>
            {completa ? <MinimizeIcon aria-hidden /> : <MaximizeIcon aria-hidden />}
          </Boton>
        </div>
      </div>

      {visible ? (
        <div className={cn("relative", completa ? "flex-1" : modo === "globo" ? "aspect-[4/3] lg:aspect-square" : "aspect-[2/1]")}>
          {modo === "globo" ? <Globo visitantes={visitantes} pedidos={pedidos} zoom={zoom} foco={foco} /> : <Plano visitantes={visitantes} pedidos={pedidos} zoom={zoom} foco={foco} />}
          {foco && (
            <button type="button" onClick={() => setFoco(null)} className="absolute left-3 top-3 rounded-md border bg-card/90 px-2 py-1 text-[12px] shadow-xs backdrop-blur hover:bg-card">
              {nombre(foco)} · {foco.n} ✕
            </button>
          )}
        </div>
      ) : (
        <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">Mapa oculto.</p>
      )}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t px-4 py-2 text-[12px] text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-primary" /> Visitantes ahora · {totalVisitantes}
        </span>
        <span className="flex items-center gap-1.5">
          <span aria-hidden className="size-2.5 rounded-full bg-tinta" /> Pedidos de hoy · {totalPedidos}
        </span>
        <span className="ml-auto">Ubicación aproximada, sin IP</span>
      </div>
      {/* Lo mismo que dibuja el mapa, para lectores de pantalla. */}
      <ul className="sr-only">
        {visitantes.map((p) => (
          <li key={`v${p.lat},${p.lon}`}>
            {p.n} {p.n === 1 ? "visitante" : "visitantes"} en {nombre(p)}
          </li>
        ))}
        {pedidos.map((p) => (
          <li key={`p${p.lat},${p.lon}`}>
            {p.n} {p.n === 1 ? "pedido" : "pedidos"} desde {nombre(p)}
          </li>
        ))}
      </ul>
    </div>
  );
}

function Boton({ etiqueta, onClick, disabled, children }: { etiqueta: string; onClick: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-label={etiqueta}
      title={etiqueta}
      onClick={onClick}
      disabled={disabled}
      className="flex size-8 items-center justify-center rounded-md text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-40 [&_svg]:size-4"
    >
      {children}
    </button>
  );
}

const tamano = (n: number) => 0.035 + Math.min(n, 12) * 0.006;

/** Globo de puntos que gira despacio (quieto con «reducir movimiento»); se arrastra para girarlo. */
function Globo({ visitantes, pedidos, zoom, foco }: { visitantes: Punto[]; pedidos: Punto[]; zoom: number; foco: Punto | null }) {
  // cobe envuelve el canvas en un div propio y lo mueve: si React fuera el dueño del canvas, al
  // desmontar intentaría quitarlo de un padre que ya no es el suyo. Por eso React solo pinta el
  // contenedor y el canvas se crea y se destruye aquí.
  const contenedor = useRef<HTMLDivElement>(null);
  const globo = useRef<ReturnType<typeof createGlobe> | null>(null);
  const estado = useRef({ phi: angulos(40, -30)[0], theta: 0.25, objetivo: null as [number, number] | null, arrastre: null as number | null, zoom: 1 });
  const marcadores = useMemo(
    () => [
      ...pedidos.map((p) => ({ location: [p.lat, p.lon] as [number, number], size: tamano(p.n) + 0.01, color: TINTA })),
      ...visitantes.map((p) => ({ location: [p.lat, p.lon] as [number, number], size: tamano(p.n), color: ROJO })),
    ],
    [visitantes, pedidos],
  );

  useEffect(() => {
    const caja = contenedor.current;
    if (!caja) return;
    const c = document.createElement("canvas");
    c.setAttribute("aria-hidden", "true");
    c.style.width = "100%";
    c.style.height = "100%";
    caja.append(c);
    const quieto = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let ancho = caja.offsetWidth;
    let alto = caja.offsetHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const g = createGlobe(c, {
      // cobe ya multiplica el ancho y el alto por devicePixelRatio: aquí van en píxeles CSS.
      devicePixelRatio: dpr,
      width: ancho,
      height: alto,
      phi: estado.current.phi,
      theta: estado.current.theta,
      dark: 0,
      diffuse: 1.1,
      mapSamples: 12000,
      mapBrightness: 1.6,
      mapBaseBrightness: 0,
      // Globo claro (rosa muy suave) para que los marcadores rojos destaquen; la tierra, con poco brillo de mapa.
      baseColor: [1, 0.9, 0.9],
      markerColor: ROJO,
      glowColor: [1, 0.94, 0.94],
      // Los marcadores los pone el efecto de abajo, que corre justo después en el mismo montaje.
      markers: [],
      markerElevation: 0.02,
      opacity: 0.95,
      scale: 1,
    });
    globo.current = g;
    let animacion = 0;
    const paso = () => {
      const e = estado.current;
      if (e.objetivo) {
        // Gira hacia la ubicación buscada por el camino corto.
        const [fp, ft] = e.objetivo;
        let d = (fp - e.phi) % (2 * Math.PI);
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        e.phi += d * 0.08;
        e.theta += (ft - e.theta) * 0.08;
      } else if (!quieto && e.arrastre === null) {
        e.phi += 0.0025;
      }
      // Solo el giro y el zoom en cada fotograma; el tamaño, cuando cambia (redimensionar el lienzo
      // en cada fotograma lo vacía y hundía la animación a 1 fotograma por segundo).
      g.update({ phi: e.phi, theta: e.theta, scale: e.zoom });
      animacion = requestAnimationFrame(paso);
    };
    animacion = requestAnimationFrame(paso);
    const medir = new ResizeObserver(() => {
      if (caja.offsetWidth === ancho && caja.offsetHeight === alto) return;
      ancho = caja.offsetWidth;
      alto = caja.offsetHeight;
      g.update({ width: ancho, height: alto });
    });
    medir.observe(caja);
    return () => {
      cancelAnimationFrame(animacion);
      medir.disconnect();
      g.destroy();
      globo.current = null;
      caja.replaceChildren();
    };
  }, []);

  useEffect(() => {
    globo.current?.update({ markers: marcadores });
  }, [marcadores]);
  useEffect(() => {
    estado.current.zoom = zoom;
  }, [zoom]);
  useEffect(() => {
    estado.current.objetivo = foco ? angulos(foco.lat, foco.lon) : null;
  }, [foco]);

  return (
    <div
      ref={contenedor}
      aria-hidden
      className="absolute inset-0 cursor-grab touch-none active:cursor-grabbing"
      onPointerDown={(e) => {
        estado.current.arrastre = e.clientX;
        estado.current.objetivo = null;
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const ini = estado.current.arrastre;
        if (ini === null) return;
        estado.current.phi += (e.clientX - ini) * 0.006;
        estado.current.arrastre = e.clientX;
      }}
      onPointerUp={() => {
        estado.current.arrastre = null;
      }}
    />
  );
}

/** Mapa plano: rejilla de puntos equirectangular y marcadores en sus coordenadas. */
function Plano({ visitantes, pedidos, zoom, foco }: { visitantes: Punto[]; pedidos: Punto[]; zoom: number; foco: Punto | null }) {
  const [ax, bx] = mapa.transformacion.x;
  const [ay, by] = mapa.transformacion.y;
  const xy = (p: { lat: number; lon: number }) => [p.lon * ax + bx, p.lat * ay + by];
  // El zoom acerca la vista alrededor del foco (o del centro).
  const [cx, cy] = foco ? xy(foco) : [mapa.ancho / 2, mapa.alto / 2];
  const w = mapa.ancho / zoom;
  const h = mapa.alto / zoom;
  const x0 = Math.min(Math.max(cx - w / 2, -1), mapa.ancho + 1 - w);
  const y0 = Math.min(Math.max(cy - h / 2, -1), mapa.alto + 1 - h);
  const r = (n: number) => 0.55 + Math.min(n, 12) * 0.12;
  return (
    <svg aria-hidden viewBox={`${x0} ${y0} ${w} ${h}`} preserveAspectRatio="xMidYMid meet" className="absolute inset-0 size-full p-3 transition-[viewBox]">
      <g fill="#f4b4b4">
        {mapa.puntos.map(([x, y], i) => (
          <circle key={i} cx={x} cy={y} r={0.26} />
        ))}
      </g>
      {pedidos.map((p) => {
        const [x, y] = xy(p);
        return <circle key={`p${p.lat},${p.lon}`} cx={x} cy={y} r={r(p.n) + 0.2} fill="#111111" stroke="var(--card)" strokeWidth={0.25} />;
      })}
      {visitantes.map((p) => {
        const [x, y] = xy(p);
        return (
          <g key={`v${p.lat},${p.lon}`}>
            <circle cx={x} cy={y} r={r(p.n) * 2.2} fill="#de2a2a" opacity={0.16} />
            <circle cx={x} cy={y} r={r(p.n)} fill="#de2a2a" stroke="var(--card)" strokeWidth={0.25} />
          </g>
        );
      })}
    </svg>
  );
}

"use client";

import type { ReactNode } from "react";
import {
  ChartColumnIcon,
  HouseIcon,
  InboxIcon,
  LayersIcon,
  SettingsIcon,
  TagIcon,
  TicketPercentIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useContadorPedidos } from "@/lib/avisos/contador-pedidos";
import { cn } from "@/lib/utils";

type Enlace = { titulo: string; href: string };
type Seccion = Enlace & { icono: LucideIcon; hijos?: Enlace[] };

/** Solo lo que está en el alcance de Konpify (ver docs/MODELO-DATOS-Y-API.md). */
const SECCIONES: Seccion[] = [
  { titulo: "Inicio", href: "/", icono: HouseIcon },
  { titulo: "Pedidos", href: "/pedidos", icono: InboxIcon },
  {
    titulo: "Productos",
    href: "/productos",
    icono: TagIcon,
    hijos: [
      { titulo: "Colecciones", href: "/productos/colecciones" },
      { titulo: "Inventario", href: "/productos/inventario" },
    ],
  },
  { titulo: "Clientes", href: "/clientes", icono: UsersIcon },
  { titulo: "Descuentos", href: "/descuentos", icono: TicketPercentIcon },
  {
    titulo: "Contenido",
    href: "/contenido",
    icono: LayersIcon,
    hijos: [
      { titulo: "Metacampos", href: "/contenido/metacampos" },
      { titulo: "Metaobjetos", href: "/contenido/metaobjetos" },
    ],
  },
  {
    titulo: "Estadísticas",
    href: "/estadisticas",
    icono: ChartColumnIcon,
    hijos: [
      { titulo: "Informes", href: "/estadisticas/informes" },
      { titulo: "Vista en tiempo real", href: "/estadisticas/en-vivo" },
    ],
  },
];

const CONFIGURACION: Seccion = {
  titulo: "Configuración",
  href: "/configuracion",
  icono: SettingsIcon,
};

function dentroDe(ruta: string, href: string) {
  if (href === "/") return ruta === "/";
  return ruta === href || ruta.startsWith(`${href}/`);
}

/** Barra con la sección activa marcada. Lee la URL: en el servidor va dentro de un <Suspense>. */
export function BarraLateral({ alNavegar, pie }: { alNavegar?: () => void; pie?: ReactNode }) {
  return <Navegacion ruta={usePathname()} alNavegar={alNavegar} pie={pie} />;
}

/** La misma barra sin sección activa: sirve de fallback mientras llega la URL. */
export function BarraLateralEstatica({ pie }: { pie?: ReactNode }) {
  return <Navegacion ruta="" pie={pie} />;
}

/** `pie`: el selector de tienda, que va abajo, justo encima de Configuración. */
function Navegacion({ ruta, alNavegar, pie }: { ruta: string; alNavegar?: () => void; pie?: ReactNode }) {
  const sinPreparar = useContadorPedidos(ruta);
  return (
    <nav aria-label="Navegación principal" className="flex h-full flex-col px-2 pb-3 pt-1">
      <ul className="flex flex-col gap-0.5">
        {SECCIONES.map((seccion) => (
          <ItemSeccion
            key={seccion.href}
            seccion={seccion}
            ruta={ruta}
            alNavegar={alNavegar}
            insignia={seccion.href === "/pedidos" ? sinPreparar : null}
          />
        ))}
      </ul>
      <div className="mt-auto flex flex-col gap-2 border-t border-sidebar-border pt-2">
        {pie && <div className="px-0.5">{pie}</div>}
        <ul className="flex flex-col gap-0.5">
          <ItemSeccion seccion={CONFIGURACION} ruta={ruta} alNavegar={alNavegar} />
        </ul>
      </div>
    </nav>
  );
}

function ItemSeccion({
  seccion,
  ruta,
  alNavegar,
  insignia = null,
}: {
  seccion: Seccion;
  ruta: string;
  alNavegar?: () => void;
  /** Número a la derecha (pedidos por preparar). Con 0 o null no se pinta. */
  insignia?: number | null;
}) {
  const abierta = dentroDe(ruta, seccion.href);
  // La sección solo se marca activa si no hay un hijo activo (como en el admin de referencia).
  const hijoActivo = seccion.hijos?.some((h) => dentroDe(ruta, h.href)) ?? false;
  const activa = abierta && !hijoActivo;
  const Icono = seccion.icono;

  return (
    <li>
      <Link
        href={seccion.href}
        onClick={alNavegar}
        aria-current={activa ? "page" : undefined}
        className={cn(
          "relative flex h-9 items-center gap-2.5 rounded-lg px-2.5 text-sm font-medium text-sidebar-foreground outline-none transition-colors",
          "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
          "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
          abierta && "text-sidebar-accent-foreground",
          activa && "bg-sidebar-accent",
        )}
      >
        {activa && (
          <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-sidebar-primary" />
        )}
        <Icono className="size-4 shrink-0" aria-hidden />
        {seccion.titulo}
        {insignia ? (
          <span
            className="ml-auto min-w-5 rounded-md bg-sidebar-foreground/12 px-1.5 py-px text-center text-[12px] font-semibold tabular-nums text-sidebar-accent-foreground"
            aria-label={`${insignia} ${insignia === 1 ? "pedido" : "pedidos"} por preparar`}
          >
            {insignia > 99 ? "99+" : insignia}
          </span>
        ) : null}
      </Link>

      {abierta && seccion.hijos && (
        <ul className="mb-1 mt-0.5 flex flex-col gap-0.5">
          {seccion.hijos.map((hijo) => {
            const hijoEsActivo = dentroDe(ruta, hijo.href);
            return (
              <li key={hijo.href}>
                <Link
                  href={hijo.href}
                  onClick={alNavegar}
                  aria-current={hijoEsActivo ? "page" : undefined}
                  className={cn(
                    "relative flex h-8 items-center rounded-lg pl-9 pr-2.5 text-[13px] text-sidebar-muted outline-none transition-colors",
                    "hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                    "focus-visible:ring-2 focus-visible:ring-sidebar-ring",
                    hijoEsActivo && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
                  )}
                >
                  {hijoEsActivo && (
                    <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-full bg-sidebar-primary" />
                  )}
                  {hijo.titulo}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

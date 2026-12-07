import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { LogoKonpify } from "@/components/marca/logo";
import { AvisadorPedidos } from "@/components/panel/avisador-pedidos";
import { AvisoVistaPrevia } from "@/components/panel/aviso-vista-previa";
import { MenuUsuario, MenuUsuarioEsqueleto } from "@/components/panel/menu-usuario";
import { BarraLateral, BarraLateralEstatica } from "@/components/panel/navegacion";
import { NavegacionMovil } from "@/components/panel/navegacion-movil";
import { SelectorTienda } from "@/components/panel/selector-tienda";

/**
 * Armazón del panel: barra superior y lateral negras, contenido claro.
 * La sesión se lee solo dentro de <Suspense> (Cache Components): el resto del
 * armazón es estático y carga al instante.
 */
export default function LayoutPanel({ children }: { children: ReactNode }) {
  // El selector de tienda va abajo en la barra lateral, encima de Configuración.
  const selector = (
    <Suspense fallback={<span aria-hidden className="block h-9 w-full animate-pulse rounded-lg bg-sidebar-accent" />}>
      <SelectorTienda />
    </Suspense>
  );

  return (
    <div className="flex min-h-dvh flex-col bg-sidebar">
      <a
        href="#contenido"
        className="sr-only z-50 rounded-md bg-white px-3 py-2 text-sm font-medium text-foreground focus:not-sr-only focus:fixed focus:left-3 focus:top-3"
      >
        Saltar al contenido
      </a>
      <AvisoVistaPrevia />
      {/* Lee la ruta actual (usePathname): con Cache Components tiene que ir dentro de Suspense. */}
      <Suspense fallback={null}>
        <AvisadorPedidos />
      </Suspense>

      <header className="sticky top-0 z-30 flex h-14 print:hidden shrink-0 items-center gap-2 bg-sidebar px-2 md:px-4">
        <NavegacionMovil pie={selector} />
        <Link
          href="/"
          className="flex items-center gap-2.5 rounded-lg px-1 py-1 outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          <LogoKonpify tamano={30} />
          <span className="hidden text-[15px] font-semibold tracking-tight text-white sm:inline">Konpify</span>
        </Link>
        <div className="ml-auto">
          <Suspense fallback={<MenuUsuarioEsqueleto />}>
            <MenuUsuario />
          </Suspense>
        </div>
      </header>

      <div className="flex flex-1">
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-60 shrink-0 md:block print:hidden">
          <Suspense fallback={<BarraLateralEstatica pie={selector} />}>
            <BarraLateral pie={selector} />
          </Suspense>
        </aside>
        <main id="contenido" className="min-w-0 flex-1 bg-background md:rounded-tl-2xl">
          {children}
        </main>
      </div>
    </div>
  );
}

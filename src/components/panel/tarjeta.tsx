import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/** Tarjeta de formulario del panel (columna principal o lateral). */
export function Tarjeta({
  titulo,
  descripcion,
  accion,
  children,
  className,
  sinRelleno = false,
}: {
  titulo?: string;
  descripcion?: ReactNode;
  accion?: ReactNode;
  children: ReactNode;
  className?: string;
  sinRelleno?: boolean;
}) {
  return (
    <section className={cn("rounded-xl border bg-card shadow-xs", className)}>
      {titulo && (
        <header className="flex items-start justify-between gap-3 px-5 pt-4">
          <div>
            <h2 className="text-sm font-semibold">{titulo}</h2>
            {descripcion && <p className="mt-0.5 text-[13px] text-muted-foreground">{descripcion}</p>}
          </div>
          {accion}
        </header>
      )}
      <div className={cn(!sinRelleno && "grid gap-4 p-5", sinRelleno && "pt-3")}>{children}</div>
    </section>
  );
}

/** Barra fija de «Cambios no guardados» (patrón del admin de referencia). */
export function BarraGuardado({
  visible,
  guardando,
  alDescartar,
  textoGuardar = "Guardar",
}: {
  visible: boolean;
  guardando: boolean;
  alDescartar: () => void;
  textoGuardar?: string;
}) {
  if (!visible) return null;
  return (
    <div className="sticky top-16 z-20 mb-5 flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5 shadow-lg">
      <span className="text-sm font-medium text-white">Cambios no guardados</span>
      <div className="ml-auto flex gap-2">
        <button
          type="button"
          onClick={alDescartar}
          className="h-7 rounded-lg border border-white/20 px-2.5 text-[0.8rem] font-medium text-white outline-none hover:bg-white/10 focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        >
          Descartar
        </button>
        <button
          type="submit"
          disabled={guardando}
          className="h-7 rounded-lg bg-primary px-2.5 text-[0.8rem] font-medium text-primary-foreground outline-none hover:bg-primary-hover focus-visible:ring-2 focus-visible:ring-white disabled:opacity-60"
        >
          {guardando ? "Guardando…" : textoGuardar}
        </button>
      </div>
    </div>
  );
}

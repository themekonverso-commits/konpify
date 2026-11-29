import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Patrón de cabecera de página del admin: título a la izquierda y, a la
 * derecha, como mucho una acción primaria (roja) y el resto secundarias.
 */
export function Pagina({
  titulo,
  descripcion,
  acciones,
  children,
  className,
}: {
  titulo: string;
  descripcion?: ReactNode;
  acciones?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8", className)}>
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">{titulo}</h1>
          {descripcion && <p className="mt-1 text-sm text-muted-foreground">{descripcion}</p>}
        </div>
        {acciones && <div className="flex flex-wrap items-center gap-2">{acciones}</div>}
      </header>
      {children}
    </div>
  );
}

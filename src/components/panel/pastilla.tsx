import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/**
 * Pastilla de estado, solo con la paleta negro/rojo/blanco:
 * - neutro: estados en reposo (Borrador, Archivado, Sin seguimiento).
 * - hecho: algo terminado o vigente (Activo, Pagado, Preparado).
 * - atencion: pide una acción (Pendiente, No preparado). Lleva punto.
 * - critico: algo grave (Cancelado, Fraude, Disputa).
 */
export type TonoPastilla = "neutro" | "hecho" | "atencion" | "critico";

const TONOS: Record<TonoPastilla, string> = {
  neutro: "bg-muted text-[#3d3d3a]",
  hecho: "bg-tinta text-white",
  atencion: "bg-rojo-suave text-rojo-texto",
  critico: "bg-primary text-primary-foreground",
};

export function Pastilla({
  tono = "neutro",
  children,
  className,
}: {
  tono?: TonoPastilla;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex h-[22px] items-center gap-1.5 rounded-full px-2.5 text-xs font-medium whitespace-nowrap",
        TONOS[tono],
        className,
      )}
    >
      {tono === "atencion" && <span aria-hidden className="size-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

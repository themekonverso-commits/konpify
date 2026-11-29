"use client";

import { PinIcon } from "lucide-react";
import { useOptimistic, useTransition } from "react";
import { toast } from "sonner";
import { fijarInforme } from "@/lib/informes/acciones";
import { cn } from "@/lib/utils";

/** Fijar o soltar un informe (cada persona tiene los suyos). */
export function BotonFijar({ clave, nombre, fijado }: { clave: string; nombre: string; fijado: boolean }) {
  const [pendiente, iniciar] = useTransition();
  const [optimista, setOptimista] = useOptimistic(fijado);
  return (
    <button
      type="button"
      aria-pressed={optimista}
      aria-label={optimista ? `Dejar de fijar «${nombre}»` : `Fijar «${nombre}»`}
      title={optimista ? "Dejar de fijar" : "Fijar arriba"}
      disabled={pendiente}
      onClick={() =>
        iniciar(async () => {
          setOptimista(!optimista);
          const r = await fijarInforme(clave, !optimista);
          if (!r.ok) toast.error(r.error);
        })
      }
      className={cn(
        "flex size-8 items-center justify-center rounded-md outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring",
        optimista ? "text-primary" : "text-muted-foreground/60 hover:text-foreground",
      )}
    >
      <PinIcon aria-hidden className={cn("size-4", optimista && "fill-current")} />
    </button>
  );
}

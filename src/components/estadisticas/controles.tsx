"use client";

import { RefreshCwIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { SelectorComparacion } from "@/components/informes/selector-comparacion";
import { SelectorFechas } from "@/components/informes/selector-fechas";
import { Button } from "@/components/ui/button";
import { resolverRango, type EstadoInforme, type Rango } from "@/lib/informes/vista";
import { cn } from "@/lib/utils";

/** Rango y comparación del panel. Viajan en la URL (?r= y ?c=) y el servidor vuelve a calcular. */
export function ControlesPanel({ rango, comparar, hoy, actualizado }: { rango: Rango; comparar: EstadoInforme["comparar"]; hoy: string; actualizado: string }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const ir = (r: Rango, c: EstadoInforme["comparar"]) => {
    const q = new URLSearchParams();
    q.set("r", "atajo" in r ? r.atajo : `${r.desde}_${r.hasta}`);
    q.set("c", typeof c === "object" ? `${c.desde}_${c.hasta}` : c);
    iniciar(() => router.push(`/estadisticas?${q}`));
  };
  return (
    <div className="mb-4 flex flex-wrap items-center gap-2 print:hidden">
      <SelectorFechas rango={rango} hoy={hoy} alCambiar={(r) => ir(r, comparar)} />
      <SelectorComparacion valor={comparar} periodo={resolverRango(rango, hoy)} hoy={hoy} alCambiar={(c) => ir(rango, c)} />
      <span className="ml-auto text-[12px] text-muted-foreground" aria-live="polite">
        {pendiente ? "Actualizando…" : `Actualizado a las ${actualizado}`}
      </span>
      <Button variant="outline" size="sm" aria-label="Actualizar ahora" onClick={() => iniciar(() => router.refresh())}>
        <RefreshCwIcon aria-hidden className={cn("size-4", pendiente && "animate-spin motion-reduce:animate-none")} />
      </Button>
    </div>
  );
}

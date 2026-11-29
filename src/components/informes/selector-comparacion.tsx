"use client";

import { ArrowLeftRightIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { periodoComparacion } from "@/lib/informes/fechas";
import type { EstadoInforme } from "@/lib/informes/vista";
import { textoRango } from "./selector-fechas";

type Comparar = EstadoInforme["comparar"];
const OPCIONES = { no: "Sin comparación", periodo_anterior: "Periodo anterior", ano_anterior: "Año anterior", personalizado: "Personalizado" } as const;

/** Los cuatro modos de comparación de la referencia. */
export function SelectorComparacion({ valor, periodo, hoy, alCambiar }: { valor: Comparar; periodo: { desde: string; hasta: string }; hoy: string; alCambiar: (c: Comparar) => void }) {
  const [abierto, setAbierto] = useState(false);
  const modo = typeof valor === "object" ? "personalizado" : valor;
  const [propio, setPropio] = useState(() => (typeof valor === "object" ? valor : periodoComparacion({ ...periodo, comparar: "periodo_anterior" })!));
  const resuelto = periodoComparacion({ ...periodo, comparar: valor });

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <ArrowLeftRightIcon aria-hidden className="size-4" />
          {modo === "no" ? "Sin comparación" : `Comparar: ${resuelto ? textoRango(resuelto) : OPCIONES[modo]}`}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 p-2">
        <fieldset>
          <legend className="sr-only">Comparar con</legend>
          {(Object.keys(OPCIONES) as (keyof typeof OPCIONES)[]).map((k) => {
            const r = k === "no" ? null : k === "personalizado" ? propio : periodoComparacion({ ...periodo, comparar: k });
            return (
              <label key={k} className="flex cursor-pointer items-start gap-2.5 rounded-md px-2.5 py-2 text-[13px] hover:bg-muted">
                <input
                  type="radio"
                  name="comparar"
                  checked={modo === k}
                  onChange={() => {
                    alCambiar(k === "personalizado" ? propio : k);
                    if (k !== "personalizado") setAbierto(false);
                  }}
                  className="mt-0.5 size-4 accent-[#DE2A2A]"
                />
                <span>
                  {OPCIONES[k]}
                  {r && <span className="block text-[12px] text-muted-foreground">{textoRango(r)}</span>}
                </span>
              </label>
            );
          })}
        </fieldset>
        {modo === "personalizado" && (
          <div className="grid grid-cols-2 gap-2 border-t px-2.5 pb-1 pt-3">
            {(["desde", "hasta"] as const).map((k) => (
              <label key={k} className="grid gap-1 text-[12px] font-medium text-muted-foreground">
                {k === "desde" ? "Desde" : "Hasta"}
                <input
                  type="date"
                  value={propio[k]}
                  max={hoy}
                  onChange={(e) => {
                    if (!/^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) return;
                    const n = { ...propio, [k]: e.target.value };
                    const ordenado = n.desde <= n.hasta ? n : { desde: n.hasta, hasta: n.desde };
                    setPropio(ordenado);
                    alCambiar(ordenado);
                  }}
                  className="h-9 rounded-lg border bg-background px-2 text-sm font-normal text-foreground"
                />
              </label>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

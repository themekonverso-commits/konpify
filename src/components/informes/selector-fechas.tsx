"use client";

import { CalendarIcon, ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ATAJOS, resolverRango, textoFecha, textoRango, type Atajo, type Rango } from "@/lib/informes/vista";

export { textoRango };
import { cn } from "@/lib/utils";

const fmtMes = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" });
const pad = (n: number) => String(n).padStart(2, "0");


/** Selector de rango: atajos a la izquierda y calendario doble (como en la referencia). */
export function SelectorFechas({ rango, hoy, alCambiar }: { rango: Rango; hoy: string; alCambiar: (r: Rango) => void }) {
  const [abierto, setAbierto] = useState(false);
  const actual = resolverRango(rango, hoy);
  const etiqueta = "atajo" in rango ? ATAJOS[rango.atajo] : textoRango(actual);

  return (
    <Popover open={abierto} onOpenChange={setAbierto}>
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className="gap-2">
          <CalendarIcon aria-hidden className="size-4" />
          {etiqueta}
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-[min(100vw-1rem,720px)]">
        {abierto && (
          <Panel
            inicial={rango}
            hoy={hoy}
            alCancelar={() => setAbierto(false)}
            alAplicar={(r) => {
              alCambiar(r);
              setAbierto(false);
            }}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

function Panel({ inicial, hoy, alAplicar, alCancelar }: { inicial: Rango; hoy: string; alAplicar: (r: Rango) => void; alCancelar: () => void }) {
  const [borrador, setBorrador] = useState<Rango>(inicial);
  const r = resolverRango(borrador, hoy);
  // Primer clic: inicio; segundo: fin (si va antes, se intercambian).
  const [eligiendoFin, setEligiendoFin] = useState(false);
  const [sobre, setSobre] = useState<string | null>(null);
  const [mes, setMes] = useState(() => {
    const [a, m] = r.hasta.split("-").map(Number);
    return m === 1 ? { a: a - 1, m: 12 } : { a, m: m - 1 };
  });
  const siguiente = mes.m === 12 ? { a: mes.a + 1, m: 1 } : { a: mes.a, m: mes.m + 1 };

  const elegir = (d: string) => {
    if (!eligiendoFin) {
      setBorrador({ desde: d, hasta: d });
      setEligiendoFin(true);
    } else {
      setBorrador(d < r.desde ? { desde: d, hasta: r.desde } : { desde: r.desde, hasta: d });
      setEligiendoFin(false);
      setSobre(null);
    }
  };
  const vista = eligiendoFin && sobre ? (sobre < r.desde ? { desde: sobre, hasta: r.desde } : { desde: r.desde, hasta: sobre }) : r;

  return (
    <div className="flex flex-col sm:flex-row">
      <ul aria-label="Atajos" className="flex max-h-72 shrink-0 flex-row flex-wrap gap-1 overflow-y-auto border-b p-2 sm:max-h-none sm:w-48 sm:flex-col sm:flex-nowrap sm:border-b-0 sm:border-r">
        {(Object.keys(ATAJOS) as Atajo[]).map((a) => (
          <li key={a}>
            <button
              type="button"
              onClick={() => {
                setBorrador({ atajo: a });
                setEligiendoFin(false);
                const h = resolverRango({ atajo: a }, hoy).hasta.split("-").map(Number);
                setMes(h[1] === 1 ? { a: h[0] - 1, m: 12 } : { a: h[0], m: h[1] - 1 });
              }}
              aria-pressed={"atajo" in borrador && borrador.atajo === a}
              className="w-full rounded-md px-2.5 py-1.5 text-left text-[13px] hover:bg-muted aria-pressed:bg-tinta aria-pressed:text-white"
            >
              {ATAJOS[a]}
            </button>
          </li>
        ))}
      </ul>
      <div className="min-w-0 flex-1 p-4">
        <div className="mb-3 grid grid-cols-2 gap-3">
          {(["desde", "hasta"] as const).map((k) => (
            <label key={k} className="grid gap-1 text-[12px] font-medium text-muted-foreground">
              {k === "desde" ? "Fecha de inicio" : "Fecha de finalización"}
              <input
                type="date"
                value={r[k]}
                max={hoy}
                onChange={(e) => {
                  const v = e.target.value;
                  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return;
                  const n = { ...r, [k]: v };
                  setBorrador(n.desde <= n.hasta ? n : { desde: n.hasta, hasta: n.desde });
                }}
                className="h-9 rounded-lg border bg-background px-2 text-sm font-normal text-foreground"
              />
            </label>
          ))}
        </div>
        <div className="flex items-center justify-between">
          <Button variant="ghost" size="icon" aria-label="Mes anterior" onClick={() => setMes(mes.m === 1 ? { a: mes.a - 1, m: 12 } : { a: mes.a, m: mes.m - 1 })}>
            <ChevronLeftIcon aria-hidden />
          </Button>
          <Button variant="ghost" size="icon" aria-label="Mes siguiente" onClick={() => setMes(siguiente)}>
            <ChevronRightIcon aria-hidden />
          </Button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2" onMouseLeave={() => setSobre(null)}>
          {[mes, siguiente].map((x, i) => (
            <Mes key={`${x.a}-${x.m}`} a={x.a} m={x.m} hoy={hoy} rango={vista} alElegir={elegir} alPasar={setSobre} ocultarEnMovil={i === 1} />
          ))}
        </div>
        <p className="mt-2 text-[12px] text-muted-foreground" aria-live="polite">
          {eligiendoFin ? "Elige el último día." : textoRango(r)}
        </p>
        <div className="mt-3 flex justify-end gap-2 border-t pt-3">
          <Button variant="outline" size="sm" onClick={alCancelar}>
            Cancelar
          </Button>
          <Button size="sm" onClick={() => alAplicar(borrador)} disabled={eligiendoFin}>
            Aplicar
          </Button>
        </div>
      </div>
    </div>
  );
}

const DIAS = ["L", "M", "X", "J", "V", "S", "D"];

function Mes({ a, m, hoy, rango, alElegir, alPasar, ocultarEnMovil }: { a: number; m: number; hoy: string; rango: { desde: string; hasta: string }; alElegir: (d: string) => void; alPasar: (d: string) => void; ocultarEnMovil: boolean }) {
  const dias = new Date(Date.UTC(a, m, 0)).getUTCDate();
  const hueco = (new Date(Date.UTC(a, m - 1, 1)).getUTCDay() + 6) % 7;
  return (
    <div className={cn(ocultarEnMovil && "hidden sm:block")}>
      <p className="mb-2 text-center text-sm font-semibold first-letter:uppercase">{fmtMes.format(new Date(Date.UTC(a, m - 1, 1)))}</p>
      <div role="grid" className="grid grid-cols-7 gap-y-0.5 text-center text-[13px]">
        {DIAS.map((d) => (
          <span key={d} role="columnheader" className="py-1 text-[11px] font-medium text-muted-foreground">
            {d}
          </span>
        ))}
        {Array.from({ length: hueco }, (_, i) => (
          <span key={`h${i}`} />
        ))}
        {Array.from({ length: dias }, (_, i) => {
          const d = `${a}-${pad(m)}-${pad(i + 1)}`;
          const extremo = d === rango.desde || d === rango.hasta;
          const dentro = d > rango.desde && d < rango.hasta;
          const futuro = d > hoy;
          return (
            <button
              key={d}
              type="button"
              disabled={futuro}
              onClick={() => alElegir(d)}
              onMouseEnter={() => alPasar(d)}
              aria-label={textoFecha(d)}
              aria-pressed={extremo}
              className={cn(
                "h-8 tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:text-muted-foreground/40",
                dentro && "bg-rojo-suave text-rojo-texto",
                extremo ? "rounded-md bg-primary font-semibold text-primary-foreground" : !futuro && "rounded-md hover:bg-muted",
                d === hoy && !extremo && "font-semibold underline underline-offset-4",
              )}
            >
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

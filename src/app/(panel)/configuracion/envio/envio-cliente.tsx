"use client";

import { Trash2Icon } from "lucide-react";
import { useActionState, useRef, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { crearImpuesto, crearTarifa, eliminarImpuesto, eliminarTarifa, type Estado } from "@/lib/clientes/acciones";
import { PAISES } from "@/lib/clientes/esquemas";

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

function useFormulario(accion: (prev: Estado, form: FormData) => Promise<Estado>, mensaje: string) {
  const ref = useRef<HTMLFormElement>(null);
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await accion(prev, form);
    if (r.ok) {
      toast.success(mensaje);
      ref.current?.reset();
    }
    return r;
  }, {});
  return { ref, estado, enviar, enviando };
}

export function FormTarifa({ moneda }: { moneda: string }) {
  const { ref, estado, enviar, enviando } = useFormulario(crearTarifa, "Tarifa añadida");
  return (
    <form ref={ref} action={enviar} className="grid gap-3 border-t bg-muted/30 px-5 py-4">
      <p className="text-sm font-medium">Añadir tarifa</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_120px_140px]">
        <div className="grid gap-1.5">
          <Label htmlFor="t-nombre">Nombre</Label>
          <Input id="t-nombre" name="nombre" required placeholder="Envío estándar (2-4 días)" className="h-9 bg-white text-base md:text-sm" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="t-precio">Precio ({moneda})</Label>
          <Input id="t-precio" name="precio" inputMode="decimal" required placeholder="4,95" className="cifras h-9 bg-white text-base md:text-sm" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="t-minimo">Pedido mínimo</Label>
          <Input id="t-minimo" name="minimo" inputMode="decimal" placeholder="Opcional" className="cifras h-9 bg-white text-base md:text-sm" />
        </div>
      </div>
      <fieldset>
        <legend className="mb-1.5 text-sm font-medium">Países</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {Object.entries(PAISES).map(([codigo, nombre]) => (
            <label key={codigo} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="paises" value={codigo} defaultChecked={codigo === "ES"} className="size-4 accent-[var(--primary)]" />
              {nombre}
            </label>
          ))}
        </div>
      </fieldset>
      {estado.error && (
        <p role="alert" className="text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" disabled={enviando}>
          {enviando ? "Añadiendo…" : "Añadir tarifa"}
        </Button>
      </div>
    </form>
  );
}

export function FormImpuesto() {
  const { ref, estado, enviar, enviando } = useFormulario(crearImpuesto, "Impuesto añadido");
  return (
    <form ref={ref} action={enviar} className="grid gap-3 border-t bg-muted/30 px-5 py-4">
      <p className="text-sm font-medium">Añadir impuesto</p>
      <div className="grid gap-3 sm:grid-cols-[1fr_1fr_120px]">
        <div className="grid gap-1.5">
          <Label htmlFor="i-pais">País</Label>
          <select id="i-pais" name="pais" defaultValue="ES" className={claseSelect}>
            {Object.entries(PAISES).map(([codigo, nombre]) => (
              <option key={codigo} value={codigo}>
                {nombre}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="i-nombre">Nombre</Label>
          <Input id="i-nombre" name="nombre" required placeholder="IVA" className="h-9 bg-white text-base md:text-sm" />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="i-tipo">Tipo (%)</Label>
          <Input id="i-tipo" name="tipo" inputMode="decimal" required placeholder="21" className="cifras h-9 bg-white text-base md:text-sm" />
        </div>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="envio" defaultChecked className="size-4 accent-[var(--primary)]" />
        Aplicar también al envío
      </label>
      {estado.error && (
        <p role="alert" className="text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}
      <div>
        <Button type="submit" size="sm" disabled={enviando}>
          {enviando ? "Añadiendo…" : "Añadir impuesto"}
        </Button>
      </div>
    </form>
  );
}

export function BotonEliminarFila({ tipo, id, nombre }: { tipo: "tarifa" | "impuesto"; id: string; nombre: string }) {
  const [trabajando, empezar] = useTransition();
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      disabled={trabajando}
      aria-label={`Eliminar ${nombre}`}
      onClick={() =>
        empezar(async () => {
          const r = tipo === "tarifa" ? await eliminarTarifa(id) : await eliminarImpuesto(id);
          if (r.error) toast.error(r.error);
        })
      }
    >
      <Trash2Icon aria-hidden />
    </Button>
  );
}

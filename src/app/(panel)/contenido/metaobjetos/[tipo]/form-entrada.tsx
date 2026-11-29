"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { CampoMetacampo, type Referencias } from "@/components/panel/campo-metacampo";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { BarraGuardado, Tarjeta } from "@/components/panel/tarjeta";
import { eliminarEntrada, guardarEntrada, type Estado } from "@/lib/metacampos/acciones";
import { nombreTipo, type Validaciones } from "@/lib/metacampos/tipos";

type Campo = { key: string; name: string; description: string; type: string; required: boolean; validations: Validaciones };
type Entrada = { id?: string; definicionId: string; handle: string; estado: "active" | "draft"; valores: Record<string, string> };

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

export function FormEntrada({
  definicion,
  campos,
  inicial,
  referencias,
}: {
  definicion: { nombre: string; tipo: string; publicable: boolean };
  campos: Campo[];
  inicial: Entrada;
  referencias: Referencias;
}) {
  const [e, setE] = useState(inicial);
  const [base, setBase] = useState(inicial);
  const [version, setVersion] = useState(0);
  const [estado, accion, guardando] = useActionState<Estado, FormData>(async (anterior, form) => {
    const r = await guardarEntrada(anterior, form);
    if (r.ok) {
      toast.success("Entrada guardada");
      setBase(JSON.parse(String(form.get("datos"))));
    }
    return r;
  }, {});
  const sucio = useMemo(() => JSON.stringify(e) !== JSON.stringify(base), [e, base]);
  const nueva = !inicial.id;

  return (
    <form action={accion} className="grid max-w-3xl gap-5">
      <input type="hidden" name="datos" value={JSON.stringify(e)} />
      <BarraGuardado
        visible={sucio && !nueva}
        guardando={guardando}
        alDescartar={() => {
          setE(base);
          setVersion((v) => v + 1);
        }}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={`/contenido/metaobjetos/${definicion.tipo}`} className="text-sm text-muted-foreground hover:text-foreground">
            {definicion.nombre}
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{nueva ? "Agregar entrada" : base.handle}</h1>
        </div>
        <div className="flex gap-2">
          {!nueva && (
            <ConfirmarEliminacion
              titulo="¿Eliminar esta entrada?"
              descripcion="Tu tienda dejará de recibirla. No se puede deshacer."
              accion={() => eliminarEntrada(inicial.id!, definicion.tipo)}
            />
          )}
          {(nueva || !sucio) && (
            <Button type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          )}
        </div>
      </div>

      {estado.error && (
        <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <div key={version} className="grid gap-5">
        <Tarjeta>
          {campos.map((c) => (
            <div key={c.key} className="grid gap-1.5">
              <Label htmlFor={`campo-${c.key}`}>
                {c.name}
                {c.required && <span className="text-rojo-texto"> *</span>}
                <span className="ml-1.5 text-xs font-normal text-muted-foreground">{nombreTipo(c.type)}</span>
              </Label>
              <CampoMetacampo
                id={`campo-${c.key}`}
                tipo={c.type}
                valor={e.valores[c.key] ?? ""}
                validaciones={c.validations}
                referencias={referencias}
                alCambiar={(v) => setE((x) => ({ ...x, valores: { ...x.valores, [c.key]: v } }))}
              />
              {c.description && <p className="text-[13px] text-muted-foreground">{c.description}</p>}
            </div>
          ))}
        </Tarjeta>

        <Tarjeta titulo="Opciones">
          {definicion.publicable && (
            <div className="grid gap-1.5 sm:max-w-xs">
              <Label htmlFor="estado">Estado</Label>
              <select id="estado" value={e.estado} onChange={(ev) => setE((x) => ({ ...x, estado: ev.target.value as Entrada["estado"] }))} className={claseSelect}>
                <option value="active">Activa</option>
                <option value="draft">Borrador</option>
              </select>
            </div>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="handle">Identificador</Label>
            <Input id="handle" value={e.handle} placeholder="Se genera a partir del nombre" onChange={(ev) => setE((x) => ({ ...x, handle: ev.target.value }))} className="h-9 bg-white font-mono text-base md:text-sm" />
          </div>
        </Tarjeta>
      </div>
    </form>
  );
}

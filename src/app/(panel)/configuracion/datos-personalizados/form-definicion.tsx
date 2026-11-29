"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { Tarjeta } from "@/components/panel/tarjeta";
import { eliminarDefinicion, guardarDefinicion, type Estado } from "@/lib/metacampos/acciones";
import { DUENOS, aClave, type SlugDueno } from "@/lib/metacampos/duenos";
import { ADMITEN_LISTA, NOMBRE_TIPO, TIPOS_BASE, type TipoBase, type Validaciones } from "@/lib/metacampos/tipos";

export type DatosDefinicion = {
  id?: string;
  dueno: SlugDueno;
  nombre: string;
  namespace: string;
  clave: string;
  descripcion: string;
  tipo: TipoBase;
  lista: boolean;
  validaciones: Validaciones;
  accesoTienda: boolean;
  condicionColeccion: boolean;
  filtrable: boolean;
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm disabled:opacity-60";

/** Campos de validación según el tipo (compartido con el formulario de metaobjetos). */
export function CamposValidacion({
  tipo,
  lista,
  v,
  alCambiar,
  prefijo,
}: {
  tipo: TipoBase;
  lista: boolean;
  v: Validaciones;
  alCambiar: (v: Validaciones) => void;
  prefijo: string;
}) {
  const numero = tipo === "number_integer" || tipo === "number_decimal";
  const texto = tipo === "single_line_text_field" || tipo === "multi_line_text_field" || tipo === "rich_text_field";
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {(numero || texto) && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor={`${prefijo}-min`}>{numero ? "Valor mínimo" : "Longitud mínima"}</Label>
            <Input id={`${prefijo}-min`} inputMode="decimal" value={v.min ?? ""} onChange={(e) => alCambiar({ ...v, min: e.target.value })} className="h-9 bg-white text-base md:text-sm" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${prefijo}-max`}>{numero ? "Valor máximo" : "Longitud máxima"}</Label>
            <Input id={`${prefijo}-max`} inputMode="decimal" value={v.max ?? ""} onChange={(e) => alCambiar({ ...v, max: e.target.value })} className="h-9 bg-white text-base md:text-sm" />
          </div>
        </>
      )}
      {tipo === "single_line_text_field" && !lista && (
        <div className="grid gap-1.5 sm:col-span-2">
          <Label htmlFor={`${prefijo}-opciones`}>Valores permitidos (opcional, separados por comas)</Label>
          <Input
            id={`${prefijo}-opciones`}
            defaultValue={(v.choices ?? []).join(", ")}
            placeholder="Algodón, Lino, Lana"
            onChange={(e) => alCambiar({ ...v, choices: [...new Set(e.target.value.split(",").map((x) => x.trim()).filter(Boolean))] })}
            className="h-9 bg-white text-base md:text-sm"
          />
        </div>
      )}
      {tipo === "rating" && (
        <div className="grid gap-1.5">
          <Label htmlFor={`${prefijo}-escala`}>Máximo de la escala</Label>
          <Input id={`${prefijo}-escala`} inputMode="numeric" value={v.scale_max ?? ""} placeholder="5" onChange={(e) => alCambiar({ ...v, scale_max: e.target.value })} className="h-9 bg-white text-base md:text-sm" />
        </div>
      )}
      {lista && (
        <>
          <div className="grid gap-1.5">
            <Label htmlFor={`${prefijo}-lmin`}>Mínimo de elementos</Label>
            <Input id={`${prefijo}-lmin`} inputMode="numeric" value={v.list_min ?? ""} onChange={(e) => alCambiar({ ...v, list_min: e.target.value })} className="h-9 bg-white text-base md:text-sm" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor={`${prefijo}-lmax`}>Máximo de elementos</Label>
            <Input id={`${prefijo}-lmax`} inputMode="numeric" value={v.list_max ?? ""} onChange={(e) => alCambiar({ ...v, list_max: e.target.value })} className="h-9 bg-white text-base md:text-sm" />
          </div>
        </>
      )}
    </div>
  );
}

export function FormDefinicion({ inicial, valores = 0 }: { inicial: DatosDefinicion; valores?: number }) {
  const [d, setD] = useState(inicial);
  const [claveTocada, setClaveTocada] = useState(Boolean(inicial.id));
  const [estado, accion, guardando] = useActionState<Estado, FormData>(guardarDefinicion, {});
  const nueva = !inicial.id;
  const set = <K extends keyof DatosDefinicion>(k: K, v: DatosDefinicion[K]) => setD((x) => ({ ...x, [k]: v }));

  return (
    <form action={accion} className="grid max-w-3xl gap-5">
      <input type="hidden" name="datos" value={JSON.stringify(d)} />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={`/configuracion/datos-personalizados/${d.dueno}`} className="text-sm text-muted-foreground hover:text-foreground">
            {DUENOS[d.dueno].nombre}
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{nueva ? "Agregar definición" : inicial.nombre}</h1>
        </div>
        <div className="flex gap-2">
          {!nueva && (
            <ConfirmarEliminacion
              titulo={`¿Eliminar «${inicial.nombre}»?`}
              descripcion={`${valores > 0 ? `Se borrarán también sus ${valores} valores guardados. ` : ""}Tu tienda dejará de recibir este campo. No se puede deshacer.`}
              accion={() => eliminarDefinicion(inicial.id!, d.dueno)}
            />
          )}
          <Button type="submit" disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </div>

      {estado.error && (
        <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <Tarjeta>
        <div className="grid gap-1.5">
          <Label htmlFor="nombre">Nombre</Label>
          <Input
            id="nombre"
            value={d.nombre}
            maxLength={120}
            placeholder="Material"
            onChange={(e) => {
              set("nombre", e.target.value);
              if (!claveTocada) set("clave", aClave(e.target.value));
            }}
            className="h-9 bg-white text-base md:text-sm"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="clave">Identificador</Label>
          <div className="flex items-center gap-1.5 font-mono text-sm">
            <Input
              aria-label="Espacio de nombres"
              value={d.namespace}
              disabled={!nueva}
              onChange={(e) => set("namespace", aClave(e.target.value) || e.target.value.toLowerCase())}
              className="h-9 w-32 bg-white font-mono text-base md:text-sm"
            />
            <span>.</span>
            <Input
              id="clave"
              value={d.clave}
              disabled={!nueva}
              onChange={(e) => {
                setClaveTocada(true);
                set("clave", aClave(e.target.value) || e.target.value.toLowerCase());
              }}
              className="h-9 bg-white font-mono text-base md:text-sm"
            />
          </div>
          <p className="text-[13px] text-muted-foreground">Es el nombre con el que llega a tu tienda por la API. No se puede cambiar después.</p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="descripcion">Descripción (opcional)</Label>
          <Textarea id="descripcion" rows={2} maxLength={500} value={d.descripcion} onChange={(e) => set("descripcion", e.target.value)} className="bg-white text-base md:text-sm" />
        </div>
      </Tarjeta>

      <Tarjeta titulo="Tipo" descripcion={nueva ? undefined : "El tipo no se puede cambiar: los valores guardados dependen de él."}>
        <div className="grid gap-3 sm:grid-cols-2">
          <select aria-label="Tipo" value={d.tipo} disabled={!nueva} onChange={(e) => setD((x) => ({ ...x, tipo: e.target.value as TipoBase, lista: false, validaciones: {} }))} className={claseSelect}>
            {TIPOS_BASE.map((t) => (
              <option key={t} value={t}>
                {NOMBRE_TIPO[t]}
              </option>
            ))}
          </select>
          {ADMITEN_LISTA.includes(d.tipo) && (
            <select aria-label="Uno o lista" value={d.lista ? "lista" : "uno"} disabled={!nueva} onChange={(e) => set("lista", e.target.value === "lista")} className={claseSelect}>
              <option value="uno">Un valor</option>
              <option value="lista">Lista de valores</option>
            </select>
          )}
        </div>
        <CamposValidacion tipo={d.tipo} lista={d.lista} v={d.validaciones} alCambiar={(v) => set("validaciones", v)} prefijo="def" />
      </Tarjeta>

      <Tarjeta titulo="Opciones">
        <label className="flex items-start gap-3">
          <Switch checked={d.accesoTienda} onCheckedChange={(v) => set("accesoTienda", v)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Acceso desde la tienda</span>
            <span className="block text-[13px] text-muted-foreground">La API pública incluye este campo con su {DUENOS[d.dueno].singular}.</span>
          </span>
        </label>
        {(d.dueno === "productos" || d.dueno === "variantes") && (
          <label className="flex items-start gap-3">
            <Switch checked={d.condicionColeccion} onCheckedChange={(v) => set("condicionColeccion", v)} className="mt-0.5" />
            <span>
              <span className="block text-sm font-medium">Usar como condición de colección</span>
              <span className="block text-[13px] text-muted-foreground">Podrás crear colecciones automáticas según su valor.</span>
            </span>
          </label>
        )}
        <label className="flex items-start gap-3">
          <Switch checked={d.filtrable} onCheckedChange={(v) => set("filtrable", v)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Filtrar en el panel</span>
            <span className="block text-[13px] text-muted-foreground">Reservado para los filtros de las listas.</span>
          </span>
        </label>
      </Tarjeta>
    </form>
  );
}

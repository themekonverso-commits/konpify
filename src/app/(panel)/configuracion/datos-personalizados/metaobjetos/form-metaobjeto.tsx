"use client";

import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { Tarjeta } from "@/components/panel/tarjeta";
import { eliminarDefinicionMetaobjeto, guardarDefinicionMetaobjeto, type Estado } from "@/lib/metacampos/acciones";
import { aClave } from "@/lib/metacampos/duenos";
import { ADMITEN_LISTA, NOMBRE_TIPO, TIPOS_BASE, type TipoBase, type Validaciones } from "@/lib/metacampos/tipos";
import { CamposValidacion } from "../form-definicion";

type Campo = {
  clave: string;
  nombre: string;
  descripcion: string;
  tipo: TipoBase;
  lista: boolean;
  obligatorio: boolean;
  validaciones: Validaciones;
  existente?: boolean;
};

export type DatosMetaobjeto = {
  id?: string;
  nombre: string;
  tipo: string;
  descripcion: string;
  campoNombre: string;
  accesoTienda: boolean;
  publicable: boolean;
  campos: Campo[];
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm disabled:opacity-60";

export function FormMetaobjeto({ inicial, entradas = 0 }: { inicial: DatosMetaobjeto; entradas?: number }) {
  const [m, setM] = useState(inicial);
  const [tipoTocado, setTipoTocado] = useState(Boolean(inicial.id));
  const [estado, accion, guardando] = useActionState<Estado, FormData>(guardarDefinicionMetaobjeto, {});
  const nueva = !inicial.id;
  const set = <K extends keyof DatosMetaobjeto>(k: K, v: DatosMetaobjeto[K]) => setM((x) => ({ ...x, [k]: v }));
  const setCampo = (i: number, c: Partial<Campo>) => set("campos", m.campos.map((x, j) => (j === i ? { ...x, ...c } : x)));
  const mover = (i: number, d: -1 | 1) => {
    const campos = [...m.campos];
    [campos[i], campos[i + d]] = [campos[i + d], campos[i]];
    set("campos", campos);
  };

  return (
    <form action={accion} className="grid max-w-3xl gap-5">
      <input
        type="hidden"
        name="datos"
        value={JSON.stringify({
          ...m,
          campos: m.campos.map((c) => ({
            clave: c.clave,
            nombre: c.nombre,
            descripcion: c.descripcion,
            tipo: c.tipo,
            lista: c.lista,
            obligatorio: c.obligatorio,
            validaciones: c.validaciones,
          })),
        })}
      />
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/configuracion/datos-personalizados" className="text-sm text-muted-foreground hover:text-foreground">
            Metaobjetos
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{nueva ? "Agregar definición" : inicial.nombre}</h1>
        </div>
        <div className="flex gap-2">
          {!nueva && (
            <ConfirmarEliminacion
              titulo={`¿Eliminar «${inicial.nombre}»?`}
              descripcion={`${entradas > 0 ? `Se borrarán también sus ${entradas} entradas. ` : ""}No se puede deshacer.`}
              accion={() => eliminarDefinicionMetaobjeto(inicial.id!)}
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
            value={m.nombre}
            maxLength={120}
            placeholder="Preguntas frecuentes"
            onChange={(e) => {
              set("nombre", e.target.value);
              if (!tipoTocado) set("tipo", aClave(e.target.value));
            }}
            className="h-9 bg-white text-base md:text-sm"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="tipo">Tipo</Label>
          <Input
            id="tipo"
            value={m.tipo}
            disabled={!nueva}
            onChange={(e) => {
              setTipoTocado(true);
              set("tipo", aClave(e.target.value) || e.target.value.toLowerCase());
            }}
            className="h-9 bg-white font-mono text-base md:text-sm"
          />
          <p className="text-[13px] text-muted-foreground">
            Identifica el metaobjeto en la API (<code className="font-mono">/metaobjects/{m.tipo || "tipo"}</code>). No se puede cambiar.
          </p>
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="descripcion">Descripción (opcional)</Label>
          <Textarea id="descripcion" rows={2} maxLength={500} value={m.descripcion} onChange={(e) => set("descripcion", e.target.value)} className="bg-white text-base md:text-sm" />
        </div>
      </Tarjeta>

      <Tarjeta
        titulo="Campos"
        descripcion="Cada entrada tendrá estos campos. El tipo de un campo ya guardado no se puede cambiar."
        accion={
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => set("campos", [...m.campos, { clave: "", nombre: "", descripcion: "", tipo: "single_line_text_field", lista: false, obligatorio: false, validaciones: {} }])}
          >
            <PlusIcon aria-hidden /> Agregar campo
          </Button>
        }
      >
        {m.campos.length === 0 && <p className="text-[13px] text-muted-foreground">Añade al menos un campo.</p>}
        {m.campos.map((c, i) => (
          <fieldset key={i} className="grid gap-3 rounded-lg border p-3">
            <legend className="sr-only">Campo {i + 1}</legend>
            <div className="grid gap-3 sm:grid-cols-[1fr_1fr_auto]">
              <div className="grid gap-1.5">
                <Label htmlFor={`c-nombre-${i}`}>Nombre</Label>
                <Input
                  id={`c-nombre-${i}`}
                  value={c.nombre}
                  placeholder="Pregunta"
                  onChange={(e) => setCampo(i, { nombre: e.target.value, ...(c.existente ? {} : { clave: aClave(e.target.value) }) })}
                  className="h-9 bg-white text-base md:text-sm"
                />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor={`c-clave-${i}`}>Identificador</Label>
                <Input id={`c-clave-${i}`} value={c.clave} disabled={c.existente} onChange={(e) => setCampo(i, { clave: aClave(e.target.value) || e.target.value.toLowerCase() })} className="h-9 bg-white font-mono text-base md:text-sm" />
              </div>
              <div className="flex items-end gap-1">
                <Button type="button" variant="ghost" size="icon" aria-label="Subir campo" disabled={i === 0} onClick={() => mover(i, -1)}>
                  <ArrowUpIcon aria-hidden />
                </Button>
                <Button type="button" variant="ghost" size="icon" aria-label="Bajar campo" disabled={i === m.campos.length - 1} onClick={() => mover(i, 1)}>
                  <ArrowDownIcon aria-hidden />
                </Button>
                <Button type="button" variant="ghost" size="icon" aria-label={`Quitar el campo ${c.nombre || i + 1}`} onClick={() => set("campos", m.campos.filter((_, j) => j !== i))}>
                  <Trash2Icon aria-hidden />
                </Button>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <select aria-label="Tipo del campo" value={c.tipo} disabled={c.existente} onChange={(e) => setCampo(i, { tipo: e.target.value as TipoBase, lista: false, validaciones: {} })} className={claseSelect}>
                {TIPOS_BASE.map((t) => (
                  <option key={t} value={t}>
                    {NOMBRE_TIPO[t]}
                  </option>
                ))}
              </select>
              {ADMITEN_LISTA.includes(c.tipo) ? (
                <select aria-label="Uno o lista" value={c.lista ? "lista" : "uno"} disabled={c.existente} onChange={(e) => setCampo(i, { lista: e.target.value === "lista" })} className={claseSelect}>
                  <option value="uno">Un valor</option>
                  <option value="lista">Lista de valores</option>
                </select>
              ) : (
                <span />
              )}
              <label className="flex items-center gap-2 text-sm">
                <Switch checked={c.obligatorio} onCheckedChange={(v) => setCampo(i, { obligatorio: v })} />
                Obligatorio
              </label>
            </div>
            <CamposValidacion tipo={c.tipo} lista={c.lista} v={c.validaciones} alCambiar={(v) => setCampo(i, { validaciones: v })} prefijo={`c${i}`} />
          </fieldset>
        ))}
      </Tarjeta>

      <Tarjeta titulo="Opciones">
        <div className="grid gap-1.5 sm:max-w-xs">
          <Label htmlFor="campo-nombre">Campo que da nombre a cada entrada</Label>
          <select id="campo-nombre" value={m.campoNombre} onChange={(e) => set("campoNombre", e.target.value)} className={claseSelect}>
            <option value="">El primer texto de una línea</option>
            {m.campos.filter((c) => c.clave).map((c) => (
              <option key={c.clave} value={c.clave}>
                {c.nombre || c.clave}
              </option>
            ))}
          </select>
        </div>
        <label className="flex items-start gap-3">
          <Switch checked={m.publicable} onCheckedChange={(v) => set("publicable", v)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Estados activo y borrador</span>
            <span className="block text-[13px] text-muted-foreground">Las entradas en borrador no llegan a tu tienda.</span>
          </span>
        </label>
        <label className="flex items-start gap-3">
          <Switch checked={m.accesoTienda} onCheckedChange={(v) => set("accesoTienda", v)} className="mt-0.5" />
          <span>
            <span className="block text-sm font-medium">Acceso desde la tienda</span>
            <span className="block text-[13px] text-muted-foreground">La API pública devuelve las entradas activas.</span>
          </span>
        </label>
      </Tarjeta>
    </form>
  );
}

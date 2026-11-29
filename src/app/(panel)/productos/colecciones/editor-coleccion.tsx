"use client";

import { ImageIcon, MoreHorizontalIcon, PlusIcon, SearchIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import { BarraGuardado, Tarjeta } from "@/components/panel/tarjeta";
import { eliminarColeccion, guardarColeccion, type EstadoColeccion } from "@/lib/catalogo/acciones-colecciones";
import {
  COLUMNAS,
  NOMBRE_COLUMNA,
  NOMBRE_ORDEN,
  NOMBRE_RELACION,
  ORDENES,
  RELACIONES_POR_COLUMNA,
  esColumnaMetacampo,
  esNumerica,
  relacionesDeMetacampo,
  sinValor,
  type ColeccionEntrada,
  type ColumnaRegla,
} from "@/lib/catalogo/esquemas";
import { aHandle } from "@/lib/catalogo/formato";

type MetacampoCondicion = { id: string; name: string; type: string; owner_type: "PRODUCT" | "PRODUCTVARIANT" };

type Producto = { id: string; title: string; status: string; imagen: string | null };

export const COLECCION_VACIA: ColeccionEntrada = {
  titulo: "",
  descripcion: "",
  tipo: "manual",
  disyuntiva: false,
  orden: "MANUAL",
  handle: "",
  imagen: "",
  seoTitulo: "",
  seoDescripcion: "",
  reglas: [],
  productos: [],
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

export function EditorColeccion({
  inicial,
  productos,
  porRegla = [],
  metacampos = [],
}: {
  inicial: ColeccionEntrada;
  productos: Producto[];
  porRegla?: string[];
  metacampos?: MetacampoCondicion[];
}) {
  const [c, setC] = useState(inicial);
  const [base, setBase] = useState(inicial);
  const [busqueda, setBusqueda] = useState("");
  const [confirmar, setConfirmar] = useState(false);
  const [borrando, empezarBorrado] = useTransition();
  const [estado, accion, guardando] = useActionState<EstadoColeccion, FormData>(async (anterior, form) => {
    const r = await guardarColeccion(anterior, form);
    if (r.ok) {
      toast.success("Colección guardada");
      setBase(JSON.parse(String(form.get("datos"))));
    }
    return r;
  }, {});

  const sucio = useMemo(() => JSON.stringify(c) !== JSON.stringify(base), [c, base]);
  const set = <K extends keyof ColeccionEntrada>(k: K, v: ColeccionEntrada[K]) => setC((x) => ({ ...x, [k]: v }));
  const setRegla = (i: number, cambios: Partial<ColeccionEntrada["reglas"][number]>) =>
    set("reglas", c.reglas.map((r, j) => (j === i ? { ...r, ...cambios } : r)));

  const filtrados = productos.filter((p) => p.title.toLowerCase().includes(busqueda.trim().toLowerCase()));
  const miembrosPorRegla = productos.filter((p) => porRegla.includes(p.id));

  return (
    <form action={accion}>
      <input type="hidden" name="datos" value={JSON.stringify(c)} />
      <BarraGuardado visible={sucio} guardando={guardando} alDescartar={() => setC(base)} />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/productos/colecciones" className="text-sm text-muted-foreground hover:text-foreground">
            Colecciones
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{base.titulo || "Crear colección"}</h1>
        </div>
        <div className="flex gap-2">
          {inicial.id && (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="outline">
                  Más acciones <MoreHorizontalIcon aria-hidden />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmar(true)}>
                  <Trash2Icon aria-hidden /> Eliminar colección
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!sucio && !inicial.id && (
            <Button type="submit" disabled={guardando}>
              Guardar
            </Button>
          )}
        </div>
      </div>

      {estado.error && (
        <p role="alert" className="mb-5 rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-5">
          <Tarjeta>
            <div className="grid gap-1.5">
              <Label htmlFor="titulo">Título</Label>
              <Input id="titulo" value={c.titulo} maxLength={255} placeholder="Novedades de verano" onChange={(e) => set("titulo", e.target.value)} className="h-9 bg-white text-base md:text-sm" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="descripcion">Descripción</Label>
              <Textarea id="descripcion" value={c.descripcion} rows={4} onChange={(e) => set("descripcion", e.target.value)} className="bg-white text-base md:text-sm" />
            </div>
          </Tarjeta>

          <Tarjeta titulo="Tipo de colección">
            <RadioGroup value={c.tipo} onValueChange={(v) => set("tipo", v as ColeccionEntrada["tipo"])} className="grid gap-2">
              {[
                { v: "manual", t: "Manual", d: "Eliges tú los productos, uno a uno." },
                { v: "smart", t: "Automática", d: "Entran solos los productos que cumplan las condiciones." },
              ].map((o) => (
                <Label key={o.v} htmlFor={`tipo-${o.v}`} className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary">
                  <RadioGroupItem id={`tipo-${o.v}`} value={o.v} className="mt-0.5" />
                  <span>
                    <span className="block text-sm font-medium">{o.t}</span>
                    <span className="block text-[13px] text-muted-foreground">{o.d}</span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </Tarjeta>

          {c.tipo === "smart" ? (
            <Tarjeta titulo="Condiciones">
              <fieldset className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
                <legend className="sr-only">Cómo combinar las condiciones</legend>
                <span className="text-muted-foreground">Los productos deben cumplir:</span>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={!c.disyuntiva} onChange={() => set("disyuntiva", false)} className="accent-[var(--primary)]" />
                  todas las condiciones
                </label>
                <label className="flex items-center gap-2">
                  <input type="radio" checked={c.disyuntiva} onChange={() => set("disyuntiva", true)} className="accent-[var(--primary)]" />
                  cualquier condición
                </label>
              </fieldset>

              {c.reglas.map((r, i) => {
                const metacampo = esColumnaMetacampo(r.columna) ? metacampos.find((m) => m.id === r.definicion) : undefined;
                const relaciones: readonly string[] = esColumnaMetacampo(r.columna)
                  ? relacionesDeMetacampo(metacampo?.type ?? "")
                  : RELACIONES_POR_COLUMNA[r.columna as ColumnaRegla];
                const numerica = esColumnaMetacampo(r.columna)
                  ? metacampo?.type === "number_integer" || metacampo?.type === "number_decimal"
                  : esNumerica(r.columna as ColumnaRegla);
                const valorSelect = esColumnaMetacampo(r.columna) ? `mf:${r.definicion ?? ""}` : r.columna;
                return (
                  <div key={i} className="grid gap-2 sm:grid-cols-[1fr_1fr_1fr_auto] sm:items-center">
                    <select
                      aria-label={`Campo de la condición ${i + 1}`}
                      value={valorSelect}
                      onChange={(e) => {
                        const v = e.target.value;
                        if (v.startsWith("mf:")) {
                          const m = metacampos.find((x) => x.id === v.slice(3));
                          if (!m) return;
                          setRegla(i, {
                            columna: m.owner_type === "PRODUCT" ? "PRODUCT_METAFIELD_DEFINITION" : "VARIANT_METAFIELD_DEFINITION",
                            definicion: m.id,
                            relacion: relacionesDeMetacampo(m.type)[0],
                            condicion: m.type === "boolean" ? "true" : "",
                          });
                        } else {
                          const columna = v as ColumnaRegla;
                          setRegla(i, { columna, definicion: undefined, relacion: RELACIONES_POR_COLUMNA[columna][0], condicion: "" });
                        }
                      }}
                      className={claseSelect}
                    >
                      {COLUMNAS.map((col) => (
                        <option key={col} value={col}>
                          {NOMBRE_COLUMNA[col]}
                        </option>
                      ))}
                      {metacampos.length > 0 && (
                        <optgroup label="Metacampos">
                          {metacampos.map((m) => (
                            <option key={m.id} value={`mf:${m.id}`}>
                              {m.name}
                              {m.owner_type === "PRODUCTVARIANT" ? " (variante)" : ""}
                            </option>
                          ))}
                        </optgroup>
                      )}
                    </select>
                    <select aria-label={`Relación de la condición ${i + 1}`} value={r.relacion} onChange={(e) => setRegla(i, { relacion: e.target.value })} className={claseSelect}>
                      {relaciones.map((rel) => (
                        <option key={rel} value={rel}>
                          {NOMBRE_RELACION[rel]}
                        </option>
                      ))}
                    </select>
                    {sinValor(r.relacion) ? (
                      <span className="text-[13px] text-muted-foreground">Sin valor</span>
                    ) : metacampo?.type === "boolean" ? (
                      <select aria-label={`Valor de la condición ${i + 1}`} value={r.condicion} onChange={(e) => setRegla(i, { condicion: e.target.value })} className={claseSelect}>
                        <option value="true">Verdadero</option>
                        <option value="false">Falso</option>
                      </select>
                    ) : (
                      <Input
                        aria-label={`Valor de la condición ${i + 1}`}
                        value={r.condicion}
                        inputMode={numerica ? "decimal" : undefined}
                        placeholder={numerica ? (r.columna === "VARIANT_WEIGHT" ? "250" : "19,99") : "verano"}
                        onChange={(e) => setRegla(i, { condicion: e.target.value })}
                        className="h-9 bg-white text-base md:text-sm"
                      />
                    )}
                    <Button type="button" variant="ghost" size="icon" aria-label={`Quitar la condición ${i + 1}`} onClick={() => set("reglas", c.reglas.filter((_, j) => j !== i))}>
                      <Trash2Icon aria-hidden />
                    </Button>
                  </div>
                );
              })}
              <div>
                <Button type="button" variant="outline" size="sm" onClick={() => set("reglas", [...c.reglas, { columna: "TAG", relacion: "EQUALS", condicion: "" }])}>
                  <PlusIcon aria-hidden /> Añadir condición
                </Button>
              </div>

              {inicial.id && (
                <div className="rounded-lg bg-muted/50 p-3">
                  <p className="text-[13px] font-medium">
                    Ahora mismo {miembrosPorRegla.length === 1 ? "entra 1 producto" : `entran ${miembrosPorRegla.length} productos`}
                    {sucio && " (se recalcula al guardar)"}
                  </p>
                  {miembrosPorRegla.length > 0 && (
                    <p className="mt-1 line-clamp-3 text-[13px] text-muted-foreground">{miembrosPorRegla.map((p) => p.title).join(" · ")}</p>
                  )}
                </div>
              )}
            </Tarjeta>
          ) : (
            <Tarjeta titulo="Productos" descripcion={`${c.productos.length} en la colección`} sinRelleno>
              <div className="flex items-center gap-2 border-y px-5 py-2">
                <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
                <input
                  type="search"
                  aria-label="Buscar productos"
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar productos"
                  className="h-8 min-w-0 flex-1 bg-transparent text-base outline-none md:text-sm"
                />
              </div>
              {productos.length === 0 ? (
                <p className="px-5 py-8 text-center text-sm text-muted-foreground">
                  Todavía no hay productos. <Link href="/productos/nuevo" className="font-medium text-rojo-texto hover:underline">Añade uno</Link>.
                </p>
              ) : (
                <ul className="max-h-96 divide-y overflow-y-auto">
                  {filtrados.map((p) => (
                    <li key={p.id}>
                      <label className="flex cursor-pointer items-center gap-3 px-5 py-2 hover:bg-muted/40">
                        <Checkbox
                          checked={c.productos.includes(p.id)}
                          onCheckedChange={(v) => set("productos", v ? [...c.productos, p.id] : c.productos.filter((x) => x !== p.id))}
                        />
                        <span className="flex size-8 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted text-muted-foreground">
                          {p.imagen ? (
                            // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
                            <img src={p.imagen} alt="" className="size-full object-cover" />
                          ) : (
                            <ImageIcon className="size-4" aria-hidden />
                          )}
                        </span>
                        <span className="min-w-0 flex-1 truncate text-sm">{p.title}</span>
                      </label>
                    </li>
                  ))}
                </ul>
              )}
            </Tarjeta>
          )}

          <Tarjeta titulo="Vista previa en buscadores">
            <div className="rounded-lg bg-muted/60 p-3">
              <p className="truncate text-[15px] text-[#1a0dab]">{c.seoTitulo || c.titulo || "Título de la colección"}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">/colecciones/{c.handle || aHandle(c.titulo) || "…"}</p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="seo-titulo">Título de la página</Label>
              <Input id="seo-titulo" value={c.seoTitulo} maxLength={70} onChange={(e) => set("seoTitulo", e.target.value)} className="h-9 bg-white text-base md:text-sm" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="seo-desc">Metadescripción</Label>
              <Textarea id="seo-desc" value={c.seoDescripcion} maxLength={320} rows={3} onChange={(e) => set("seoDescripcion", e.target.value)} className="bg-white text-base md:text-sm" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="handle">Identificador en la URL</Label>
              <Input id="handle" value={c.handle} placeholder={aHandle(c.titulo)} onChange={(e) => set("handle", aHandle(e.target.value) || e.target.value.toLowerCase())} className="h-9 bg-white font-mono text-base md:text-sm" />
            </div>
          </Tarjeta>
        </div>

        <div className="grid gap-5">
          <Tarjeta titulo="Orden de los productos">
            <select aria-label="Orden de los productos" value={c.orden} onChange={(e) => set("orden", e.target.value as ColeccionEntrada["orden"])} className={claseSelect}>
              {ORDENES.map((o) => (
                <option key={o} value={o}>
                  {NOMBRE_ORDEN[o]}
                </option>
              ))}
            </select>
          </Tarjeta>
          <Tarjeta titulo="Imagen" descripcion="URL https de la imagen.">
            {c.imagen && (
              // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
              <img src={c.imagen} alt="" className="aspect-video w-full rounded-lg border object-cover" />
            )}
            <Input aria-label="URL de la imagen" value={c.imagen} placeholder="https://…/portada.jpg" onChange={(e) => set("imagen", e.target.value.trim())} className="h-9 bg-white text-base md:text-sm" />
          </Tarjeta>
        </div>
      </div>

      <AlertDialog open={confirmar} onOpenChange={setConfirmar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{base.titulo}»?</AlertDialogTitle>
            <AlertDialogDescription>Los productos no se borran; solo dejan de estar en esta colección. No se puede deshacer.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={borrando}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() =>
                empezarBorrado(async () => {
                  const r = await eliminarColeccion(inicial.id!);
                  if (r?.error) toast.error(r.error);
                })
              }
            >
              Eliminar colección
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

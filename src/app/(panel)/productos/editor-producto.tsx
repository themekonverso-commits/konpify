"use client";

import { ImageIcon, MoreHorizontalIcon, PlusIcon, Trash2Icon, XIcon } from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CampoMetacampo, type Referencias } from "@/components/panel/campo-metacampo";
import { BarraGuardado, Tarjeta } from "@/components/panel/tarjeta";
import { eliminarProducto, guardarProducto, type EstadoGuardado } from "@/lib/catalogo/acciones-productos";
import { ESTADOS_PRODUCTO, NOMBRE_ESTADO, type ProductoEntrada, type VarianteEntrada } from "@/lib/catalogo/esquemas";
import { aHandle, combinaciones } from "@/lib/catalogo/formato";
import { nombreTipo, type Validaciones } from "@/lib/metacampos/tipos";

type DefinicionCampo = { id: string; name: string; description: string; type: string; validations: Validaciones };

type Coleccion = { id: string; title: string; kind: "manual" | "smart" };

const VARIANTE_VACIA: VarianteEntrada = {
  valores: [],
  precio: "",
  comparacion: "",
  coste: "",
  sku: "",
  codigoBarras: "",
  cantidad: "",
  venderSinExistencias: false,
  requiereEnvio: true,
  pesoGramos: "",
  imagen: "",
  sujetoImpuestos: true,
};

export const PRODUCTO_VACIO: ProductoEntrada = {
  titulo: "",
  descripcion: "",
  estado: "draft",
  handle: "",
  proveedor: "",
  tipo: "",
  etiquetas: [],
  seoTitulo: "",
  seoDescripcion: "",
  seguirInventario: true,
  medios: [],
  opciones: [],
  variantes: [VARIANTE_VACIA],
  colecciones: [],
  metacampos: {},
};

const claveDe = (valores: string[]) => valores.join(" / ");
const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

function Campo({ id, etiqueta, ayuda, children }: { id: string; etiqueta: string; ayuda?: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
      {ayuda && <p className="text-[13px] text-muted-foreground">{ayuda}</p>}
    </div>
  );
}

export function EditorProducto({
  inicial,
  colecciones,
  coleccionesPorRegla = [],
  moneda,
  definiciones = [],
  referencias,
}: {
  inicial: ProductoEntrada;
  colecciones: Coleccion[];
  coleccionesPorRegla?: string[];
  moneda: string;
  definiciones?: DefinicionCampo[];
  referencias: Referencias;
}) {
  const [p, setP] = useState<ProductoEntrada>(inicial);
  const [base, setBase] = useState<ProductoEntrada>(inicial);
  const [nuevaImagen, setNuevaImagen] = useState("");
  // Se incrementa al descartar o quitar una opción: vuelve a montar los campos con texto propio.
  const [version, setVersion] = useState(0);
  const [confirmarBorrado, setConfirmarBorrado] = useState(false);
  const [borrando, empezarBorrado] = useTransition();
  const [estado, accion, guardando] = useActionState<EstadoGuardado, FormData>(async (anterior, form) => {
    const r = await guardarProducto(anterior, form);
    if (r.ok) {
      toast.success("Producto guardado");
      setBase(JSON.parse(String(form.get("datos"))));
    }
    return r;
  }, {});

  const sucio = useMemo(() => JSON.stringify(p) !== JSON.stringify(base), [p, base]);
  const conOpciones = p.opciones.length > 0;
  const unica = p.variantes[0] ?? VARIANTE_VACIA;
  const simbolo = moneda === "EUR" ? "€" : moneda;

  const set = <K extends keyof ProductoEntrada>(k: K, v: ProductoEntrada[K]) => setP((x) => ({ ...x, [k]: v }));
  const setUnica = (cambios: Partial<VarianteEntrada>) =>
    setP((x) => ({ ...x, variantes: x.variantes.map((v, i) => (i === 0 ? { ...v, ...cambios } : v)) }));
  const setGlobal = (cambios: Partial<VarianteEntrada>) =>
    setP((x) => ({ ...x, variantes: x.variantes.map((v) => ({ ...v, ...cambios })) }));

  /** Quita una imagen del producto; las variantes que la usaban se quedan sin imagen. */
  function quitarImagen(i: number) {
    setP((x) => {
      const url = x.medios[i]?.url;
      const medios = x.medios.filter((_, j) => j !== i);
      const sigue = medios.some((m) => m.url === url);
      return { ...x, medios, variantes: sigue ? x.variantes : x.variantes.map((v) => (v.imagen === url ? { ...v, imagen: "" } : v)) };
    });
  }

  /** Rehace las variantes a partir de las opciones, conservando lo ya escrito en cada combinación. */
  function conOpcionesNuevas(opciones: ProductoEntrada["opciones"]) {
    setP((x) => {
      const previas = new Map(x.variantes.map((v) => [claveDe(v.valores), v]));
      const plantilla = { ...(x.variantes[0] ?? VARIANTE_VACIA) };
      const validas = opciones.filter((o) => o.nombre.trim() && o.valores.length);
      const combos = validas.length ? combinaciones(validas.map((o) => o.valores)) : [[]];
      const variantes = combos.map((c) => previas.get(claveDe(c)) ?? { ...plantilla, valores: c, sku: "", cantidad: "", imagen: "" });
      return { ...x, opciones, variantes };
    });
  }

  const datos = useMemo(() => {
    const validas = p.opciones.filter((o) => o.nombre.trim() && o.valores.length);
    return JSON.stringify({ ...p, opciones: validas });
  }, [p]);

  return (
    <form action={accion}>
      <input type="hidden" name="datos" value={datos} />
      <BarraGuardado
        visible={sucio}
        guardando={guardando}
        alDescartar={() => {
          setP(base);
          setVersion((v) => v + 1);
        }}
      />

      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/productos" className="text-sm text-muted-foreground hover:text-foreground">
            Productos
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{base.titulo || "Agregar producto"}</h1>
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
                <DropdownMenuItem variant="destructive" onSelect={() => setConfirmarBorrado(true)}>
                  <Trash2Icon aria-hidden /> Eliminar producto
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          {!sucio && !inicial.id && (
            <Button type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : "Guardar"}
            </Button>
          )}
        </div>
      </div>

      {estado.error && (
        <p role="alert" className="mb-5 rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <div key={version} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-5">
          <Tarjeta>
            <Campo id="titulo" etiqueta="Título">
              <Input
                id="titulo"
                value={p.titulo}
                maxLength={255}
                placeholder="Camiseta de manga corta"
                onChange={(e) => set("titulo", e.target.value)}
                className="h-9 bg-white text-base md:text-sm"
              />
            </Campo>
            <Campo id="descripcion" etiqueta="Descripción" ayuda="Separa los párrafos con una línea en blanco.">
              <Textarea
                id="descripcion"
                value={p.descripcion}
                rows={6}
                onChange={(e) => set("descripcion", e.target.value)}
                className="bg-white text-base md:text-sm"
              />
            </Campo>
          </Tarjeta>

          <Tarjeta titulo="Multimedia" descripcion="Imágenes por URL (https). La subida de archivos llega con el almacenamiento de Supabase.">
            {p.medios.length > 0 && (
              <ul className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {p.medios.map((m, i) => (
                  <li key={`${m.url}-${i}`} className="group relative overflow-hidden rounded-lg border bg-muted">
                    {/* eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario */}
                    <img src={m.url} alt={m.alt} className="aspect-square w-full object-cover" />
                    {i === 0 && (
                      <span className="absolute left-1.5 top-1.5 rounded-md bg-tinta px-1.5 py-0.5 text-[10px] font-medium text-white">
                        Principal
                      </span>
                    )}
                    <button
                      type="button"
                      aria-label="Quitar imagen"
                      onClick={() => quitarImagen(i)}
                      className="absolute right-1.5 top-1.5 flex size-6 items-center justify-center rounded-md bg-white/90 text-foreground shadow-xs outline-none hover:bg-white focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <XIcon className="size-3.5" />
                    </button>
                    <input
                      aria-label="Texto alternativo"
                      value={m.alt}
                      placeholder="Texto alternativo"
                      onChange={(e) =>
                        set(
                          "medios",
                          p.medios.map((x, j) => (j === i ? { ...x, alt: e.target.value } : x)),
                        )
                      }
                      className="w-full border-t bg-white px-2 py-1 text-xs outline-none focus-visible:bg-rojo-suave/40"
                    />
                  </li>
                ))}
              </ul>
            )}
            <div className="flex gap-2">
              <Input
                aria-label="URL de la imagen"
                value={nuevaImagen}
                placeholder="https://…/imagen.jpg"
                onChange={(e) => setNuevaImagen(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.preventDefault();
                }}
                className="h-9 bg-white text-base md:text-sm"
              />
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  const url = nuevaImagen.trim();
                  if (!/^https?:\/\/\S+$/.test(url)) {
                    toast.error("Escribe una URL que empiece por https://");
                    return;
                  }
                  set("medios", [...p.medios, { url, alt: "" }]);
                  setNuevaImagen("");
                }}
              >
                <ImageIcon aria-hidden /> Añadir
              </Button>
            </div>
          </Tarjeta>

          {!conOpciones && (
            <Tarjeta titulo="Precio">
              <div className="grid gap-4 sm:grid-cols-3">
                <Campo id="precio" etiqueta={`Precio (${simbolo})`}>
                  <Input id="precio" inputMode="decimal" value={unica.precio} placeholder="0,00" onChange={(e) => setUnica({ precio: e.target.value })} className="cifras h-9 bg-white text-base md:text-sm" />
                </Campo>
                <Campo id="comparacion" etiqueta="Precio de comparación">
                  <Input id="comparacion" inputMode="decimal" value={unica.comparacion} placeholder="0,00" onChange={(e) => setUnica({ comparacion: e.target.value })} className="cifras h-9 bg-white text-base md:text-sm" />
                </Campo>
                <Campo id="coste" etiqueta="Coste por artículo">
                  <Input id="coste" inputMode="decimal" value={unica.coste} placeholder="0,00" onChange={(e) => setUnica({ coste: e.target.value })} className="cifras h-9 bg-white text-base md:text-sm" />
                </Campo>
              </div>
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={unica.sujetoImpuestos} onCheckedChange={(v) => setGlobal({ sujetoImpuestos: v === true })} />
                Cobrar impuestos en este producto
              </label>
            </Tarjeta>
          )}

          <Tarjeta titulo="Inventario">
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={p.seguirInventario} onCheckedChange={(v) => set("seguirInventario", v)} />
              Hacer seguimiento de la cantidad
            </label>
            {p.seguirInventario && (
              <label className="flex items-center gap-2 text-sm">
                <Checkbox checked={unica.venderSinExistencias} onCheckedChange={(v) => setGlobal({ venderSinExistencias: v === true })} />
                Seguir vendiendo cuando no haya existencias
              </label>
            )}
            {!conOpciones && (
              <div className="grid gap-4 sm:grid-cols-3">
                {p.seguirInventario && (
                  <Campo id="cantidad" etiqueta="Cantidad (Principal)">
                    <Input id="cantidad" inputMode="numeric" value={unica.cantidad} placeholder="0" onChange={(e) => setUnica({ cantidad: e.target.value })} className="cifras h-9 bg-white text-base md:text-sm" />
                  </Campo>
                )}
                <Campo id="sku" etiqueta="SKU">
                  <Input id="sku" value={unica.sku} onChange={(e) => setUnica({ sku: e.target.value })} className="h-9 bg-white font-mono text-base md:text-sm" />
                </Campo>
                <Campo id="codigo" etiqueta="Código de barras">
                  <Input id="codigo" value={unica.codigoBarras} onChange={(e) => setUnica({ codigoBarras: e.target.value })} className="h-9 bg-white font-mono text-base md:text-sm" />
                </Campo>
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo="Envío">
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={unica.requiereEnvio} onCheckedChange={(v) => setGlobal({ requiereEnvio: v })} />
              Es un producto físico
            </label>
            {unica.requiereEnvio && (
              <div className="sm:max-w-48">
                <Campo id="peso" etiqueta="Peso (g)">
                  <Input id="peso" inputMode="numeric" value={unica.pesoGramos} placeholder="0" onChange={(e) => setGlobal({ pesoGramos: e.target.value })} className="cifras h-9 bg-white text-base md:text-sm" />
                </Campo>
              </div>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Variantes"
            descripcion={conOpciones ? `${p.variantes.length} variantes` : "Añade opciones como talla o color."}
            accion={
              p.opciones.length < 3 ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => conOpcionesNuevas([...p.opciones, { nombre: "", valores: [] }])}
                >
                  <PlusIcon aria-hidden /> Opción
                </Button>
              ) : undefined
            }
          >
            {p.opciones.map((o, i) => (
              <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[180px_minmax(0,1fr)_auto] sm:items-end">
                <Campo id={`opcion-${i}`} etiqueta="Nombre de la opción">
                  <Input
                    id={`opcion-${i}`}
                    value={o.nombre}
                    placeholder="Talla"
                    onChange={(e) =>
                      conOpcionesNuevas(p.opciones.map((x, j) => (j === i ? { ...x, nombre: e.target.value } : x)))
                    }
                    className="h-9 bg-white text-base md:text-sm"
                  />
                </Campo>
                <Campo id={`valores-${i}`} etiqueta="Valores (separados por comas)">
                  <ValoresOpcion
                    id={`valores-${i}`}
                    valores={o.valores}
                    alCambiar={(valores) => conOpcionesNuevas(p.opciones.map((x, j) => (j === i ? { ...x, valores } : x)))}
                  />
                </Campo>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={`Quitar la opción ${o.nombre || i + 1}`}
                  onClick={() => {
                    conOpcionesNuevas(p.opciones.filter((_, j) => j !== i));
                    setVersion((v) => v + 1);
                  }}
                >
                  <Trash2Icon aria-hidden />
                </Button>
              </div>
            ))}

            {conOpciones && p.variantes.length > 0 && p.variantes[0].valores.length > 0 && (
              <div className="-mx-5 overflow-x-auto border-t">
                <table className="w-full min-w-[720px] text-sm">
                  <thead className="text-left text-[13px] text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-5 py-2 font-medium">Variante</th>
                      <th className="px-2 py-2 font-medium">Precio ({simbolo})</th>
                      <th className="px-2 py-2 font-medium">Comparación</th>
                      {p.medios.length > 0 && <th className="px-2 py-2 font-medium">Imagen</th>}
                      {p.seguirInventario && <th className="px-2 py-2 font-medium">Cantidad</th>}
                      <th className="px-2 py-2 pr-5 font-medium">SKU</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {p.variantes.map((v, i) => {
                      const setV = (c: Partial<VarianteEntrada>) =>
                        setP((x) => ({ ...x, variantes: x.variantes.map((y, j) => (j === i ? { ...y, ...c } : y)) }));
                      const nombre = claveDe(v.valores);
                      return (
                        <tr key={nombre}>
                          <td className="px-5 py-2 font-medium">{nombre}</td>
                          <td className="px-2 py-2">
                            <Input aria-label={`Precio de ${nombre}`} inputMode="decimal" value={v.precio} placeholder="0,00" onChange={(e) => setV({ precio: e.target.value })} className="cifras h-8 w-24 bg-white text-base md:text-sm" />
                          </td>
                          <td className="px-2 py-2">
                            <Input aria-label={`Precio de comparación de ${nombre}`} inputMode="decimal" value={v.comparacion} placeholder="—" onChange={(e) => setV({ comparacion: e.target.value })} className="cifras h-8 w-24 bg-white text-base md:text-sm" />
                          </td>
                          {p.medios.length > 0 && (
                            <td className="px-2 py-2">
                              <div className="flex items-center gap-2">
                                {v.imagen ? (
                                  // eslint-disable-next-line @next/next/no-img-element -- URL externa elegida por el usuario
                                  <img src={v.imagen} alt="" className="size-8 shrink-0 rounded-md border object-cover" />
                                ) : (
                                  <span aria-hidden className="size-8 shrink-0 rounded-md border border-dashed" />
                                )}
                                <select
                                  aria-label={`Imagen de ${nombre}`}
                                  value={v.imagen ?? ""}
                                  onChange={(e) => setV({ imagen: e.target.value })}
                                  className="h-8 w-36 rounded-md border bg-white px-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring md:text-sm"
                                >
                                  <option value="">Sin imagen</option>
                                  {p.medios.map((m, k) => (
                                    <option key={`${m.url}-${k}`} value={m.url}>
                                      {`Imagen ${k + 1}${k === 0 ? " (principal)" : ""}${m.alt ? ` · ${m.alt.slice(0, 24)}` : ""}`}
                                    </option>
                                  ))}
                                </select>
                              </div>
                            </td>
                          )}
                          {p.seguirInventario && (
                            <td className="px-2 py-2">
                              <Input aria-label={`Cantidad de ${nombre}`} inputMode="numeric" value={v.cantidad} placeholder="0" onChange={(e) => setV({ cantidad: e.target.value })} className="cifras h-8 w-20 bg-white text-base md:text-sm" />
                            </td>
                          )}
                          <td className="px-2 py-2 pr-5">
                            <Input aria-label={`SKU de ${nombre}`} value={v.sku} onChange={(e) => setV({ sku: e.target.value })} className="h-8 w-32 bg-white font-mono text-base md:text-sm" />
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          <Tarjeta
            titulo="Metacampos"
            descripcion={definiciones.length ? "Campos propios de tus productos. Llegan a tu tienda por la API." : undefined}
          >
            {definiciones.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                Aún no hay metacampos de producto.{" "}
                <Link href="/configuracion/datos-personalizados/productos/nueva" className="font-medium text-rojo-texto hover:underline">
                  Añade uno
                </Link>
                .
              </p>
            ) : (
              definiciones.map((d) => (
                <div key={d.id} className="grid gap-1.5">
                  <Label htmlFor={`mf-${d.id}`}>
                    {d.name}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">{nombreTipo(d.type)}</span>
                  </Label>
                  <CampoMetacampo
                    id={`mf-${d.id}`}
                    tipo={d.type}
                    valor={p.metacampos[d.id] ?? ""}
                    validaciones={d.validations}
                    referencias={referencias}
                    alCambiar={(v) => set("metacampos", { ...p.metacampos, [d.id]: v })}
                  />
                  {d.description && <p className="text-[13px] text-muted-foreground">{d.description}</p>}
                </div>
              ))
            )}
          </Tarjeta>

          <Tarjeta titulo="Vista previa en buscadores" descripcion="Si lo dejas vacío, se usan el título y la descripción.">
            <div className="rounded-lg bg-muted/60 p-3">
              <p className="truncate text-[15px] text-[#1a0dab]">{p.seoTitulo || p.titulo || "Título del producto"}</p>
              <p className="truncate font-mono text-xs text-muted-foreground">/productos/{p.handle || aHandle(p.titulo) || "…"}</p>
              <p className="line-clamp-2 text-[13px] text-muted-foreground">{p.seoDescripcion || p.descripcion || "Descripción del producto."}</p>
            </div>
            <Campo id="seo-titulo" etiqueta="Título de la página" ayuda={`${p.seoTitulo.length} de 70 caracteres`}>
              <Input id="seo-titulo" value={p.seoTitulo} maxLength={70} onChange={(e) => set("seoTitulo", e.target.value)} className="h-9 bg-white text-base md:text-sm" />
            </Campo>
            <Campo id="seo-desc" etiqueta="Metadescripción" ayuda={`${p.seoDescripcion.length} de 320 caracteres`}>
              <Textarea id="seo-desc" value={p.seoDescripcion} maxLength={320} rows={3} onChange={(e) => set("seoDescripcion", e.target.value)} className="bg-white text-base md:text-sm" />
            </Campo>
            <Campo id="handle" etiqueta="Identificador en la URL" ayuda="Si ya existe, se añade un número al final.">
              <Input id="handle" value={p.handle} placeholder={aHandle(p.titulo)} onChange={(e) => set("handle", aHandle(e.target.value) || e.target.value.toLowerCase())} className="h-9 bg-white font-mono text-base md:text-sm" />
            </Campo>
          </Tarjeta>
        </div>

        <div className="grid gap-5">
          <Tarjeta titulo="Estado">
            <select aria-label="Estado del producto" value={p.estado} onChange={(e) => set("estado", e.target.value as ProductoEntrada["estado"])} className={claseSelect}>
              {ESTADOS_PRODUCTO.map((e) => (
                <option key={e} value={e}>
                  {NOMBRE_ESTADO[e]}
                </option>
              ))}
            </select>
            <p className="text-[13px] text-muted-foreground">
              {p.estado === "active" && "Visible en tu tienda por la API."}
              {p.estado === "draft" && "No se publica todavía."}
              {p.estado === "archived" && "Retirado. No se publica."}
              {p.estado === "unlisted" && "Accesible por su URL, pero fuera de listados y búsquedas."}
            </p>
          </Tarjeta>

          <Tarjeta titulo="Organización">
            <Campo id="tipo" etiqueta="Tipo de producto">
              <Input id="tipo" value={p.tipo} onChange={(e) => set("tipo", e.target.value)} className="h-9 bg-white text-base md:text-sm" />
            </Campo>
            <Campo id="proveedor" etiqueta="Proveedor">
              <Input id="proveedor" value={p.proveedor} onChange={(e) => set("proveedor", e.target.value)} className="h-9 bg-white text-base md:text-sm" />
            </Campo>
            <Campo id="etiquetas" etiqueta="Etiquetas" ayuda="Separadas por comas.">
              <ValoresOpcion id="etiquetas" valores={p.etiquetas} alCambiar={(v) => set("etiquetas", v)} />
            </Campo>
          </Tarjeta>

          <Tarjeta titulo="Colecciones">
            {colecciones.length === 0 ? (
              <p className="text-[13px] text-muted-foreground">
                No hay colecciones. <Link href="/productos/colecciones/nueva" className="font-medium text-rojo-texto hover:underline">Crea una</Link>.
              </p>
            ) : (
              <ul className="grid gap-2">
                {colecciones.map((c) => {
                  const porRegla = coleccionesPorRegla.includes(c.id);
                  return (
                    <li key={c.id}>
                      <label className="flex items-center gap-2 text-sm">
                        <Checkbox
                          disabled={c.kind === "smart"}
                          checked={c.kind === "smart" ? porRegla : p.colecciones.includes(c.id)}
                          onCheckedChange={(v) =>
                            set("colecciones", v ? [...p.colecciones, c.id] : p.colecciones.filter((x) => x !== c.id))
                          }
                        />
                        <span className="min-w-0 flex-1 truncate">{c.title}</span>
                        {c.kind === "smart" && <span className="text-[11px] text-muted-foreground">Automática</span>}
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </Tarjeta>
        </div>
      </div>

      <AlertDialog open={confirmarBorrado} onOpenChange={setConfirmarBorrado}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{base.titulo}»?</AlertDialogTitle>
            <AlertDialogDescription>
              Se borran el producto, sus variantes y sus existencias. Los pedidos ya hechos conservan su copia. No se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              disabled={borrando}
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() =>
                empezarBorrado(async () => {
                  const r = await eliminarProducto(inicial.id!);
                  if (r?.error) toast.error(r.error);
                })
              }
            >
              Eliminar producto
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </form>
  );
}

/** Campo de texto separado por comas que se guarda como lista. */
function ValoresOpcion({ id, valores, alCambiar }: { id: string; valores: string[]; alCambiar: (v: string[]) => void }) {
  const [texto, setTexto] = useState(valores.join(", "));
  return (
    <Input
      id={id}
      value={texto}
      placeholder="S, M, L"
      onChange={(e) => {
        setTexto(e.target.value);
        alCambiar([...new Set(e.target.value.split(",").map((v) => v.trim()).filter(Boolean))]);
      }}
      className="h-9 bg-white text-base md:text-sm"
    />
  );
}

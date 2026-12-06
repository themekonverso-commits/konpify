"use client";

import { ImageIcon, SearchIcon, Trash2Icon } from "lucide-react";
import Link from "next/link";
import { useActionState, useEffect, useMemo, useState, useTransition, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Tarjeta } from "@/components/panel/tarjeta";
import { formatoDinero } from "@/lib/catalogo/formato";
import { PAISES, type DireccionEntrada } from "@/lib/clientes/esquemas";
import { crearPedido, presupuestar, type Estado, type PedidoEntrada, type Presupuesto } from "@/lib/pedidos/acciones";

export type VarianteOpcion = {
  id: string;
  producto: string;
  variante: string | null;
  sku: string | null;
  precio: number;
  status: string;
  controla: boolean;
  politica: string;
  disponible: number;
  imagen: string | null;
};
export type ClienteOpcion = { id: string; nombre: string | null; email: string | null; direccion: DireccionEntrada | null };
export type TarifaOpcion = { id: string; nombre: string; precio: number; paises: string[] };
export type BorradorInicial = {
  id: string;
  name: string;
  lineas: { variant_id: string; quantity: number }[];
  cliente: string | null;
  email: string | null;
  direccion: Partial<DireccionEntrada> | null;
  tarifa: string | null;
  nota: string;
  etiquetas: string[];
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";
const claseInput = "h-9 bg-white text-base md:text-sm";
const DIRECCION_VACIA: DireccionEntrada = { nombre: "", apellido: "", empresa: "", direccion1: "", direccion2: "", ciudad: "", provincia: "", codigoPostal: "", pais: "ES" };

function Campo({ id, etiqueta, children, className }: { id: string; etiqueta: string; children: ReactNode; className?: string }) {
  return (
    <div className={`grid gap-1.5 ${className ?? ""}`}>
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
    </div>
  );
}

export function FormPedido({
  variantes,
  clientes,
  tarifas,
  moneda,
  idioma,
  borrador,
  acciones,
}: {
  variantes: VarianteOpcion[];
  clientes: ClienteOpcion[];
  tarifas: TarifaOpcion[];
  moneda: string;
  idioma: string;
  borrador?: BorradorInicial;
  acciones?: ReactNode;
}) {
  const dinero = (c: number) => formatoDinero(c, moneda, idioma);
  const [lineas, setLineas] = useState<{ variant_id: string; quantity: number }[]>(borrador?.lineas ?? []);
  const [busqueda, setBusqueda] = useState("");
  const [cliente, setCliente] = useState<string>(borrador?.cliente ?? "");
  const [email, setEmail] = useState(borrador?.email ?? "");
  const [direccion, setDireccion] = useState<DireccionEntrada>({ ...DIRECCION_VACIA, ...borrador?.direccion });
  const [tarifa, setTarifa] = useState<string>(borrador?.tarifa ?? "");
  const [pagado, setPagado] = useState(false);
  const [nota, setNota] = useState(borrador?.nota ?? "");
  const [etiquetas, setEtiquetas] = useState(borrador?.etiquetas.join(", ") ?? "");
  const [presupuesto, setPresupuesto] = useState<Presupuesto | null>(null);
  const [codigos, setCodigos] = useState<string[]>([]);
  const [codigoTexto, setCodigoTexto] = useState("");
  const [errorCalculo, setErrorCalculo] = useState<string | null>(null);
  const [calculando, empezarCalculo] = useTransition();
  const [estado, accion, creando] = useActionState<Estado, FormData>(crearPedido, {});

  const porId = useMemo(() => new Map(variantes.map((v) => [v.id, v])), [variantes]);
  const requiereEnvio = presupuesto?.requires_shipping ?? lineas.length > 0;
  const tarifasPais = tarifas.filter((t) => t.paises.includes(direccion.pais));

  // Totales calculados por Postgres (misma función que al crear), con una pausa corta al teclear.
  useEffect(() => {
    if (lineas.length === 0) return;
    const t = setTimeout(() => {
      empezarCalculo(async () => {
        const r = await presupuestar({ lineas, tarifa: tarifa || null, pais: direccion.pais, cliente: cliente || null, codigos, email: cliente ? "" : email });
        setPresupuesto(r.presupuesto ?? null);
        setErrorCalculo(r.error ?? null);
      });
    }, 250);
    return () => clearTimeout(t);
  }, [lineas, tarifa, direccion.pais, cliente, codigos, email]);

  const resultados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    if (!q) return [];
    return variantes
      .filter((v) => `${v.producto} ${v.variante ?? ""} ${v.sku ?? ""}`.toLowerCase().includes(q))
      .slice(0, 8);
  }, [busqueda, variantes]);

  const anadir = (id: string) => {
    setLineas((ls) => (ls.some((l) => l.variant_id === id) ? ls.map((l) => (l.variant_id === id ? { ...l, quantity: l.quantity + 1 } : l)) : [...ls, { variant_id: id, quantity: 1 }]));
    setBusqueda("");
  };

  const elegirCliente = (id: string) => {
    setCliente(id);
    const c = clientes.find((x) => x.id === id);
    if (c?.direccion) setDireccion({ ...DIRECCION_VACIA, ...c.direccion });
  };

  const datos: PedidoEntrada = {
    lineas,
    cliente: cliente || null,
    email: cliente ? "" : email.trim(),
    tarifa: tarifa || null,
    conEnvio: requiereEnvio,
    direccion: requiereEnvio ? direccion : undefined,
    pagado,
    nota,
    etiquetas: etiquetas.split(",").map((t) => t.trim()).filter(Boolean),
    borrador: borrador?.id ?? null,
    codigos: borrador ? [] : codigos,
  };
  const anadirCodigo = () => {
    const c = codigoTexto.trim().toUpperCase();
    if (!c) return;
    if (!/^[A-Z0-9_-]{3,64}$/.test(c)) return void setErrorCalculo("El código solo admite letras sin tilde, números, guion y guion bajo (de 3 a 64).");
    setCodigos((x) => (x.includes(c) || x.length >= 10 ? x : [...x, c]));
    setCodigoTexto("");
  };
  const rechazados = presupuesto?.discount_codes_rejected ?? [];
  const setDir = (k: keyof DireccionEntrada, v: string) => setDireccion((d) => ({ ...d, [k]: v }));
  const totalVisible = lineas.length > 0 && presupuesto;

  return (
    <form action={accion}>
      <input type="hidden" name="datos" value={JSON.stringify(datos)} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href={borrador ? "/pedidos/borradores" : "/pedidos"} className="text-sm text-muted-foreground hover:text-foreground">
            {borrador ? "Borradores" : "Pedidos"}
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="text-xl font-semibold tracking-tight">{borrador ? `Borrador ${borrador.name}` : "Crear pedido"}</h1>
        </div>
        <div className="flex flex-wrap gap-2">
          {acciones}
          <Button type="submit" name="intencion" value="borrador" variant="outline" disabled={creando || lineas.length === 0}>
            {borrador ? "Guardar borrador" : "Guardar como borrador"}
          </Button>
          <Button type="submit" name="intencion" value="crear" disabled={creando || lineas.length === 0 || calculando}>
            {creando ? "Guardando…" : "Crear pedido"}
          </Button>
        </div>
      </div>

      {estado.error && (
        <p role="alert" className="mb-5 rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="grid gap-5">
          <Tarjeta titulo="Productos" descripcion="El precio se copia en el pedido: si luego cambia en el catálogo, el pedido no cambia.">
            <div className="relative">
              <SearchIcon className="pointer-events-none absolute top-2.5 left-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input
                type="search"
                value={busqueda}
                onChange={(e) => setBusqueda(e.target.value)}
                placeholder={variantes.length ? "Buscar productos por nombre o SKU" : "No hay productos en el catálogo"}
                aria-label="Buscar productos"
                disabled={variantes.length === 0}
                className={`${claseInput} pl-8`}
              />
              {resultados.length > 0 && (
                <ul className="absolute inset-x-0 top-10 z-10 max-h-80 overflow-auto rounded-lg border bg-popover py-1 shadow-lg">
                  {resultados.map((v) => (
                    <li key={v.id}>
                      <button
                        type="button"
                        onClick={() => anadir(v.id)}
                        className="flex w-full items-center gap-3 px-3 py-2 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted"
                      >
                        <Miniatura url={v.imagen} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{v.producto}</span>
                          <span className="block text-[13px] text-muted-foreground">
                            {[v.variante, v.sku, v.controla ? `${v.disponible} disponibles` : "Sin control de existencias"].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="cifras">{dinero(v.precio)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            {lineas.length > 0 && (
              <ul className="divide-y rounded-lg border">
                {lineas.map((l) => {
                  const v = porId.get(l.variant_id);
                  if (!v) return null;
                  const sinStock = v.controla && v.politica === "deny" && l.quantity > v.disponible;
                  return (
                    <li key={l.variant_id} className="flex flex-wrap items-center gap-3 px-3 py-2.5 text-sm">
                      <Miniatura url={v.imagen} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-medium">{v.producto}</span>
                        <span className="block text-[13px] text-muted-foreground">
                          {[v.variante, v.sku].filter(Boolean).join(" · ") || dinero(v.precio)}
                          {v.status === "draft" && " · Borrador"}
                        </span>
                        {sinStock && <span className="block text-[13px] font-medium text-rojo-texto">Solo hay {v.disponible} disponibles.</span>}
                      </span>
                      <Input
                        type="number"
                        min={1}
                        max={10000}
                        value={l.quantity}
                        aria-label={`Cantidad de ${v.producto}`}
                        onChange={(e) => {
                          const n = Math.max(1, Math.min(10000, Number(e.target.value) || 1));
                          setLineas((ls) => ls.map((x) => (x.variant_id === l.variant_id ? { ...x, quantity: n } : x)));
                        }}
                        className={`${claseInput} cifras w-20`}
                      />
                      <span className="cifras w-24 text-right">{dinero(v.precio * l.quantity)}</span>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`Quitar ${v.producto}`}
                        onClick={() => setLineas((ls) => ls.filter((x) => x.variant_id !== l.variant_id))}
                      >
                        <Trash2Icon aria-hidden />
                      </Button>
                    </li>
                  );
                })}
              </ul>
            )}
          </Tarjeta>

          {requiereEnvio && (
            <Tarjeta titulo="Envío">
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo id="d-nombre" etiqueta="Nombre">
                  <Input id="d-nombre" value={direccion.nombre} onChange={(e) => setDir("nombre", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-apellido" etiqueta="Apellido">
                  <Input id="d-apellido" value={direccion.apellido} onChange={(e) => setDir("apellido", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-dir1" etiqueta="Dirección" className="sm:col-span-2">
                  <Input id="d-dir1" value={direccion.direccion1} onChange={(e) => setDir("direccion1", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-dir2" etiqueta="Piso, puerta… (opcional)" className="sm:col-span-2">
                  <Input id="d-dir2" value={direccion.direccion2} onChange={(e) => setDir("direccion2", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-cp" etiqueta="Código postal">
                  <Input id="d-cp" value={direccion.codigoPostal} onChange={(e) => setDir("codigoPostal", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-ciudad" etiqueta="Ciudad">
                  <Input id="d-ciudad" value={direccion.ciudad} onChange={(e) => setDir("ciudad", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-provincia" etiqueta="Provincia">
                  <Input id="d-provincia" value={direccion.provincia} onChange={(e) => setDir("provincia", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-pais" etiqueta="País">
                  <select
                    id="d-pais"
                    value={direccion.pais}
                    onChange={(e) => {
                      setDir("pais", e.target.value);
                      setTarifa("");
                    }}
                    className={claseSelect}
                  >
                    {Object.entries(PAISES).map(([codigo, nombre]) => (
                      <option key={codigo} value={codigo}>
                        {nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
              </div>
              <Campo id="tarifa" etiqueta="Tarifa de envío">
                {tarifasPais.length === 0 ? (
                  <p className="text-sm text-muted-foreground">
                    No hay tarifas para {PAISES[direccion.pais] ?? direccion.pais}.{" "}
                    <Link href="/configuracion/envio" className="font-medium text-rojo-texto hover:underline">
                      Añadir una
                    </Link>
                  </p>
                ) : (
                  <select id="tarifa" value={tarifa} onChange={(e) => setTarifa(e.target.value)} className={claseSelect}>
                    <option value="">Elige una tarifa</option>
                    {tarifasPais.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.nombre} · {t.precio === 0 ? "Gratis" : dinero(t.precio)}
                      </option>
                    ))}
                  </select>
                )}
              </Campo>
            </Tarjeta>
          )}

          <Tarjeta titulo="Pago" descripcion="Sin pasarela: el pedido queda pendiente hasta que marques el cobro (transferencia, efectivo…).">
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={pagado} onCheckedChange={(v) => setPagado(v === true)} />
              Marcar como pagado al crear
            </label>
          </Tarjeta>
        </div>

        <div className="grid gap-5">
          <Tarjeta titulo="Cliente">
            <Campo id="cliente" etiqueta="Cliente existente">
              <select id="cliente" value={cliente} onChange={(e) => elegirCliente(e.target.value)} className={claseSelect}>
                <option value="">Sin cliente guardado</option>
                {clientes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre ?? c.email ?? "Sin nombre"}
                    {c.nombre && c.email ? ` · ${c.email}` : ""}
                  </option>
                ))}
              </select>
            </Campo>
            {!cliente && (
              <Campo id="email" etiqueta="Email del pedido">
                <Input id="email" type="email" inputMode="email" value={email} onChange={(e) => setEmail(e.target.value)} className={claseInput} />
              </Campo>
            )}
          </Tarjeta>

          <Tarjeta titulo="Resumen">
            {!borrador && (
              <div className="grid gap-2">
                <Label htmlFor="codigo-descuento">Código de descuento</Label>
                <div className="flex gap-2">
                  <Input
                    id="codigo-descuento"
                    value={codigoTexto}
                    maxLength={64}
                    onChange={(e) => setCodigoTexto(e.target.value.replace(/\s/g, ""))}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        anadirCodigo();
                      }
                    }}
                    className={`${claseInput} font-mono uppercase`}
                  />
                  <Button type="button" variant="outline" onClick={anadirCodigo} disabled={!codigoTexto.trim()}>
                    Aplicar
                  </Button>
                </div>
                {codigos.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5">
                    {codigos.map((c) => {
                      const rechazo = rechazados.find((r) => r.code.toUpperCase() === c);
                      return (
                        <li key={c} className={`flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[12px] ${rechazo ? "border-rojo-texto/40 text-rojo-texto line-through" : ""}`}>
                          {c}
                          <button type="button" aria-label={`Quitar el código ${c}`} onClick={() => setCodigos((x) => x.filter((y) => y !== c))} className="rounded px-0.5 text-muted-foreground hover:text-foreground">
                            ×
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                )}
                {rechazados.map((r) => (
                  <p key={r.code} className="text-[12px] text-rojo-texto" role="status">
                    «{r.code}»: {r.reason}
                  </p>
                ))}
              </div>
            )}
            {lineas.length === 0 ? (
              <p className="text-sm text-muted-foreground">Añade productos para ver el total.</p>
            ) : (
              <dl className={`grid gap-1.5 text-sm ${calculando ? "opacity-60" : ""}`} aria-busy={calculando}>
                <Fila etiqueta="Subtotal" valor={totalVisible ? dinero(presupuesto.subtotal_cents) : "—"} />
                <Fila
                  etiqueta={presupuesto?.shipping_title ? `Envío · ${presupuesto.shipping_title}` : "Envío"}
                  valor={!requiereEnvio ? "No necesita" : totalVisible && presupuesto.shipping_title ? dinero(presupuesto.shipping_cents) : "—"}
                />
                {totalVisible &&
                  presupuesto.discount_applications.map((a) => (
                    <Fila
                      key={a.discount_id}
                      etiqueta={`${a.class === "shipping" ? "Descuento de envío" : "Descuento"} · ${a.code ?? (a.title || "Automático")}`}
                      valor={`−${dinero(a.amount_cents)}`}
                    />
                  ))}
                {totalVisible &&
                  presupuesto.tax_lines.map((t) => (
                    <Fila
                      key={t.title}
                      etiqueta={`${t.title} ${(t.rate * 100).toLocaleString("es-ES")} %${presupuesto.taxes_included ? " (incluido)" : ""}`}
                      valor={dinero(t.amount_cents)}
                    />
                  ))}
                <div className="mt-1 flex justify-between border-t pt-2 font-semibold">
                  <dt>Total</dt>
                  <dd className="cifras">{totalVisible ? dinero(presupuesto.total_cents) : "—"}</dd>
                </div>
                {(presupuesto?.warning || errorCalculo) && (
                  <p className="mt-1 text-[13px] font-medium text-rojo-texto" role="status">
                    {errorCalculo ?? presupuesto?.warning}
                  </p>
                )}
              </dl>
            )}
          </Tarjeta>

          <Tarjeta titulo="Notas">
            <Textarea value={nota} onChange={(e) => setNota(e.target.value)} aria-label="Nota del pedido" maxLength={5000} className="bg-white text-base md:text-sm" />
            <Campo id="etiquetas" etiqueta="Etiquetas (separadas por comas)">
              <Input id="etiquetas" value={etiquetas} onChange={(e) => setEtiquetas(e.target.value)} className={claseInput} />
            </Campo>
          </Tarjeta>
        </div>
      </div>
    </form>
  );
}

function Fila({ etiqueta, valor }: { etiqueta: string; valor: string }) {
  return (
    <div className="flex justify-between gap-3">
      <dt className="text-muted-foreground">{etiqueta}</dt>
      <dd className="cifras">{valor}</dd>
    </div>
  );
}

function Miniatura({ url }: { url: string | null }) {
  return (
    <span className="flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-md border bg-muted">
      {/* eslint-disable-next-line @next/next/no-img-element -- imágenes por URL de terceros */}
      {url ? <img src={url} alt="" className="size-full object-cover" /> : <ImageIcon className="size-4 text-muted-foreground" aria-hidden />}
    </span>
  );
}

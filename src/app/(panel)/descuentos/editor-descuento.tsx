"use client";

import { XIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { Pastilla } from "@/components/panel/pastilla";
import { BarraGuardado, Tarjeta } from "@/components/panel/tarjeta";
import { aCentimos, formatoDinero } from "@/lib/catalogo/formato";
import { PAISES } from "@/lib/clientes/esquemas";
import { cambiarDescuentos, guardarDescuento } from "@/lib/descuentos/acciones";
import { codigoAleatorio, ESTADOS, resumenDescuento, TIPOS, type DescuentoEntrada, type EstadoDescuento, type Tipo } from "@/lib/descuentos/esquemas";
import { cn } from "@/lib/utils";

export type Opcion = { id: string; nombre: string; detalle: string | null };
export type Opciones = { productos: Opcion[]; colecciones: Opcion[]; clientes: Opcion[] };

/** Modelo del formulario: importes y porcentajes como texto, tal como se escriben. */
type F = {
  id?: string;
  method: "code" | "automatic";
  kind: Tipo;
  title: string;
  codes: string[];
  valueType: "percentage" | "fixed_amount";
  valor: string;
  cadaArticulo: boolean;
  appliesTo: "all" | "products" | "collections";
  targets: string[];
  minimo: "none" | "subtotal" | "quantity";
  minSubtotal: string;
  minCantidad: string;
  buysType: "quantity" | "amount";
  buysQty: string;
  buysAmount: string;
  buysAppliesTo: "products" | "collections";
  buysTargets: string[];
  getsQty: string;
  getsAppliesTo: "products" | "collections";
  getsEffect: "free" | "percentage" | "amount_each";
  getsPct: string;
  getsAmount: string;
  limitePorPedido: boolean;
  usosPorPedido: string;
  shipAll: boolean;
  shipCountries: string[];
  shipMaxOn: boolean;
  shipMax: string;
  eligibility: "all" | "customers";
  customers: string[];
  limiteTotalOn: boolean;
  limiteTotal: string;
  unoPorCliente: boolean;
  combinaProducto: boolean;
  combinaPedido: boolean;
  combinaEnvio: boolean;
  inicioFecha: string;
  inicioHora: string;
  conFin: boolean;
  finFecha: string;
  finHora: string;
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";
const claseInput = "h-9 bg-white text-base md:text-sm";

const dos = (n: number) => String(n).padStart(2, "0");
const fechaLocal = (d: Date) => `${d.getFullYear()}-${dos(d.getMonth() + 1)}-${dos(d.getDate())}`;
const horaLocal = (d: Date) => `${dos(d.getHours())}:${dos(d.getMinutes())}`;
const aTexto = (c: number | null | undefined) => (c == null ? "" : (c / 100).toLocaleString("es-ES", { minimumFractionDigits: 0, maximumFractionDigits: 2 }));
const pctTexto = (bp: number | null | undefined) => (bp == null ? "" : (bp / 100).toLocaleString("es-ES", { maximumFractionDigits: 2 }));
const aPuntos = (t: string) => {
  const n = Number(t.trim().replace(",", "."));
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) : null;
};
const entero = (t: string) => {
  const n = Number(t.trim());
  return Number.isInteger(n) && n > 0 ? n : null;
};

/** Pasa lo guardado (o un descuento nuevo) al modelo del formulario. */
export function aFormulario(e: DescuentoEntrada): F {
  const inicio = new Date(e.starts_at);
  const fin = e.ends_at ? new Date(e.ends_at) : null;
  const pctVal = e.value_type === "percentage";
  const min = e.min_subtotal_cents ? "subtotal" : e.min_quantity ? "quantity" : "none";
  return {
    id: e.id ?? undefined,
    method: e.method,
    kind: e.kind,
    title: e.title ?? "",
    codes: e.codes.length ? e.codes : [""],
    valueType: e.value_type ?? "percentage",
    valor: pctVal ? pctTexto(e.percentage_bp) : aTexto(e.amount_cents),
    cadaArticulo: e.applies_on_each_item ?? false,
    appliesTo: e.applies_to ?? "all",
    targets: e.targets ?? [],
    minimo: min,
    minSubtotal: aTexto(e.min_subtotal_cents),
    minCantidad: e.min_quantity ? String(e.min_quantity) : "",
    buysType: e.buys_type ?? "quantity",
    buysQty: e.buys_quantity ? String(e.buys_quantity) : "",
    buysAmount: aTexto(e.buys_amount_cents),
    buysAppliesTo: e.buys_applies_to ?? "products",
    buysTargets: e.buys_targets ?? [],
    getsQty: e.gets_quantity ? String(e.gets_quantity) : "",
    getsAppliesTo: e.applies_to === "collections" ? "collections" : "products",
    getsEffect: e.gets_effect ?? "free",
    getsPct: pctTexto(e.gets_percentage_bp),
    getsAmount: aTexto(e.gets_amount_cents),
    limitePorPedido: Boolean(e.uses_per_order_limit),
    usosPorPedido: e.uses_per_order_limit ? String(e.uses_per_order_limit) : "",
    shipAll: e.ship_all_countries ?? true,
    shipCountries: e.ship_countries ?? [],
    shipMaxOn: e.ship_max_rate_cents != null,
    shipMax: aTexto(e.ship_max_rate_cents),
    eligibility: e.eligibility ?? "all",
    customers: e.customers ?? [],
    limiteTotalOn: Boolean(e.usage_limit),
    limiteTotal: e.usage_limit ? String(e.usage_limit) : "",
    unoPorCliente: e.once_per_customer ?? false,
    combinaProducto: e.combines_product ?? false,
    combinaPedido: e.combines_order ?? false,
    combinaEnvio: e.combines_shipping ?? false,
    inicioFecha: fechaLocal(inicio),
    inicioHora: horaLocal(inicio),
    conFin: Boolean(fin),
    finFecha: fin ? fechaLocal(fin) : "",
    finHora: fin ? horaLocal(fin) : "23:59",
  };
}

/** Convierte el formulario en la entrada que valida el servidor. */
function aEntrada(f: F): DescuentoEntrada {
  const porImporte = f.kind === "amount_products" || f.kind === "amount_order";
  const inicio = new Date(`${f.inicioFecha}T${f.inicioHora || "00:00"}`);
  const fin = f.conFin && f.finFecha ? new Date(`${f.finFecha}T${f.finHora || "23:59"}`) : null;
  return {
    id: f.id ?? null,
    method: f.method,
    kind: f.kind,
    title: f.title.trim(),
    codes: f.method === "code" ? f.codes.map((c) => c.trim()).filter(Boolean) : [],
    value_type: porImporte ? f.valueType : null,
    percentage_bp: porImporte && f.valueType === "percentage" ? aPuntos(f.valor) : null,
    amount_cents: porImporte && f.valueType === "fixed_amount" ? aCentimos(f.valor) : null,
    applies_on_each_item: f.kind === "amount_products" && f.valueType === "fixed_amount" && f.cadaArticulo,
    applies_to: f.kind === "bxgy" ? f.getsAppliesTo : f.kind === "amount_products" ? f.appliesTo : "all",
    targets: f.kind === "bxgy" || (f.kind === "amount_products" && f.appliesTo !== "all") ? f.targets : [],
    min_subtotal_cents: f.kind !== "bxgy" && f.minimo === "subtotal" ? aCentimos(f.minSubtotal) : null,
    min_quantity: f.kind !== "bxgy" && f.minimo === "quantity" ? entero(f.minCantidad) : null,
    buys_type: f.kind === "bxgy" ? f.buysType : null,
    buys_quantity: f.kind === "bxgy" && f.buysType === "quantity" ? entero(f.buysQty) : null,
    buys_amount_cents: f.kind === "bxgy" && f.buysType === "amount" ? aCentimos(f.buysAmount) : null,
    buys_applies_to: f.kind === "bxgy" ? f.buysAppliesTo : null,
    buys_targets: f.kind === "bxgy" ? f.buysTargets : [],
    gets_quantity: f.kind === "bxgy" ? entero(f.getsQty) : null,
    gets_effect: f.kind === "bxgy" ? f.getsEffect : null,
    gets_percentage_bp: f.kind === "bxgy" && f.getsEffect === "percentage" ? aPuntos(f.getsPct) : null,
    gets_amount_cents: f.kind === "bxgy" && f.getsEffect === "amount_each" ? aCentimos(f.getsAmount) : null,
    uses_per_order_limit: f.kind === "bxgy" && f.limitePorPedido ? entero(f.usosPorPedido) : null,
    ship_all_countries: f.kind === "free_shipping" ? f.shipAll : true,
    ship_countries: f.kind === "free_shipping" && !f.shipAll ? f.shipCountries : [],
    ship_max_rate_cents: f.kind === "free_shipping" && f.shipMaxOn ? (aCentimos(f.shipMax) ?? 0) : null,
    eligibility: f.eligibility,
    customers: f.eligibility === "customers" ? f.customers : [],
    usage_limit: f.method === "code" && f.limiteTotalOn ? entero(f.limiteTotal) : null,
    once_per_customer: f.method === "code" && f.unoPorCliente,
    combines_product: f.combinaProducto,
    combines_order: f.combinaPedido,
    combines_shipping: f.kind !== "free_shipping" && f.combinaEnvio,
    starts_at: Number.isNaN(inicio.getTime()) ? new Date().toISOString() : inicio.toISOString(),
    ends_at: fin && !Number.isNaN(fin.getTime()) ? fin.toISOString() : null,
  };
}

function Radio({ nombre, valor, actual, alElegir, children }: { nombre: string; valor: string; actual: string; alElegir: (v: string) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-center gap-2 text-sm">
      <input type="radio" name={nombre} value={valor} checked={actual === valor} onChange={() => alElegir(valor)} className="size-4 accent-[var(--primary)]" />
      {children}
    </label>
  );
}

function Casilla({ marcada, alCambiar, children }: { marcada: boolean; alCambiar: (v: boolean) => void; children: React.ReactNode }) {
  return (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <Checkbox checked={marcada} onCheckedChange={(v) => alCambiar(v === true)} className="mt-0.5" />
      <span>{children}</span>
    </label>
  );
}

/** Buscador con lista de elegidos (productos, colecciones, clientes o países). */
function Selector({ opciones, elegidos, alCambiar, placeholder, etiqueta }: { opciones: Opcion[]; elegidos: string[]; alCambiar: (ids: string[]) => void; placeholder: string; etiqueta: string }) {
  const [q, setQ] = useState("");
  const porId = useMemo(() => new Map(opciones.map((o) => [o.id, o])), [opciones]);
  const coincidencias = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return [];
    return opciones.filter((o) => !elegidos.includes(o.id) && `${o.nombre} ${o.detalle ?? ""}`.toLowerCase().includes(t)).slice(0, 8);
  }, [q, opciones, elegidos]);
  return (
    <div className="grid gap-2">
      <div className="relative">
        <Input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (coincidencias[0]) {
                alCambiar([...elegidos, coincidencias[0].id]);
                setQ("");
              }
            }
          }}
          placeholder={placeholder}
          aria-label={etiqueta}
          className={claseInput}
        />
        {coincidencias.length > 0 && (
          <ul className="absolute inset-x-0 top-full z-30 mt-1 max-h-64 overflow-auto rounded-lg border bg-popover p-1 shadow-lg">
            {coincidencias.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => {
                    alCambiar([...elegidos, o.id]);
                    setQ("");
                  }}
                  className="flex w-full flex-col items-start rounded-md px-2 py-1.5 text-left text-sm hover:bg-muted"
                >
                  {o.nombre}
                  {o.detalle && <span className="text-[12px] text-muted-foreground">{o.detalle}</span>}
                </button>
              </li>
            ))}
          </ul>
        )}
        {q.trim() && coincidencias.length === 0 && (
          <p className="absolute inset-x-0 top-full z-30 mt-1 rounded-lg border bg-popover px-3 py-2 text-[13px] text-muted-foreground shadow-lg">Sin resultados</p>
        )}
      </div>
      {elegidos.length > 0 && (
        <ul className="divide-y rounded-lg border">
          {elegidos.map((id) => (
            <li key={id} className="flex items-center gap-2 px-3 py-1.5 text-sm">
              <span className="min-w-0 flex-1 truncate">{porId.get(id)?.nombre ?? "Elemento eliminado"}</span>
              <button
                type="button"
                aria-label={`Quitar ${porId.get(id)?.nombre ?? "elemento"}`}
                onClick={() => alCambiar(elegidos.filter((x) => x !== id))}
                className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                <XIcon className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const PAISES_OPCIONES: Opcion[] = Object.entries(PAISES).map(([id, nombre]) => ({ id, nombre, detalle: id }));

export function EditorDescuento({
  inicial,
  opciones,
  moneda,
  idioma,
  maxTarifa,
  estado,
  usos,
}: {
  inicial: DescuentoEntrada;
  opciones: Opciones;
  moneda: string;
  idioma: string;
  maxTarifa: number | null;
  estado?: EstadoDescuento;
  usos?: number;
}) {
  const router = useRouter();
  const [f, setF] = useState(() => aFormulario(inicial));
  const [base, setBase] = useState(f);
  const [error, setError] = useState<string | null>(null);
  const [guardando, empezar] = useTransition();
  const [cambiando, empezarCambio] = useTransition();
  const sucio = useMemo(() => JSON.stringify(f) !== JSON.stringify(base), [f, base]);
  const set = <K extends keyof F>(k: K, v: F[K]) => setF((x) => ({ ...x, [k]: v }));
  const dinero = (c: number) => formatoDinero(c, moneda, idioma);
  const tipo = TIPOS[f.kind];
  const simbolo = moneda === "EUR" ? "€" : moneda;
  const entrada = aEntrada(f);
  const frases = resumenDescuento(
    {
      ...entrada,
      kind: f.kind,
      n_targets: entrada.targets?.length ?? 0,
      n_customers: entrada.customers?.length ?? 0,
    },
    dinero,
  );
  const encabezado = f.method === "code" ? f.codes.find((c) => c.trim()) || "Sin código" : f.title || "Sin título";

  const guardar = (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    empezar(async () => {
      const r = await guardarDescuento(aEntrada(f));
      if (r.error) {
        setError(r.error);
        return void toast.error(r.error);
      }
      toast.success(f.id ? "Descuento guardado" : "Descuento creado");
      setBase(f);
      if (!f.id && r.id) router.push(`/descuentos/${r.id}`);
    });
  };

  const cambiar = (accion: "activar" | "desactivar") =>
    empezarCambio(async () => {
      const r = await cambiarDescuentos([f.id!], accion);
      if (r.error) return void toast.error(r.error);
      toast.success(accion === "activar" ? "Descuento activado" : "Descuento desactivado");
      router.refresh();
    });

  const combinable = [
    { k: "combinaProducto" as const, nombre: "Descuentos de producto" },
    { k: "combinaPedido" as const, nombre: "Descuentos de pedido" },
    ...(f.kind === "free_shipping" ? [] : [{ k: "combinaEnvio" as const, nombre: "Descuentos de envío" }]),
  ];

  return (
    <form onSubmit={guardar}>
      <BarraGuardado visible={sucio && Boolean(f.id)} guardando={guardando} alDescartar={() => setF(base)} />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/descuentos" className="text-sm text-muted-foreground hover:text-foreground">
            Descuentos
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{f.id ? encabezado : `Crear ${tipo.nombre.toLowerCase()}`}</h1>
          {estado && (
            <Pastilla tono={estado === "active" ? "hecho" : estado === "scheduled" ? "atencion" : "neutro"}>{ESTADOS[estado]}</Pastilla>
          )}
        </div>
        <div className="flex gap-2">
          {f.id && estado && (
            <Button type="button" variant="outline" disabled={cambiando || sucio} onClick={() => cambiar(estado === "active" ? "desactivar" : "activar")}>
              {estado === "active" ? "Desactivar" : "Activar ahora"}
            </Button>
          )}
          {f.id && (
            <ConfirmarEliminacion
              titulo="¿Eliminar este descuento?"
              descripcion="Sus códigos dejarán de funcionar. Los pedidos que ya lo usaron conservan el descuento aplicado. No se puede deshacer."
              accion={async () => {
                const r = await cambiarDescuentos([f.id!], "borrar");
                if (r.error) return { error: r.error };
                router.push("/descuentos");
              }}
            />
          )}
          {(!f.id || !sucio) && (
            <Button type="submit" disabled={guardando}>
              {guardando ? "Guardando…" : f.id ? "Guardar" : "Guardar descuento"}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <p role="alert" className="mb-5 rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {error}
        </p>
      )}

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-5">
          <Tarjeta titulo={tipo.nombre} accion={<span className="text-[13px] text-muted-foreground">{tipo.clase}</span>}>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Método</legend>
              <div className="inline-flex w-fit rounded-lg border p-0.5" role="radiogroup" aria-label="Método">
                {(
                  [
                    ["code", "Código de descuento"],
                    ["automatic", "Descuento automático"],
                  ] as const
                ).map(([v, n]) => (
                  <button
                    key={v}
                    type="button"
                    role="radio"
                    aria-checked={f.method === v}
                    disabled={Boolean(f.id)}
                    onClick={() => set("method", v)}
                    className={cn(
                      "rounded-md px-3 py-1 text-[13px] font-medium text-muted-foreground disabled:cursor-not-allowed",
                      f.method === v && "bg-muted text-foreground",
                    )}
                  >
                    {n}
                  </button>
                ))}
              </div>
              {f.id && <p className="text-[12px] text-muted-foreground">El método no se puede cambiar una vez creado.</p>}
            </fieldset>

            {f.method === "code" ? (
              <div className="grid gap-1.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="codigo-0">Código de descuento</Label>
                  <button type="button" onClick={() => setF((x) => ({ ...x, codes: [codigoAleatorio(), ...x.codes.slice(1)] }))} className="text-[13px] font-medium text-rojo-texto hover:underline">
                    Generar código aleatorio
                  </button>
                </div>
                {f.codes.map((c, i) => (
                  <div key={i} className="flex gap-2">
                    <Input
                      id={`codigo-${i}`}
                      value={c}
                      maxLength={64}
                      onChange={(e) => setF((x) => ({ ...x, codes: x.codes.map((y, j) => (j === i ? e.target.value.toUpperCase().replace(/\s/g, "") : y)) }))}
                      className={cn(claseInput, "font-mono")}
                      placeholder={i === 0 ? "Ej.: VERANO20" : "Otro código"}
                    />
                    {f.codes.length > 1 && (
                      <Button type="button" variant="ghost" size="icon" aria-label="Quitar este código" onClick={() => setF((x) => ({ ...x, codes: x.codes.filter((_, j) => j !== i) }))}>
                        <XIcon aria-hidden />
                      </Button>
                    )}
                  </div>
                ))}
                <p className="text-[12px] text-muted-foreground">Los clientes escriben este código al pagar. No distingue mayúsculas.</p>
                {f.codes.length < 250 && (
                  <button type="button" onClick={() => set("codes", [...f.codes, ""])} className="w-fit text-[13px] font-medium text-rojo-texto hover:underline">
                    Añadir otro código
                  </button>
                )}
              </div>
            ) : null}
            <div className="grid gap-1.5">
              <Label htmlFor="titulo">{f.method === "code" ? "Título interno (opcional)" : "Título"}</Label>
              <Input id="titulo" value={f.title} maxLength={255} onChange={(e) => set("title", e.target.value)} className={claseInput} />
              <p className="text-[12px] text-muted-foreground">
                {f.method === "code" ? "Solo lo ves tú, para reconocerlo en la lista." : "Los clientes lo verán en el carrito y al pagar."}
              </p>
            </div>
          </Tarjeta>

          {(f.kind === "amount_products" || f.kind === "amount_order") && (
            <Tarjeta titulo="Valor del descuento">
              <div className="flex flex-wrap gap-3">
                <select value={f.valueType} onChange={(e) => set("valueType", e.target.value as F["valueType"])} className={cn(claseSelect, "w-48")} aria-label="Tipo de valor">
                  <option value="percentage">Porcentaje</option>
                  <option value="fixed_amount">Importe fijo</option>
                </select>
                <div className="relative w-40">
                  <Input value={f.valor} inputMode="decimal" onChange={(e) => set("valor", e.target.value)} aria-label="Valor" className={cn(claseInput, "pr-8")} />
                  <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">{f.valueType === "percentage" ? "%" : simbolo}</span>
                </div>
              </div>
              {f.kind === "amount_products" && (
                <>
                  <div className="grid gap-1.5">
                    <Label htmlFor="se-aplica">Se aplica a</Label>
                    <select id="se-aplica" value={f.appliesTo} onChange={(e) => setF((x) => ({ ...x, appliesTo: e.target.value as F["appliesTo"], targets: [] }))} className={claseSelect}>
                      <option value="all">Todos los productos</option>
                      <option value="collections">Colecciones concretas</option>
                      <option value="products">Productos concretos</option>
                    </select>
                  </div>
                  {f.appliesTo !== "all" && (
                    <Selector
                      opciones={f.appliesTo === "collections" ? opciones.colecciones : opciones.productos}
                      elegidos={f.targets}
                      alCambiar={(v) => set("targets", v)}
                      placeholder={f.appliesTo === "collections" ? "Buscar colecciones" : "Buscar productos"}
                      etiqueta={f.appliesTo === "collections" ? "Buscar colecciones" : "Buscar productos"}
                    />
                  )}
                  {f.valueType === "fixed_amount" && (
                    <Casilla marcada={f.cadaArticulo} alCambiar={(v) => set("cadaArticulo", v)}>
                      Aplicar el importe a cada artículo
                      <span className="block text-[12px] text-muted-foreground">Si no, el importe se reparte entre todos los artículos que entran.</span>
                    </Casilla>
                  )}
                </>
              )}
            </Tarjeta>
          )}

          {f.kind === "bxgy" && (
            <>
              <Tarjeta titulo="El cliente compra">
                <div className="grid gap-2">
                  <Radio nombre="compra" valor="quantity" actual={f.buysType} alElegir={(v) => set("buysType", v as F["buysType"])}>
                    Cantidad mínima de artículos
                  </Radio>
                  <Radio nombre="compra" valor="amount" actual={f.buysType} alElegir={(v) => set("buysType", v as F["buysType"])}>
                    Importe mínimo de compra
                  </Radio>
                </div>
                <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
                  <div className="grid gap-1.5">
                    <Label htmlFor="compra-valor">{f.buysType === "quantity" ? "Cantidad" : "Importe"}</Label>
                    {f.buysType === "quantity" ? (
                      <Input id="compra-valor" inputMode="numeric" value={f.buysQty} onChange={(e) => set("buysQty", e.target.value)} className={claseInput} />
                    ) : (
                      <Input id="compra-valor" inputMode="decimal" value={f.buysAmount} onChange={(e) => set("buysAmount", e.target.value)} className={claseInput} placeholder={`0,00 ${simbolo}`} />
                    )}
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="compra-de">De</Label>
                    <select id="compra-de" value={f.buysAppliesTo} onChange={(e) => setF((x) => ({ ...x, buysAppliesTo: e.target.value as F["buysAppliesTo"], buysTargets: [] }))} className={claseSelect}>
                      <option value="products">Productos concretos</option>
                      <option value="collections">Colecciones concretas</option>
                    </select>
                  </div>
                </div>
                <Selector
                  opciones={f.buysAppliesTo === "collections" ? opciones.colecciones : opciones.productos}
                  elegidos={f.buysTargets}
                  alCambiar={(v) => set("buysTargets", v)}
                  placeholder={f.buysAppliesTo === "collections" ? "Buscar colecciones" : "Buscar productos"}
                  etiqueta="Qué tiene que comprar"
                />
              </Tarjeta>
              <Tarjeta titulo="El cliente se lleva" descripcion="Los clientes tienen que añadir al carrito los artículos que se llevan.">
                <div className="grid gap-3 sm:grid-cols-[160px_minmax(0,1fr)]">
                  <div className="grid gap-1.5">
                    <Label htmlFor="lleva-cantidad">Cantidad</Label>
                    <Input id="lleva-cantidad" inputMode="numeric" value={f.getsQty} onChange={(e) => set("getsQty", e.target.value)} className={claseInput} />
                  </div>
                  <div className="grid gap-1.5">
                    <Label htmlFor="lleva-de">De</Label>
                    <select id="lleva-de" value={f.getsAppliesTo} onChange={(e) => setF((x) => ({ ...x, getsAppliesTo: e.target.value as F["getsAppliesTo"], targets: [] }))} className={claseSelect}>
                      <option value="products">Productos concretos</option>
                      <option value="collections">Colecciones concretas</option>
                    </select>
                  </div>
                </div>
                <Selector
                  opciones={f.getsAppliesTo === "collections" ? opciones.colecciones : opciones.productos}
                  elegidos={f.targets}
                  alCambiar={(v) => set("targets", v)}
                  placeholder={f.getsAppliesTo === "collections" ? "Buscar colecciones" : "Buscar productos"}
                  etiqueta="Qué se lleva"
                />
                <fieldset className="grid gap-2">
                  <legend className="mb-1 text-sm font-medium">Con qué descuento</legend>
                  <Radio nombre="efecto" valor="percentage" actual={f.getsEffect} alElegir={(v) => set("getsEffect", v as F["getsEffect"])}>
                    Porcentaje
                  </Radio>
                  {f.getsEffect === "percentage" && (
                    <div className="relative ml-6 w-32">
                      <Input inputMode="decimal" value={f.getsPct} onChange={(e) => set("getsPct", e.target.value)} aria-label="Porcentaje" className={cn(claseInput, "pr-8")} />
                      <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-sm text-muted-foreground">%</span>
                    </div>
                  )}
                  <Radio nombre="efecto" valor="amount_each" actual={f.getsEffect} alElegir={(v) => set("getsEffect", v as F["getsEffect"])}>
                    Importe de descuento por artículo
                  </Radio>
                  {f.getsEffect === "amount_each" && (
                    <Input inputMode="decimal" value={f.getsAmount} onChange={(e) => set("getsAmount", e.target.value)} aria-label="Importe por artículo" className={cn(claseInput, "ml-6 w-32")} placeholder={`0,00 ${simbolo}`} />
                  )}
                  <Radio nombre="efecto" valor="free" actual={f.getsEffect} alElegir={(v) => set("getsEffect", v as F["getsEffect"])}>
                    Gratis
                  </Radio>
                </fieldset>
                <Casilla marcada={f.limitePorPedido} alCambiar={(v) => set("limitePorPedido", v)}>
                  Limitar las veces que se aplica en un mismo pedido
                </Casilla>
                {f.limitePorPedido && (
                  <Input inputMode="numeric" value={f.usosPorPedido} onChange={(e) => set("usosPorPedido", e.target.value)} aria-label="Usos por pedido" className={cn(claseInput, "ml-6 w-32")} />
                )}
              </Tarjeta>
            </>
          )}

          {f.kind === "free_shipping" && (
            <Tarjeta titulo="Países">
              <div className="grid gap-2">
                <Radio nombre="paises" valor="todos" actual={f.shipAll ? "todos" : "algunos"} alElegir={(v) => set("shipAll", v === "todos")}>
                  Todos los países
                </Radio>
                <Radio nombre="paises" valor="algunos" actual={f.shipAll ? "todos" : "algunos"} alElegir={(v) => set("shipAll", v === "todos")}>
                  Países concretos
                </Radio>
              </div>
              {!f.shipAll && (
                <Selector opciones={PAISES_OPCIONES} elegidos={f.shipCountries} alCambiar={(v) => set("shipCountries", v)} placeholder="Buscar países" etiqueta="Buscar países" />
              )}
              <Casilla marcada={f.shipMaxOn} alCambiar={(v) => set("shipMaxOn", v)}>
                Excluir las tarifas de envío por encima de un importe
              </Casilla>
              {f.shipMaxOn && (
                <div className="ml-6 grid gap-1">
                  <Input inputMode="decimal" value={f.shipMax} onChange={(e) => set("shipMax", e.target.value)} aria-label="Tarifa máxima" className={cn(claseInput, "w-40")} placeholder={`0,00 ${simbolo}`} />
                  {maxTarifa != null && <p className="text-[12px] text-muted-foreground">Tu tarifa más cara es de {dinero(maxTarifa)}.</p>}
                </div>
              )}
            </Tarjeta>
          )}

          {f.kind !== "bxgy" && (
            <Tarjeta titulo="Requisitos mínimos de compra">
              <div className="grid gap-2">
                <Radio nombre="minimo" valor="none" actual={f.minimo} alElegir={(v) => set("minimo", v as F["minimo"])}>
                  Sin requisitos mínimos
                </Radio>
                <Radio nombre="minimo" valor="subtotal" actual={f.minimo} alElegir={(v) => set("minimo", v as F["minimo"])}>
                  Importe mínimo de compra ({simbolo})
                </Radio>
                {f.minimo === "subtotal" && (
                  <div className="ml-6 grid gap-1">
                    <Input inputMode="decimal" value={f.minSubtotal} onChange={(e) => set("minSubtotal", e.target.value)} aria-label="Importe mínimo" className={cn(claseInput, "w-40")} placeholder={`0,00 ${simbolo}`} />
                    <p className="text-[12px] text-muted-foreground">{f.kind === "amount_products" ? "Solo cuentan los artículos a los que se aplica." : "Cuenta todo el pedido."}</p>
                  </div>
                )}
                <Radio nombre="minimo" valor="quantity" actual={f.minimo} alElegir={(v) => set("minimo", v as F["minimo"])}>
                  Cantidad mínima de artículos
                </Radio>
                {f.minimo === "quantity" && (
                  <Input inputMode="numeric" value={f.minCantidad} onChange={(e) => set("minCantidad", e.target.value)} aria-label="Cantidad mínima" className={cn(claseInput, "ml-6 w-32")} />
                )}
              </div>
            </Tarjeta>
          )}

          <Tarjeta titulo="Clientes que pueden usarlo">
            <div className="grid gap-2">
              <Radio nombre="clientes" valor="all" actual={f.eligibility} alElegir={(v) => set("eligibility", v as F["eligibility"])}>
                Todos los clientes
              </Radio>
              <Radio nombre="clientes" valor="customers" actual={f.eligibility} alElegir={(v) => set("eligibility", v as F["eligibility"])}>
                Clientes concretos
              </Radio>
            </div>
            {f.eligibility === "customers" && (
              <Selector opciones={opciones.clientes} elegidos={f.customers} alCambiar={(v) => set("customers", v)} placeholder="Buscar clientes por nombre o email" etiqueta="Buscar clientes" />
            )}
          </Tarjeta>

          {f.method === "code" && (
            <Tarjeta titulo="Usos máximos del descuento">
              <Casilla marcada={f.limiteTotalOn} alCambiar={(v) => set("limiteTotalOn", v)}>
                Limitar el número total de veces que se puede usar
              </Casilla>
              {f.limiteTotalOn && (
                <Input inputMode="numeric" value={f.limiteTotal} onChange={(e) => set("limiteTotal", e.target.value)} aria-label="Usos totales" className={cn(claseInput, "ml-6 w-32")} />
              )}
              <Casilla marcada={f.unoPorCliente} alCambiar={(v) => set("unoPorCliente", v)}>
                Limitar a un uso por cliente
              </Casilla>
            </Tarjeta>
          )}

          <Tarjeta titulo="Combinaciones" descripcion={`Este ${tipo.clase.toLowerCase()} se puede combinar con:`}>
            {combinable.map(({ k, nombre }) => (
              <Casilla key={k} marcada={f[k]} alCambiar={(v) => set(k, v)}>
                {nombre}
              </Casilla>
            ))}
            <p className="text-[12px] text-muted-foreground">Dos descuentos solo se suman si los dos lo permiten. Nunca se aplican dos de envío a la vez.</p>
          </Tarjeta>

          <Tarjeta titulo="Fechas de vigencia">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="grid gap-1.5">
                <Label htmlFor="inicio-fecha">Fecha de inicio</Label>
                <Input id="inicio-fecha" type="date" value={f.inicioFecha} onChange={(e) => set("inicioFecha", e.target.value)} className={claseInput} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="inicio-hora">Hora de inicio</Label>
                <Input id="inicio-hora" type="time" value={f.inicioHora} onChange={(e) => set("inicioHora", e.target.value)} className={claseInput} />
              </div>
            </div>
            <Casilla marcada={f.conFin} alCambiar={(v) => setF((x) => ({ ...x, conFin: v, finFecha: v && !x.finFecha ? x.inicioFecha : x.finFecha }))}>
              Fijar fecha de finalización
            </Casilla>
            {f.conFin && (
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="grid gap-1.5">
                  <Label htmlFor="fin-fecha">Fecha de finalización</Label>
                  <Input id="fin-fecha" type="date" value={f.finFecha} onChange={(e) => set("finFecha", e.target.value)} className={claseInput} />
                </div>
                <div className="grid gap-1.5">
                  <Label htmlFor="fin-hora">Hora de finalización</Label>
                  <Input id="fin-hora" type="time" value={f.finHora} onChange={(e) => set("finHora", e.target.value)} className={claseInput} />
                </div>
              </div>
            )}
            <p className="text-[12px] text-muted-foreground">Hora de tu ordenador.</p>
          </Tarjeta>
        </div>

        <aside className="grid gap-5 lg:sticky lg:top-20">
          <Tarjeta titulo="Resumen">
            <div>
              <p className="font-mono text-sm font-semibold break-all">{encabezado}</p>
              <p className="text-[13px] text-muted-foreground">
                {f.method === "code" ? "Código" : "Automático"} · {tipo.clase}
              </p>
            </div>
            <ul className="grid list-disc gap-1 pl-4 text-[13px]">
              {frases.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
            {usos != null && (
              <p className="border-t pt-3 text-[13px] text-muted-foreground">
                Usado <span className="cifras font-medium text-foreground">{usos}</span> {usos === 1 ? "vez" : "veces"}
              </p>
            )}
          </Tarjeta>
        </aside>
      </div>
    </form>
  );
}

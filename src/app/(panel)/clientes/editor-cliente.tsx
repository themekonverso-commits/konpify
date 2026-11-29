"use client";

import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { CampoMetacampo, type Referencias } from "@/components/panel/campo-metacampo";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { BarraGuardado, Tarjeta } from "@/components/panel/tarjeta";
import { eliminarCliente, guardarCliente, type Estado } from "@/lib/clientes/acciones";
import { PAISES, PREFIJOS, type ClienteEntrada } from "@/lib/clientes/esquemas";
import { nombreTipo, type Validaciones } from "@/lib/metacampos/tipos";

type Definicion = { id: string; name: string; description: string; type: string; validations: Validaciones };

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";
const claseInput = "h-9 bg-white text-base md:text-sm";

export const CLIENTE_VACIO: ClienteEntrada = {
  nombre: "",
  apellido: "",
  email: "",
  prefijo: "+34",
  telefono: "",
  idioma: "es-ES",
  nota: "",
  etiquetas: [],
  exentoImpuestos: false,
  iva: "",
  marketingEmail: false,
  marketingSms: false,
  marketingWhatsapp: false,
  conDireccion: false,
  metacampos: {},
};

const DIRECCION_VACIA = { nombre: "", apellido: "", empresa: "", direccion1: "", direccion2: "", ciudad: "", provincia: "", codigoPostal: "", pais: "ES" };

function Campo({ id, etiqueta, children }: { id: string; etiqueta: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{etiqueta}</Label>
      {children}
    </div>
  );
}

export function EditorCliente({
  inicial,
  definiciones,
  referencias,
  resumen,
}: {
  inicial: ClienteEntrada;
  definiciones: Definicion[];
  referencias: Referencias;
  resumen?: { pedidos: number; gastado: string; desde: string };
}) {
  const [c, setC] = useState(inicial);
  const [base, setBase] = useState(inicial);
  const [version, setVersion] = useState(0);
  const [estado, accion, guardando] = useActionState<Estado, FormData>(async (anterior, form) => {
    const r = await guardarCliente(anterior, form);
    if (r.ok) {
      toast.success("Cliente guardado");
      setBase(JSON.parse(String(form.get("datos"))));
    }
    return r;
  }, {});
  const sucio = useMemo(() => JSON.stringify(c) !== JSON.stringify(base), [c, base]);
  const set = <K extends keyof ClienteEntrada>(k: K, v: ClienteEntrada[K]) => setC((x) => ({ ...x, [k]: v }));
  const dir = c.direccion ?? DIRECCION_VACIA;
  const setDir = (k: keyof typeof DIRECCION_VACIA, v: string) => setC((x) => ({ ...x, direccion: { ...(x.direccion ?? DIRECCION_VACIA), [k]: v } }));
  const nombreCompleto = `${base.nombre} ${base.apellido}`.trim() || base.email || "Cliente";
  const tieneTelefono = c.telefono.trim() !== "";

  return (
    <form action={accion}>
      <input type="hidden" name="datos" value={JSON.stringify(c)} />
      <BarraGuardado
        visible={sucio && Boolean(inicial.id)}
        guardando={guardando}
        alDescartar={() => {
          setC(base);
          setVersion((v) => v + 1);
        }}
      />
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <Link href="/clientes" className="text-sm text-muted-foreground hover:text-foreground">
            Clientes
          </Link>
          <span className="text-muted-foreground">/</span>
          <h1 className="truncate text-xl font-semibold tracking-tight">{inicial.id ? nombreCompleto : "Nuevo cliente"}</h1>
        </div>
        <div className="flex gap-2">
          {inicial.id && (
            <>
              <Button type="button" variant="outline" asChild>
                <a href={`/api/panel/clientes/${inicial.id}/datos`} download>
                  Exportar datos
                </a>
              </Button>
              <ConfirmarEliminacion
                titulo={`¿Borrar los datos de ${nombreCompleto}?`}
                descripcion="Para atender una solicitud de supresión (RGPD). Se borran su ficha, direcciones y metacampos, y sus pedidos se anonimizan: se quitan email, teléfono y dirección, y se conservan importes, artículos y país para la contabilidad. Solo puede hacerlo el dueño y no se puede deshacer. Exporta antes sus datos si te los ha pedido."
                textoBoton="Borrar datos"
                accion={() => eliminarCliente(inicial.id!)}
              />
            </>
          )}
          {(!inicial.id || !sucio) && (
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

      {resumen && (
        <section className="mb-5 grid grid-cols-3 overflow-hidden rounded-xl border bg-card shadow-xs">
          {[
            ["Pedidos", String(resumen.pedidos)],
            ["Importe gastado", resumen.gastado],
            ["Cliente desde", resumen.desde],
          ].map(([t, v], i) => (
            <div key={t} className={`p-4 ${i > 0 ? "border-l" : ""}`}>
              <p className="text-[13px] text-muted-foreground">{t}</p>
              <p className="cifras mt-0.5 text-lg font-semibold">{v}</p>
            </div>
          ))}
        </section>
      )}

      <div key={version} className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="grid gap-5">
          <Tarjeta titulo="Descripción general del cliente">
            <div className="grid gap-4 sm:grid-cols-2">
              <Campo id="nombre" etiqueta="Nombre">
                <Input id="nombre" value={c.nombre} autoComplete="off" onChange={(e) => set("nombre", e.target.value)} className={claseInput} />
              </Campo>
              <Campo id="apellido" etiqueta="Apellido">
                <Input id="apellido" value={c.apellido} autoComplete="off" onChange={(e) => set("apellido", e.target.value)} className={claseInput} />
              </Campo>
            </div>
            <Campo id="idioma" etiqueta="Idioma">
              <select id="idioma" value={c.idioma} onChange={(e) => set("idioma", e.target.value as ClienteEntrada["idioma"])} className={claseSelect}>
                {["es-ES", "es-CO", "es-MX", "es-AR", "es-CL", "es-PE", "en-GB", "en-US"].map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </Campo>
            <Campo id="email" etiqueta="Correo electrónico">
              <Input id="email" type="email" inputMode="email" autoComplete="off" value={c.email} onChange={(e) => set("email", e.target.value)} className={claseInput} />
            </Campo>
            <Campo id="telefono" etiqueta="Número de teléfono">
              <div className="flex gap-2">
                <select aria-label="Prefijo" value={c.prefijo} onChange={(e) => set("prefijo", e.target.value)} className={`${claseSelect} w-36`}>
                  {PREFIJOS.map((p) => (
                    <option key={p.codigo} value={p.codigo}>
                      {p.pais} ({p.codigo})
                    </option>
                  ))}
                </select>
                <Input id="telefono" type="tel" inputMode="tel" autoComplete="off" value={c.telefono} onChange={(e) => set("telefono", e.target.value)} className={claseInput} />
              </div>
            </Campo>
            <fieldset className="grid gap-2">
              <legend className="mb-1 text-sm font-medium">Consentimiento de marketing</legend>
              {[
                { k: "marketingEmail" as const, t: "Acepta marketing por email", activo: c.email.trim() !== "" },
                { k: "marketingSms" as const, t: "Acepta marketing por SMS", activo: tieneTelefono },
                { k: "marketingWhatsapp" as const, t: "Acepta marketing por WhatsApp", activo: tieneTelefono },
              ].map((o) => (
                <label key={o.k} className={`flex items-center gap-2 text-sm ${o.activo ? "" : "text-muted-foreground"}`}>
                  <Checkbox checked={c[o.k]} disabled={!o.activo} onCheckedChange={(v) => set(o.k, v === true)} />
                  {o.t}
                </label>
              ))}
              <p className="text-[13px] text-muted-foreground">Marca solo lo que el cliente haya aceptado de forma expresa. Konpify registra la fecha de cada cambio.</p>
            </fieldset>
          </Tarjeta>

          <Tarjeta titulo="Dirección predeterminada">
            <label className="flex items-center gap-3 text-sm">
              <Switch checked={c.conDireccion} onCheckedChange={(v) => setC((x) => ({ ...x, conDireccion: v, direccion: v ? (x.direccion ?? DIRECCION_VACIA) : undefined }))} />
              {c.conDireccion ? "Con dirección" : "Agregar dirección"}
            </label>
            {c.conDireccion && (
              <div className="grid gap-4 sm:grid-cols-2">
                <Campo id="d-nombre" etiqueta="Nombre">
                  <Input id="d-nombre" value={dir.nombre} onChange={(e) => setDir("nombre", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-apellido" etiqueta="Apellido">
                  <Input id="d-apellido" value={dir.apellido} onChange={(e) => setDir("apellido", e.target.value)} className={claseInput} />
                </Campo>
                <div className="sm:col-span-2">
                  <Campo id="d-empresa" etiqueta="Empresa (opcional)">
                    <Input id="d-empresa" value={dir.empresa} onChange={(e) => setDir("empresa", e.target.value)} className={claseInput} />
                  </Campo>
                </div>
                <div className="sm:col-span-2">
                  <Campo id="d-dir1" etiqueta="Dirección">
                    <Input id="d-dir1" value={dir.direccion1} onChange={(e) => setDir("direccion1", e.target.value)} className={claseInput} />
                  </Campo>
                </div>
                <div className="sm:col-span-2">
                  <Campo id="d-dir2" etiqueta="Piso, puerta… (opcional)">
                    <Input id="d-dir2" value={dir.direccion2} onChange={(e) => setDir("direccion2", e.target.value)} className={claseInput} />
                  </Campo>
                </div>
                <Campo id="d-cp" etiqueta="Código postal">
                  <Input id="d-cp" value={dir.codigoPostal} onChange={(e) => setDir("codigoPostal", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-ciudad" etiqueta="Ciudad">
                  <Input id="d-ciudad" value={dir.ciudad} onChange={(e) => setDir("ciudad", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-provincia" etiqueta="Provincia">
                  <Input id="d-provincia" value={dir.provincia} onChange={(e) => setDir("provincia", e.target.value)} className={claseInput} />
                </Campo>
                <Campo id="d-pais" etiqueta="País">
                  <select id="d-pais" value={dir.pais} onChange={(e) => setDir("pais", e.target.value)} className={claseSelect}>
                    {Object.entries(PAISES).map(([codigo, nombre]) => (
                      <option key={codigo} value={codigo}>
                        {nombre}
                      </option>
                    ))}
                  </select>
                </Campo>
              </div>
            )}
          </Tarjeta>

          <Tarjeta titulo="Información fiscal">
            <Campo id="iva" etiqueta="Número de IVA (opcional)">
              <Input id="iva" value={c.iva} onChange={(e) => set("iva", e.target.value)} className={`font-mono ${claseInput}`} />
            </Campo>
            <label className="flex items-center gap-2 text-sm">
              <Checkbox checked={c.exentoImpuestos} onCheckedChange={(v) => set("exentoImpuestos", v === true)} />
              Exento de impuestos
            </label>
          </Tarjeta>

          {definiciones.length > 0 && (
            <Tarjeta titulo="Metacampos">
              {definiciones.map((d) => (
                <div key={d.id} className="grid gap-1.5">
                  <Label htmlFor={`mf-${d.id}`}>
                    {d.name}
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">{nombreTipo(d.type)}</span>
                  </Label>
                  <CampoMetacampo
                    id={`mf-${d.id}`}
                    tipo={d.type}
                    valor={c.metacampos[d.id] ?? ""}
                    validaciones={d.validations}
                    referencias={referencias}
                    alCambiar={(v) => set("metacampos", { ...c.metacampos, [d.id]: v })}
                  />
                </div>
              ))}
            </Tarjeta>
          )}
        </div>

        <div className="grid gap-5">
          <Tarjeta titulo="Notas" descripcion="Privadas: el cliente no las ve.">
            <Textarea aria-label="Notas" rows={4} value={c.nota} onChange={(e) => set("nota", e.target.value)} className="bg-white text-base md:text-sm" />
          </Tarjeta>
          <Tarjeta titulo="Etiquetas">
            <Input
              aria-label="Etiquetas separadas por comas"
              defaultValue={c.etiquetas.join(", ")}
              placeholder="vip, mayorista"
              onChange={(e) => set("etiquetas", [...new Set(e.target.value.split(",").map((x) => x.trim()).filter(Boolean))])}
              className={claseInput}
            />
          </Tarjeta>
        </div>
      </div>
    </form>
  );
}

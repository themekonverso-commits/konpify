"use client";

import { useActionState, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { IDIOMAS, MONEDAS, NOMBRE_MONEDA, ZONAS } from "@/lib/opciones-tienda";
import { guardarGeneral, type EstadoFormulario } from "@/lib/tiendas-acciones";

type Datos = {
  nombre: string;
  slug: string;
  moneda: string;
  idioma: string;
  zona: string;
  prefijo: string;
  impuestosIncluidos: boolean;
  origenes: string[];
  dominio: string;
};

const claseSelect =
  "h-10 w-full rounded-lg border border-input bg-white px-3 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm disabled:opacity-60";

function Tarjeta({ titulo, descripcion, children }: { titulo: string; descripcion?: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card shadow-xs">
      <header className="border-b px-5 py-4">
        <h2 className="text-sm font-semibold">{titulo}</h2>
        {descripcion && <p className="mt-0.5 text-[13px] text-muted-foreground">{descripcion}</p>}
      </header>
      <div className="grid gap-4 p-5">{children}</div>
    </section>
  );
}

export function FormGeneral({ tienda, esDueno }: { tienda: Datos; esDueno: boolean }) {
  const [sucio, setSucio] = useState(false);
  // Al descartar se vuelven a montar los campos: así también vuelven los que guardan estado propio (interruptores).
  const [version, setVersion] = useState(0);
  const [estado, accion, enviando] = useActionState<EstadoFormulario, FormData>(async (anterior, form) => {
    const resultado = await guardarGeneral(anterior, form);
    if (resultado.ok) {
      toast.success("Cambios guardados");
      setSucio(false);
    }
    return resultado;
  }, {});

  return (
    <form
      action={accion}
      onChange={() => setSucio(true)}
      onReset={() => {
        setSucio(false);
        setVersion((v) => v + 1);
      }}
      className="grid max-w-3xl gap-5 pb-20"
    >
      {/* Barra de cambios sin guardar, como en el admin de referencia */}
      {sucio && (
        <div className="sticky top-16 z-20 flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5 shadow-lg">
          <span className="text-sm font-medium text-white">Cambios no guardados</span>
          <div className="ml-auto flex gap-2">
            <Button
              type="reset"
              variant="outline"
              size="sm"
              className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white"
            >
              Descartar
            </Button>
            <Button type="submit" size="sm" disabled={enviando}>
              {enviando ? "Guardando…" : "Guardar"}
            </Button>
          </div>
        </div>
      )}

      {!esDueno && (
        <p className="rounded-lg bg-muted px-3.5 py-2.5 text-[13px] text-muted-foreground">
          Solo el dueño de la tienda puede cambiar esta configuración.
        </p>
      )}

      <fieldset key={version} disabled={!esDueno || enviando} className="grid gap-5">
        <Tarjeta titulo="Tienda">
          <div className="grid gap-1.5">
            <Label htmlFor="nombre">Nombre</Label>
            <Input id="nombre" name="nombre" defaultValue={tienda.nombre} maxLength={80} required className="h-10 bg-white text-base md:text-sm" />
          </div>
          <div className="grid gap-1.5">
            <Label>Identificador</Label>
            <p className="font-mono text-sm">{tienda.slug}</p>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Moneda, idioma y hora" descripcion="Una sola moneda por tienda. Cambiarla no convierte precios ya guardados.">
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="grid gap-1.5">
              <Label htmlFor="moneda">Moneda</Label>
              <select id="moneda" name="moneda" defaultValue={tienda.moneda} className={claseSelect}>
                {MONEDAS.map((m) => (
                  <option key={m} value={m}>
                    {NOMBRE_MONEDA[m]}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="idioma">Idioma</Label>
              <select id="idioma" name="idioma" defaultValue={tienda.idioma} className={claseSelect}>
                {IDIOMAS.map((i) => (
                  <option key={i} value={i}>
                    {i}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="zona">Zona horaria</Label>
              <select id="zona" name="zona" defaultValue={tienda.zona} className={claseSelect}>
                {ZONAS.map((z) => (
                  <option key={z} value={z}>
                    {z.replace("_", " ")}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Tarjeta>

        <Tarjeta titulo="Pedidos e impuestos">
          <div className="grid gap-1.5 sm:max-w-48">
            <Label htmlFor="prefijo">Prefijo del número de pedido</Label>
            <Input id="prefijo" name="prefijo" defaultValue={tienda.prefijo} maxLength={10} className="h-10 bg-white font-mono text-base md:text-sm" />
            <p className="text-[13px] text-muted-foreground">Ej.: «#» da #1001.</p>
          </div>
          <label className="flex items-start gap-3">
            <Switch
              name="impuestosIncluidos"
              defaultChecked={tienda.impuestosIncluidos}
              onCheckedChange={() => setSucio(true)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-sm font-medium">Los precios incluyen impuestos</span>
              <span className="block text-[13px] text-muted-foreground">En España lo habitual es mostrar el precio con IVA.</span>
            </span>
          </label>
        </Tarjeta>

        <Tarjeta
          titulo="Tienda externa"
          descripcion="Webs desde las que el navegador puede llamar a la API con la clave de lectura (CORS). Una por línea."
        >
          <div className="grid gap-1.5">
            <Label htmlFor="origenes">Orígenes permitidos</Label>
            <Textarea
              id="origenes"
              name="origenes"
              rows={3}
              defaultValue={tienda.origenes.join("\n")}
              placeholder={"https://mitienda.com\nhttp://localhost:3000"}
              spellCheck={false}
              className="bg-white font-mono text-base md:text-sm"
            />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="dominio">Dominio de la tienda (informativo)</Label>
            <Input id="dominio" name="dominio" defaultValue={tienda.dominio} placeholder="mitienda.com" className="h-10 bg-white text-base md:text-sm" />
          </div>
        </Tarjeta>
      </fieldset>

      {estado.error && (
        <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}
    </form>
  );
}

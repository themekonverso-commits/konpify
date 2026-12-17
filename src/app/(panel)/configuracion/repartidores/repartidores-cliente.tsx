"use client";

import { useActionState, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { activarRepartidor, guardarAjustesReparto, guardarPagoRepartidor, guardarRepartidor, type Estado } from "@/lib/reparto/acciones";
import { VEHICULOS } from "@/lib/reparto/estados";

const claseInput = "h-9 bg-white text-base md:text-sm";
const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

function Error({ estado }: { estado: Estado }) {
  if (!estado.error) return null;
  return (
    <p role="alert" className="text-[13px] font-medium text-rojo-texto">
      {estado.error}
    </p>
  );
}

type Datos = { id: string; nombre: string; telefono: string; email: string; vehiculo: string; activo: boolean };

/** Sin `repartidor`: formulario de alta. Con él: un «Editar» que despliega el mismo formulario. */
export function FormRepartidor({ repartidor }: { repartidor?: Datos }) {
  const ref = useRef<HTMLFormElement>(null);
  const [abierto, setAbierto] = useState(!repartidor);
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await guardarRepartidor(prev, form);
    if (r.ok) {
      toast.success(repartidor ? "Repartidor guardado" : "Repartidor añadido");
      if (repartidor) setAbierto(false);
      else ref.current?.reset();
    }
    return r;
  }, {});
  const p = repartidor ? `r-${repartidor.id}` : "r-nuevo";

  if (!abierto) {
    return (
      <button type="button" onClick={() => setAbierto(true)} className="mt-1.5 text-[13px] font-medium text-rojo-texto underline-offset-2 hover:underline">
        Editar
      </button>
    );
  }
  return (
    <form ref={ref} action={enviar} className={repartidor ? "mt-3 grid gap-3 rounded-lg border bg-muted/30 p-3" : "grid gap-3"}>
      {repartidor && <input type="hidden" name="id" value={repartidor.id} />}
      {repartidor && !repartidor.activo && <input type="hidden" name="activo" value="no" />}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="grid gap-1.5">
          <Label htmlFor={`${p}-nombre`}>Nombre</Label>
          <Input id={`${p}-nombre`} name="nombre" required maxLength={120} defaultValue={repartidor?.nombre} autoComplete="off" className={claseInput} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${p}-email`}>Email con el que entra en la app</Label>
          <Input id={`${p}-email`} name="email" type="email" required maxLength={254} defaultValue={repartidor?.email} autoComplete="off" spellCheck={false} className={claseInput} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${p}-telefono`}>Teléfono (opcional)</Label>
          <Input id={`${p}-telefono`} name="telefono" type="tel" inputMode="tel" maxLength={30} defaultValue={repartidor?.telefono} autoComplete="off" className={`${claseInput} cifras`} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor={`${p}-vehiculo`}>Vehículo</Label>
          <select id={`${p}-vehiculo`} name="vehiculo" defaultValue={repartidor?.vehiculo ?? "moto"} className={claseSelect}>
            {Object.entries(VEHICULOS).map(([v, t]) => (
              <option key={v} value={v}>
                {t}
              </option>
            ))}
          </select>
        </div>
      </div>
      {repartidor && <p className="text-[12px] text-muted-foreground">Si cambias el email, tendrá que volver a entrar en la app con el nuevo.</p>}
      <Error estado={estado} />
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={enviando}>
          {enviando ? "Guardando…" : repartidor ? "Guardar" : "Añadir repartidor"}
        </Button>
        {repartidor && (
          <Button type="button" size="sm" variant="outline" onClick={() => setAbierto(false)}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}

export function BotonActivar({ id, nombre, activo, enCurso }: { id: string; nombre: string; activo: boolean; enCurso: number }) {
  const [cambiando, empezar] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={cambiando}
      title={activo && enCurso > 0 ? "Tiene entregas en curso: quítaselas o reasígnalas antes" : undefined}
      onClick={() =>
        empezar(async () => {
          const r = await activarRepartidor(id, !activo);
          if (r.error) toast.error(r.error);
          else toast.success(activo ? `${nombre} desactivado: ya no puede usar la app` : `${nombre} activado`);
        })
      }
    >
      {cambiando ? "Guardando…" : activo ? "Desactivar" : "Activar"}
    </Button>
  );
}

type Ajustes = { listo: string; emisor: string; jwks: string; partes: string; salida: string; lat: string; lng: string };

/** Pago al repartidor por cada entrega hecha. */
export function FormPago({ pago }: { pago: string }) {
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await guardarPagoRepartidor(prev, form);
    if (r.ok) toast.success("Pago por entrega guardado");
    return r;
  }, {});
  return (
    <form action={enviar} className="grid gap-3 px-5 py-4">
      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1.5">
          <Label htmlFor="p-pago">Pago por entrega (€)</Label>
          <Input id="p-pago" name="pago" inputMode="decimal" defaultValue={pago} placeholder="2,99" className={`${claseInput} cifras w-32`} />
        </div>
        <Button type="submit" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar pago"}
        </Button>
      </div>
      <p className="text-[12px] text-muted-foreground">
        Lo que gana el repartidor por cada pedido entregado. Se guarda en cada entrega al hacerla: si lo cambias, lo ya ganado no cambia. Un «No entregado» no se paga. No afecta a lo que paga el cliente por el envío.
      </p>
      <Error estado={estado} />
    </form>
  );
}

export function FormAjustes({ ajustes }: { ajustes: Ajustes }) {
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await guardarAjustesReparto(prev, form);
    if (r.ok) toast.success("Ajustes de reparto guardados");
    return r;
  }, {});
  return (
    <form action={enviar} className="grid gap-5 px-5 py-4">
      <fieldset className="grid gap-2">
        <legend className="mb-1.5 text-sm font-medium">Marcar el pedido como «Listo»</legend>
        {[
          { v: "aceptar", t: "Cuando el repartidor acepta el pedido", d: "Lo normal si se asigna con el pedido ya preparado." },
          { v: "recoger", t: "Cuando el repartidor confirma que lo tiene en mano", d: "Si asignas antes de que el pedido esté hecho." },
        ].map((o) => (
          <label key={o.v} className="flex items-start gap-2.5 text-sm">
            <input type="radio" name="listo" value={o.v} defaultChecked={ajustes.listo === o.v} className="mt-0.5 size-4 accent-[var(--primary)]" />
            <span>
              {o.t}
              <span className="block text-[13px] text-muted-foreground">{o.d}</span>
            </span>
          </label>
        ))}
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-sm font-medium">Punto de salida de las rutas</legend>
        <div className="grid gap-3 sm:grid-cols-[1fr_130px_130px]">
          <div className="grid gap-1.5">
            <Label htmlFor="a-salida">Nombre</Label>
            <Input id="a-salida" name="salida" maxLength={200} defaultValue={ajustes.salida} placeholder="Cocina de San Pablo" className={claseInput} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="a-lat">Latitud</Label>
            <Input id="a-lat" name="lat" inputMode="decimal" defaultValue={ajustes.lat} placeholder="37,4005" className={`${claseInput} cifras`} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="a-lng">Longitud</Label>
            <Input id="a-lng" name="lng" inputMode="decimal" defaultValue={ajustes.lng} placeholder="-5,9605" className={`${claseInput} cifras`} />
          </div>
        </div>
        <p className="text-[12px] text-muted-foreground">Se usa para ordenar la ruta cuando el móvil del repartidor no da su posición.</p>
      </fieldset>

      <fieldset className="grid gap-3">
        <legend className="mb-1.5 text-sm font-medium">Cuentas de la app de reparto (Clerk)</legend>
        <div className="grid gap-1.5">
          <Label htmlFor="a-emisor">Emisor</Label>
          <Input id="a-emisor" name="emisor" maxLength={200} defaultValue={ajustes.emisor} placeholder="https://algo.clerk.accounts.dev" spellCheck={false} autoComplete="off" className={`${claseInput} font-mono text-[13px]`} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="a-jwks">Dirección del JWKS</Label>
          <Input id="a-jwks" name="jwks" maxLength={300} defaultValue={ajustes.jwks} placeholder="https://algo.clerk.accounts.dev/.well-known/jwks.json" spellCheck={false} autoComplete="off" className={`${claseInput} font-mono text-[13px]`} />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="a-partes">Direcciones de la app (una por línea)</Label>
          <Textarea id="a-partes" name="partes" rows={3} defaultValue={ajustes.partes} placeholder={"https://reparto.mitienda.es"} spellCheck={false} className="bg-white font-mono text-[13px]" />
        </div>
        <p className="text-[12px] text-muted-foreground">Sin estos datos la app no puede entrar: Konpify comprueba con ellos la sesión de cada repartidor.</p>
      </fieldset>

      <Error estado={estado} />
      <div>
        <Button type="submit" size="sm" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar ajustes"}
        </Button>
      </div>
    </form>
  );
}

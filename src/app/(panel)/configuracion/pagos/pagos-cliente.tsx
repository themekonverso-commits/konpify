"use client";

import { useActionState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { conectarStripe, desconectarStripe, resolverCheckout, type EstadoPagos } from "@/lib/pagos/acciones";

const PERMISOS = [
  ["Checkout Sessions", "Escritura"],
  ["Coupons", "Escritura"],
  ["Webhook Endpoints", "Escritura"],
  ["PaymentIntents", "Lectura"],
] as const;

export function FormularioStripe({ conectado, conUrl }: { conectado: boolean; conUrl: boolean }) {
  const [estado, accion, enviando] = useActionState<EstadoPagos, FormData>(async (prev, form) => {
    const r = await conectarStripe(prev, form);
    if (r.ok) toast.success(r.ok);
    return r;
  }, {});

  return (
    <form action={accion} className="mt-5 grid gap-4 border-t pt-5">
      <div className="grid gap-1.5">
        <Label htmlFor="clave">{conectado ? "Cambiar la clave" : "Clave de Stripe"}</Label>
        <div className="flex flex-wrap gap-2">
          <Input
            id="clave"
            name="clave"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder="rk_test_…"
            className="h-9 min-w-[260px] flex-1 bg-white font-mono text-base md:text-sm"
          />
          <Button type="submit" disabled={enviando}>
            {enviando ? "Conectando…" : conectado ? "Cambiar clave" : "Conectar Stripe"}
          </Button>
        </div>
        <p className="text-[12px] text-muted-foreground">
          Se guarda cifrada y no se vuelve a mostrar. Empieza con una clave de <strong className="font-medium">prueba</strong> (<code className="font-mono">_test_</code>) para probar sin cobrar de verdad.
        </p>
      </div>
      {estado.error && (
        <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}
      {estado.aviso && <p className="rounded-lg bg-muted px-3.5 py-2.5 text-[13px]">{estado.aviso}</p>}
      <details className="rounded-lg border px-3.5 py-2.5 text-[13px]">
        <summary className="cursor-pointer font-medium">Cómo crear la clave restringida (recomendado)</summary>
        <ol className="mt-2 grid list-decimal gap-1 pl-5 text-muted-foreground">
          <li>En Stripe: Desarrolladores › Claves de API › Crear clave restringida.</li>
          <li>Ponle de nombre «Konpify» y da solo estos permisos:</li>
        </ol>
        <ul className="mt-1.5 grid gap-0.5 pl-10 text-muted-foreground">
          {PERMISOS.map(([r, p]) => (
            <li key={r}>
              {r}: <strong className="font-medium text-foreground">{p}</strong>
            </li>
          ))}
        </ul>
        <p className="mt-2 text-muted-foreground">
          {conUrl
            ? "Konpify crea el webhook en tu cuenta de Stripe automáticamente al conectar."
            : "En local Stripe no puede avisar a tu ordenador: los pedidos se crean al consultar el checkout."}
        </p>
      </details>
    </form>
  );
}

export function BotonDesconectar() {
  return (
    <ConfirmarEliminacion
      titulo="¿Desconectar Stripe?"
      descripcion="Tu tienda no podrá crear checkouts hasta que vuelvas a conectar una clave. Se borra el webhook de Konpify en tu cuenta de Stripe. Los pedidos ya creados no cambian."
      textoBoton="Desconectar"
      accion={desconectarStripe}
    />
  );
}

export function BotonResolver({ id }: { id: string }) {
  const [trabajando, empezar] = useTransition();
  return (
    <Button
      type="button"
      size="sm"
      variant="outline"
      disabled={trabajando}
      onClick={() =>
        empezar(async () => {
          const r = await resolverCheckout(id);
          if (r.error) toast.error(r.error);
          else toast.success("Marcado como resuelto");
        })
      }
    >
      Marcar resuelto
    </Button>
  );
}

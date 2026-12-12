"use client";

import { useActionState, useState, useTransition, type ReactNode } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  cambiarEstadoEntrega,
  cancelarPedido,
  comentarPedido,
  guardarNotasPedido,
  marcarPagado,
  prepararPedido,
  reembolsarPedido,
  type Estado,
} from "@/lib/pedidos/acciones";
import { MOTIVOS_CANCELACION } from "@/lib/pedidos/estados";
import { avisarCambioPedidos } from "@/lib/avisos/contador-pedidos";

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";
const claseInput = "h-9 bg-white text-base md:text-sm";

function MensajeError({ estado }: { estado: Estado }) {
  if (!estado.error) return null;
  return (
    <p role="alert" className="text-[13px] font-medium text-rojo-texto">
      {estado.error}
    </p>
  );
}

/** Diálogo con un formulario; se cierra y avisa al terminar bien. */
function DialogoAccion({
  boton,
  variante = "outline",
  titulo,
  descripcion,
  textoConfirmar,
  peligro = false,
  accion,
  mensaje,
  children,
}: {
  boton: string;
  variante?: "outline" | "default";
  titulo: string;
  descripcion: string;
  textoConfirmar: string;
  peligro?: boolean;
  accion: (prev: Estado, form: FormData) => Promise<Estado>;
  mensaje: string;
  children: ReactNode;
}) {
  const [abierto, setAbierto] = useState(false);
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await accion(prev, form);
    if (r.ok) {
      avisarCambioPedidos();
      toast.success(mensaje);
      setAbierto(false);
    }
    return r;
  }, {});
  return (
    <Dialog open={abierto} onOpenChange={setAbierto}>
      <DialogTrigger asChild>
        <Button type="button" variant={variante}>
          {boton}
        </Button>
      </DialogTrigger>
      <DialogContent>
        <form action={enviar} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{titulo}</DialogTitle>
            <DialogDescription>{descripcion}</DialogDescription>
          </DialogHeader>
          {children}
          <MensajeError estado={estado} />
          <DialogFooter>
            <Button type="submit" disabled={enviando} className={peligro ? "bg-destructive text-white hover:bg-destructive/90" : undefined}>
              {enviando ? "Guardando…" : textoConfirmar}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function AccionesPedido({
  id,
  pendientePago,
  puedePreparar,
  puedeCancelar,
  disponibleReembolso,
  quedanSinPreparar,
  disponibleTexto,
}: {
  id: string;
  pendientePago: boolean;
  puedePreparar: boolean;
  puedeCancelar: boolean;
  disponibleReembolso: number;
  quedanSinPreparar: boolean;
  disponibleTexto: string;
}) {
  const [pagando, empezarPago] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {puedeCancelar && (
        <DialogoAccion
          boton="Cancelar pedido"
          titulo="Cancelar pedido"
          descripcion="El pedido queda cerrado. Un pedido ya preparado no se cancela: reembólsalo."
          textoConfirmar="Cancelar pedido"
          peligro
          accion={cancelarPedido.bind(null, id)}
          mensaje="Pedido cancelado"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="motivo">Motivo</Label>
            <select id="motivo" name="motivo" defaultValue="customer" className={claseSelect}>
              {Object.entries(MOTIVOS_CANCELACION).map(([k, t]) => (
                <option key={k} value={k}>
                  {t}
                </option>
              ))}
            </select>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <Checkbox name="reponer" defaultChecked /> Reponer los artículos en el inventario
          </label>
          {disponibleReembolso > 0 && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="reembolsar" defaultChecked /> Reembolsar lo cobrado ({disponibleTexto}, manual)
            </label>
          )}
        </DialogoAccion>
      )}
      {disponibleReembolso > 0 && (
        <DialogoAccion
          boton="Reembolsar"
          titulo="Reembolso"
          descripcion={`Sin pasarela, el reembolso se registra como manual: devuelve tú el dinero por el mismo medio. Máximo ${disponibleTexto}.`}
          textoConfirmar="Reembolsar"
          accion={reembolsarPedido.bind(null, id)}
          mensaje="Reembolso registrado"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="importe">Importe</Label>
            <Input id="importe" name="importe" inputMode="decimal" placeholder="0,00" className={`${claseInput} cifras`} />
          </div>
          {quedanSinPreparar && (
            <label className="flex items-center gap-2 text-sm">
              <Checkbox name="reponer" /> Reponer en el inventario los artículos sin preparar
            </label>
          )}
          <div className="grid gap-1.5">
            <Label htmlFor="nota-reembolso">Motivo (solo lo ve el personal)</Label>
            <Input id="nota-reembolso" name="nota" maxLength={1000} className={claseInput} />
          </div>
        </DialogoAccion>
      )}
      {puedePreparar && (
        <DialogoAccion
          boton="Marcar como preparado"
          titulo="Preparar artículos"
          descripcion="Marca como preparados todos los artículos pendientes. El seguimiento es opcional."
          textoConfirmar="Marcar como preparado"
          accion={prepararPedido.bind(null, id)}
          mensaje="Pedido preparado"
        >
          <div className="grid gap-1.5">
            <Label htmlFor="empresa">Empresa de transporte</Label>
            <Input id="empresa" name="empresa" maxLength={120} placeholder="Correos, SEUR…" className={claseInput} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="numero">Número de seguimiento</Label>
            <Input id="numero" name="numero" maxLength={120} className={`${claseInput} font-mono`} />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="url">Enlace de seguimiento</Label>
            <Input id="url" name="url" type="url" maxLength={2048} placeholder="https://" className={claseInput} />
          </div>
        </DialogoAccion>
      )}
      {pendientePago && (
        <Button
          type="button"
          disabled={pagando}
          onClick={() =>
            empezarPago(async () => {
              const r = await marcarPagado(id);
              if (r.error) toast.error(r.error);
              else toast.success("Pago registrado");
            })
          }
        >
          {pagando ? "Registrando…" : "Marcar como pagado"}
        </Button>
      )}
    </div>
  );
}

type PasoEntrega = { clave: "received" | "preparing" | "ready" | "on_the_way" | "delivered"; texto: string; hora: string | null };

/**
 * Seguimiento de la entrega: lo que ve el cliente en la página de seguimiento de la tienda.
 * Un botón para el paso siguiente y un enlace para deshacer el último.
 */
export function EntregaPedido({ id, pasos, actual }: { id: string; pasos: PasoEntrega[]; actual: number }) {
  const [cambiando, empezar] = useTransition();
  const cambiar = (estado: string, mensaje: string) =>
    empezar(async () => {
      const r = await cambiarEstadoEntrega(id, estado);
      if (r.error) toast.error(r.error);
      else {
        avisarCambioPedidos();
        toast.success(mensaje);
      }
    });
  const siguiente = pasos[actual + 1];
  const anterior = actual > 0 ? pasos[actual - 1] : null;
  const BOTON: Record<string, string> = {
    preparing: "Empezar a preparar",
    ready: "Marcar como listo",
    on_the_way: "Salió a reparto",
    delivered: "Marcar como entregado",
  };
  return (
    <div className="grid gap-4">
      <ol className="grid gap-2.5">
        {pasos.map((p, i) => (
          <li key={p.clave} className="flex items-center gap-3 text-sm">
            <span
              aria-hidden
              className={`flex size-5 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold ${
                i <= actual ? "border-transparent bg-tinta text-white" : "border-border bg-white"
              }`}
            >
              {i <= actual ? "✓" : ""}
            </span>
            <span className={i <= actual ? "font-medium" : "text-muted-foreground"}>{p.texto}</span>
            {p.hora && <span className="cifras ml-auto text-[12px] text-muted-foreground">{p.hora}</span>}
            {i === actual && <span className="sr-only">(estado actual)</span>}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap items-center gap-3">
        {siguiente && siguiente.clave !== "received" && (
          <Button type="button" disabled={cambiando} onClick={() => cambiar(siguiente.clave, siguiente.texto)}>
            {cambiando ? "Guardando…" : BOTON[siguiente.clave]}
          </Button>
        )}
        {anterior && anterior.clave !== "received" && (
          <button
            type="button"
            disabled={cambiando}
            onClick={() => cambiar(anterior.clave, `Vuelto a «${anterior.texto}»`)}
            className="text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            Volver a «{anterior.texto}»
          </button>
        )}
      </div>
      <p className="text-[12px] text-muted-foreground">El cliente lo ve al momento en la página de seguimiento de la tienda.</p>
    </div>
  );
}

export function FormComentario({ id }: { id: string }) {
  const [clave, setClave] = useState(0);
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await comentarPedido(id, prev, form);
    if (r.ok) setClave((c) => c + 1);
    return r;
  }, {});
  return (
    <form action={enviar} className="grid gap-2" key={clave}>
      <Textarea name="texto" required maxLength={2000} placeholder="Deja un comentario…" aria-label="Comentario" className="bg-white text-base md:text-sm" />
      <MensajeError estado={estado} />
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={enviando}>
          {enviando ? "Publicando…" : "Publicar"}
        </Button>
      </div>
      <p className="text-[13px] text-muted-foreground">Solo lo ve el personal.</p>
    </form>
  );
}

export function FormNotas({ id, nota, etiquetas }: { id: string; nota: string; etiquetas: string[] }) {
  const [estado, enviar, enviando] = useActionState<Estado, FormData>(async (prev, form) => {
    const r = await guardarNotasPedido(id, prev, form);
    if (r.ok) toast.success("Nota guardada");
    return r;
  }, {});
  return (
    <form action={enviar} className="grid gap-3">
      <div className="grid gap-1.5">
        <Label htmlFor="nota">Nota</Label>
        <Textarea id="nota" name="nota" defaultValue={nota} maxLength={5000} className="bg-white text-base md:text-sm" />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="etiquetas">Etiquetas (separadas por comas)</Label>
        <Input id="etiquetas" name="etiquetas" defaultValue={etiquetas.join(", ")} className={claseInput} />
      </div>
      <MensajeError estado={estado} />
      <div>
        <Button type="submit" size="sm" variant="outline" disabled={enviando}>
          {enviando ? "Guardando…" : "Guardar"}
        </Button>
      </div>
    </form>
  );
}

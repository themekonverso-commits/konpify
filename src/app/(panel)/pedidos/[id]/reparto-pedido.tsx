"use client";

import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Pastilla } from "@/components/panel/pastilla";
import { Button } from "@/components/ui/button";
import { avisarCambioPedidos } from "@/lib/avisos/contador-pedidos";
import { asignarRepartidor, quitarRepartidor } from "@/lib/reparto/acciones";
import { ESTADO_REPARTO } from "@/lib/reparto/estados";

export type EntregaPanel = {
  estado: string;
  repartidorId: string;
  repartidor: string;
  telefono: string | null;
  viva: boolean;
  horas: { texto: string; hora: string }[];
  motivo: string | null;
  cobro: string | null;
};

const claseSelect =
  "h-9 min-w-0 flex-1 rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";

/** Quién lleva el pedido: asignar, cambiar o quitar, y cómo va la entrega. */
export function RepartoPedido({ id, entrega, repartidores }: { id: string; entrega: EntregaPanel | null; repartidores: { id: string; nombre: string; enCurso: number }[] }) {
  const viva = entrega?.viva ? entrega : null;
  const [elegido, setElegido] = useState(viva?.repartidorId ?? "");
  const [trabajando, empezar] = useTransition();
  const estado = entrega ? ESTADO_REPARTO[entrega.estado] : null;

  const asignar = () =>
    empezar(async () => {
      const r = await asignarRepartidor(id, elegido);
      if (r.error) return void toast.error(r.error);
      avisarCambioPedidos();
      toast.success(viva ? "Repartidor cambiado" : "Repartidor asignado: le llega el aviso a su app");
    });
  const quitar = () =>
    empezar(async () => {
      const r = await quitarRepartidor(id);
      if (r.error) return void toast.error(r.error);
      avisarCambioPedidos();
      setElegido("");
      toast.success("Repartidor quitado");
    });

  return (
    <div className="grid gap-3">
      {entrega ? (
        <div className="grid gap-2 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <span className={viva ? "font-medium" : "text-muted-foreground"}>{entrega.repartidor}</span>
            <Pastilla tono={estado?.tono}>{estado?.texto ?? entrega.estado}</Pastilla>
          </div>
          {viva && entrega.telefono && (
            <a href={`tel:${entrega.telefono.replace(/\s/g, "")}`} className="cifras w-fit text-[13px] text-rojo-texto underline-offset-2 hover:underline">
              {entrega.telefono}
            </a>
          )}
          {entrega.motivo && (
            <p role="status" className="rounded-lg bg-rojo-suave px-3 py-2 text-[13px] font-medium text-rojo-texto">
              {entrega.estado === "fallida" ? "No entregado: " : "Motivo: "}
              {entrega.motivo}
            </p>
          )}
          {entrega.cobro && <p className="text-[13px]">{entrega.cobro}</p>}
          {entrega.horas.length > 0 && (
            <dl className="grid gap-1 text-[13px]">
              {entrega.horas.map((h) => (
                <div key={h.texto} className="flex justify-between gap-3">
                  <dt className="text-muted-foreground">{h.texto}</dt>
                  <dd className="cifras">{h.hora}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">Sin repartidor.</p>
      )}

      {repartidores.length === 0 ? (
        <p className="text-[13px] text-muted-foreground">
          No hay repartidores activos. Añádelos en{" "}
          <a href="/configuracion/repartidores" className="font-medium text-rojo-texto underline-offset-2 hover:underline">
            Configuración › Repartidores
          </a>
          .
        </p>
      ) : (
        <div className="grid gap-2">
          <label htmlFor="repartidor" className="text-[13px] font-medium">
            {viva ? "Cambiar de repartidor" : entrega ? "Asignar a otro repartidor" : "Asignar repartidor"}
          </label>
          <div className="flex gap-2">
            <select id="repartidor" value={elegido} onChange={(e) => setElegido(e.target.value)} className={claseSelect}>
              <option value="">Elige…</option>
              {repartidores.map((r) => (
                <option key={r.id} value={r.id}>
                  {r.nombre}
                  {r.enCurso > 0 ? ` · ${r.enCurso} en curso` : ""}
                </option>
              ))}
            </select>
            <Button type="button" disabled={trabajando || !elegido || elegido === viva?.repartidorId} onClick={asignar}>
              {trabajando ? "Guardando…" : viva ? "Cambiar" : "Asignar"}
            </Button>
          </div>
          {viva && (
            <button type="button" disabled={trabajando} onClick={quitar} className="w-fit text-[13px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
              Quitar repartidor
            </button>
          )}
        </div>
      )}
      <p className="text-[12px] text-muted-foreground">Al aceptarlo, salir y entregarlo en su app, los pasos de Entrega cambian solos.</p>
    </div>
  );
}

"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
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
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Pastilla } from "@/components/panel/pastilla";
import { accionMasivaPedidos } from "@/lib/pedidos/acciones";
import { avisarCambioPedidos } from "@/lib/avisos/contador-pedidos";
import { ESTADO_PAGO, ESTADO_PREPARACION, METODO_PAGO, ORIGEN } from "@/lib/pedidos/estados";
import { asignarRepartidorVarios } from "@/lib/reparto/acciones";
import { ESTADO_REPARTO } from "@/lib/reparto/estados";
import { cn } from "@/lib/utils";

export type FilaPedido = {
  id: string;
  name: string;
  fecha: string;
  cliente: string | null;
  total: string;
  financial_status: string;
  payment_method: string | null;
  fulfillment_status: string;
  cancelado: boolean;
  archivado: boolean;
  source_name: string;
  articulos: number;
  repartidor: string | null;
  reparto: string | null;
  domicilio: boolean;
};

type Accion = Parameters<typeof accionMasivaPedidos>[1];

const MENSAJE: Record<Accion, (n: number) => string> = {
  preparar: (n) => `${n} ${n === 1 ? "pedido preparado" : "pedidos preparados"}`,
  archivar: (n) => `${n} ${n === 1 ? "pedido archivado" : "pedidos archivados"}`,
  desarchivar: (n) => `${n} ${n === 1 ? "pedido desarchivado" : "pedidos desarchivados"}`,
  etiquetar: (n) => `Etiqueta añadida a ${n} ${n === 1 ? "pedido" : "pedidos"}`,
  desetiquetar: (n) => `Etiqueta quitada de ${n} ${n === 1 ? "pedido" : "pedidos"}`,
  eliminar: (n) => `${n} ${n === 1 ? "pedido eliminado" : "pedidos eliminados"}`,
};

export function TablaPedidos({ filas, esDueno = false, repartidores = [] }: { filas: FilaPedido[]; esDueno?: boolean; repartidores?: { id: string; nombre: string }[] }) {
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [repartidor, setRepartidor] = useState("");
  const [etiqueta, setEtiqueta] = useState("");
  const [trabajando, empezar] = useTransition();
  const todos = filas.length > 0 && elegidos.length === filas.length;
  const hayArchivados = filas.some((f) => elegidos.includes(f.id) && f.archivado);
  // como en Shopify: solo se eliminan pedidos cancelados o archivados
  const borrables = filas.filter((f) => elegidos.includes(f.id) && (f.cancelado || f.archivado));
  const pagados = borrables.filter((f) => !f.cancelado && ["paid", "partially_paid", "partially_refunded"].includes(f.financial_status));

  const aplicar = (accion: Accion) =>
    empezar(async () => {
      const r = await accionMasivaPedidos(elegidos, accion, etiqueta);
      if (r.error) return void toast.error(r.error);
      avisarCambioPedidos();
      const n = r.n ?? 0;
      if (n === 0) toast.info(accion === "eliminar" ? "Solo se pueden eliminar pedidos cancelados o archivados." : "Ningún pedido seleccionado admitía esta acción.");
      else toast.success(MENSAJE[accion](n));
      setElegidos([]);
      setEtiqueta("");
    });

  const asignar = () =>
    empezar(async () => {
      const r = await asignarRepartidorVarios(elegidos, repartidor);
      if (r.error) return void toast.error(r.error);
      avisarCambioPedidos();
      const n = r.n ?? 0;
      const nombre = repartidores.find((x) => x.id === repartidor)?.nombre ?? "el repartidor";
      if (n === 0) toast.info("Ninguno se pudo asignar: solo pedidos a domicilio, sin cancelar ni entregar.");
      else toast.success(`${n} ${n === 1 ? "pedido asignado" : "pedidos asignados"} a ${nombre}${n < elegidos.length ? ` (${elegidos.length - n} no se podían)` : ""}`);
      setElegidos([]);
      setRepartidor("");
    });

  return (
    <>
      {elegidos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
          <span className="text-[13px] font-medium">
            {elegidos.length} {elegidos.length === 1 ? "seleccionado" : "seleccionados"}
          </span>
          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => aplicar("preparar")}>
              Marcar como preparados
            </Button>
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => aplicar(hayArchivados ? "desarchivar" : "archivar")}>
              {hayArchivados ? "Desarchivar" : "Archivar"}
            </Button>
            <span className="flex items-center gap-1">
              <Input
                value={etiqueta}
                onChange={(e) => setEtiqueta(e.target.value)}
                maxLength={40}
                placeholder="Etiqueta"
                aria-label="Etiqueta para los pedidos seleccionados"
                className="h-7 w-28 bg-white text-base md:text-[13px]"
              />
              <Button size="sm" variant="outline" disabled={trabajando || !etiqueta.trim()} onClick={() => aplicar("etiquetar")}>
                Añadir
              </Button>
              <Button size="sm" variant="outline" disabled={trabajando || !etiqueta.trim()} onClick={() => aplicar("desetiquetar")}>
                Quitar
              </Button>
            </span>
            {repartidores.length > 0 && (
              <span className="flex items-center gap-1">
                <select
                  value={repartidor}
                  onChange={(e) => setRepartidor(e.target.value)}
                  aria-label="Repartidor para los pedidos seleccionados"
                  className="h-7 max-w-[10rem] rounded-lg border border-input bg-white px-2 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[13px]"
                >
                  <option value="">Repartidor…</option>
                  {repartidores.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.nombre}
                    </option>
                  ))}
                </select>
                <Button size="sm" variant="outline" disabled={trabajando || !repartidor} onClick={asignar}>
                  Asignar repartidor
                </Button>
              </span>
            )}
            {esDueno && (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button size="sm" variant="destructive" disabled={trabajando || borrables.length === 0} title={borrables.length ? undefined : "Solo se pueden eliminar pedidos cancelados o archivados"}>
                    Eliminar
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>
                      ¿Eliminar {borrables.length === 1 ? `el pedido ${borrables[0].name}` : `${borrables.length} pedidos`}?
                    </AlertDialogTitle>
                    <AlertDialogDescription asChild>
                      <div className="space-y-2">
                        <p>
                          Se borran para siempre con sus artículos, cobros y cronología. No se puede deshacer. Las existencias y los usos de
                          descuentos no cambian.
                        </p>
                        {borrables.length < elegidos.length && (
                          <p>
                            {elegidos.length - borrables.length} de los seleccionados no se eliminarán: solo se pueden eliminar pedidos
                            cancelados o archivados.
                          </p>
                        )}
                        {pagados.length > 0 && (
                          <p className="font-medium text-foreground">
                            {pagados.length === 1 ? `${pagados[0].name} está pagado` : `${pagados.length} están pagados`}: el cobro sigue en
                            Stripe o en tu caja, pero Konpify dejará de tenerlo en sus cifras.
                          </p>
                        )}
                      </div>
                    </AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>Cancelar</AlertDialogCancel>
                    <AlertDialogAction className="bg-destructive text-white hover:bg-destructive/90" onClick={() => aplicar("eliminar")}>
                      Eliminar para siempre
                    </AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </div>
        </div>
      )}
      <table className="w-full min-w-[980px] text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="w-10 px-3 py-2.5">
              <Checkbox
                aria-label="Seleccionar todos"
                checked={todos ? true : elegidos.length ? "indeterminate" : false}
                onCheckedChange={(v) => setElegidos(v ? filas.map((f) => f.id) : [])}
              />
            </th>
            <th className="px-2 py-2.5 font-medium">Pedido</th>
            <th className="px-2 py-2.5 font-medium">Fecha</th>
            <th className="px-2 py-2.5 font-medium">Cliente</th>
            <th className="px-2 py-2.5 font-medium">Canal</th>
            <th className="px-2 py-2.5 text-right font-medium">Total</th>
            <th className="px-2 py-2.5 font-medium">Estado del pago</th>
            <th className="px-2 py-2.5 font-medium">Preparación</th>
            <th className="px-2 py-2.5 font-medium">Repartidor</th>
            <th className="px-2 py-2.5 pr-4 text-right font-medium">Artículos</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map((o) => {
            const pago = ESTADO_PAGO[o.financial_status];
            const prep = ESTADO_PREPARACION[o.fulfillment_status];
            return (
              <tr key={o.id} className={cn("hover:bg-muted/40", elegidos.includes(o.id) && "bg-rojo-suave/30", o.cancelado && "text-muted-foreground")}>
                <td className="px-3 py-2.5">
                  <Checkbox
                    aria-label={`Seleccionar ${o.name}`}
                    checked={elegidos.includes(o.id)}
                    onCheckedChange={(v) => setElegidos((x) => (v ? [...x, o.id] : x.filter((id) => id !== o.id)))}
                  />
                </td>
                <td className="px-2 py-2.5">
                  <Link href={`/pedidos/${o.id}`} className={cn("font-medium hover:underline", o.cancelado && "line-through")}>
                    {o.name}
                  </Link>
                  {o.archivado && <span className="ml-1.5 text-[12px] text-muted-foreground">Archivado</span>}
                </td>
                <td className="px-2 py-2.5 whitespace-nowrap text-muted-foreground">{o.fecha}</td>
                <td className="px-2 py-2.5">{o.cliente ?? "Sin cliente"}</td>
                <td className="px-2 py-2.5 text-muted-foreground">{ORIGEN[o.source_name] ?? o.source_name}</td>
                <td className="cifras px-2 py-2.5 text-right">{o.total}</td>
                <td className="px-2 py-2.5">
                  <Pastilla tono={pago?.tono}>{pago?.texto ?? o.financial_status}</Pastilla>
                  {o.payment_method && (
                    <span className="mt-0.5 block text-[12px] whitespace-nowrap text-muted-foreground">
                      {METODO_PAGO[o.payment_method] ?? o.payment_method}
                    </span>
                  )}
                </td>
                <td className="px-2 py-2.5">
                  {o.cancelado ? <Pastilla>Cancelado</Pastilla> : <Pastilla tono={prep?.tono}>{prep?.texto ?? o.fulfillment_status}</Pastilla>}
                </td>
                <td className="px-2 py-2.5">
                  {o.repartidor && o.reparto && o.reparto !== "cancelada" ? (
                    <>
                      <span className="block whitespace-nowrap">{o.repartidor}</span>
                      <Pastilla tono={ESTADO_REPARTO[o.reparto]?.tono} className="mt-0.5">
                        {ESTADO_REPARTO[o.reparto]?.texto ?? o.reparto}
                      </Pastilla>
                    </>
                  ) : (
                    <span className="text-muted-foreground">{o.domicilio && !o.cancelado ? "Sin repartidor" : "—"}</span>
                  )}
                </td>
                <td className="cifras px-2 py-2.5 pr-4 text-right">{o.articulos}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}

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
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Pastilla } from "@/components/panel/pastilla";
import { cambiarDescuentos } from "@/lib/descuentos/acciones";
import { ESTADOS, type EstadoDescuento } from "@/lib/descuentos/esquemas";
import { cn } from "@/lib/utils";

export type FilaTabla = {
  id: string;
  titulo: string;
  masCodigos: number;
  subtitulo: string | null;
  resumen: string;
  estado: EstadoDescuento;
  metodo: string;
  tipo: string;
  clase: string;
  usos: string;
  combina: string[];
  fechas: string;
};

const TONO = { active: "hecho", scheduled: "atencion", expired: "neutro" } as const;

export function TablaDescuentos({ filas }: { filas: FilaTabla[] }) {
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [borrar, setBorrar] = useState(false);
  const [trabajando, empezar] = useTransition();
  const todos = filas.length > 0 && elegidos.length === filas.length;

  const aplicar = (accion: "activar" | "desactivar" | "borrar") =>
    empezar(async () => {
      const r = await cambiarDescuentos(elegidos, accion);
      if (r.error) return void toast.error(r.error);
      const n = r.n ?? 0;
      const verbo = { activar: "activado", desactivar: "desactivado", borrar: "eliminado" }[accion];
      toast.success(n === 0 ? "Ningún descuento cambió." : `${n} ${n === 1 ? `descuento ${verbo}` : `descuentos ${verbo}s`}`);
      setElegidos([]);
      setBorrar(false);
    });

  return (
    <>
      {elegidos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
          <span className="text-[13px] font-medium">
            {elegidos.length} {elegidos.length === 1 ? "seleccionado" : "seleccionados"}
          </span>
          <span className="ml-auto flex gap-1">
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => aplicar("activar")}>
              Activar
            </Button>
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => aplicar("desactivar")}>
              Desactivar
            </Button>
            <Button size="sm" variant="outline" disabled={trabajando} onClick={() => setBorrar(true)}>
              Eliminar
            </Button>
          </span>
        </div>
      )}
      <table className="w-full min-w-[860px] text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="w-10 px-3 py-2.5">
              <Checkbox
                aria-label="Seleccionar todos"
                checked={todos ? true : elegidos.length ? "indeterminate" : false}
                onCheckedChange={(v) => setElegidos(v ? filas.map((f) => f.id) : [])}
              />
            </th>
            <th className="px-2 py-2.5 font-medium">Título</th>
            <th className="px-2 py-2.5 font-medium">Estado</th>
            <th className="px-2 py-2.5 font-medium">Método</th>
            <th className="px-2 py-2.5 font-medium">Tipo</th>
            <th className="px-2 py-2.5 font-medium">Se combina con</th>
            <th className="px-2 py-2.5 font-medium">Usos</th>
            <th className="px-2 py-2.5 pr-4 font-medium">Fechas</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map((d) => (
            <tr key={d.id} className={cn("hover:bg-muted/40", elegidos.includes(d.id) && "bg-rojo-suave/30")}>
              <td className="px-3 py-2.5 align-top">
                <Checkbox
                  aria-label={`Seleccionar ${d.titulo}`}
                  checked={elegidos.includes(d.id)}
                  onCheckedChange={(v) => setElegidos((x) => (v ? [...x, d.id] : x.filter((id) => id !== d.id)))}
                />
              </td>
              <td className="px-2 py-2.5">
                <Link href={`/descuentos/${d.id}`} className="font-medium hover:underline">
                  {d.titulo}
                </Link>
                {d.masCodigos > 0 && <span className="ml-1.5 text-[12px] text-muted-foreground">+{d.masCodigos} códigos</span>}
                {d.subtitulo && <span className="block text-[13px] text-muted-foreground">{d.subtitulo}</span>}
                <span className="block text-[13px] text-muted-foreground">{d.resumen}</span>
              </td>
              <td className="px-2 py-2.5 align-top">
                <Pastilla tono={TONO[d.estado]}>{ESTADOS[d.estado]}</Pastilla>
              </td>
              <td className="px-2 py-2.5 align-top text-muted-foreground">{d.metodo}</td>
              <td className="px-2 py-2.5 align-top">
                {d.tipo}
                <span className="block text-[12px] text-muted-foreground">{d.clase}</span>
              </td>
              <td className="px-2 py-2.5 align-top text-muted-foreground">{d.combina.length ? d.combina.join(", ") : "—"}</td>
              <td className="cifras px-2 py-2.5 align-top">{d.usos}</td>
              <td className="px-2 py-2.5 pr-4 align-top text-muted-foreground">{d.fechas}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <AlertDialog open={borrar} onOpenChange={setBorrar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar {elegidos.length === 1 ? "este descuento" : `${elegidos.length} descuentos`}?</AlertDialogTitle>
            <AlertDialogDescription>
              Sus códigos dejarán de funcionar. Los pedidos que ya los usaron conservan el descuento aplicado. No se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              onClick={(e) => {
                e.preventDefault();
                aplicar("borrar");
              }}
              disabled={trabajando}
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

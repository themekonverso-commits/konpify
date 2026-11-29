"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Pastilla } from "@/components/panel/pastilla";
import { etiquetarClientes } from "@/lib/clientes/acciones";
import { cn } from "@/lib/utils";

export type FilaCliente = {
  id: string;
  nombre: string;
  email: string | null;
  suscrito: boolean;
  ubicacion: string;
  pedidos: number;
  gastado: string;
  actualizado: string;
  etiquetas: string[];
};

export function TablaClientes({ filas }: { filas: FilaCliente[] }) {
  const [elegidos, setElegidos] = useState<string[]>([]);
  const [etiqueta, setEtiqueta] = useState("");
  const [trabajando, empezar] = useTransition();
  const todos = filas.length > 0 && elegidos.length === filas.length;

  const aplicar = (quitar: boolean) =>
    empezar(async () => {
      const r = await etiquetarClientes(elegidos, etiqueta, quitar);
      if (r.error) return void toast.error(r.error);
      const n = r.n ?? 0;
      toast.success(n === 0 ? "Ningún cliente cambió." : `Etiqueta ${quitar ? "quitada de" : "añadida a"} ${n} ${n === 1 ? "cliente" : "clientes"}`);
      setElegidos([]);
      setEtiqueta("");
    });

  return (
    <>
      {elegidos.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-3 py-2">
          <span className="text-[13px] font-medium">
            {elegidos.length} {elegidos.length === 1 ? "seleccionado" : "seleccionados"}
          </span>
          <span className="ml-auto flex items-center gap-1">
            <Input
              value={etiqueta}
              onChange={(e) => setEtiqueta(e.target.value)}
              maxLength={40}
              placeholder="Etiqueta"
              aria-label="Etiqueta para los clientes seleccionados"
              className="h-7 w-28 bg-white text-base md:text-[13px]"
            />
            <Button size="sm" variant="outline" disabled={trabajando || !etiqueta.trim()} onClick={() => aplicar(false)}>
              Añadir etiqueta
            </Button>
            <Button size="sm" variant="outline" disabled={trabajando || !etiqueta.trim()} onClick={() => aplicar(true)}>
              Quitar
            </Button>
          </span>
        </div>
      )}
      <table className="w-full min-w-[760px] text-sm">
        <thead className="text-left text-[13px] text-muted-foreground">
          <tr className="border-b">
            <th className="w-10 px-3 py-2.5">
              <Checkbox
                aria-label="Seleccionar todos"
                checked={todos ? true : elegidos.length ? "indeterminate" : false}
                onCheckedChange={(v) => setElegidos(v ? filas.map((f) => f.id) : [])}
              />
            </th>
            <th className="px-2 py-2.5 font-medium">Nombre del cliente</th>
            <th className="px-2 py-2.5 font-medium">Suscripción por email</th>
            <th className="px-2 py-2.5 font-medium">Ubicación</th>
            <th className="px-2 py-2.5 font-medium">Pedidos</th>
            <th className="px-2 py-2.5 font-medium">Importe gastado</th>
            <th className="px-2 py-2.5 pr-4 font-medium">Actualizado</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {filas.map((c) => (
            <tr key={c.id} className={cn("hover:bg-muted/40", elegidos.includes(c.id) && "bg-rojo-suave/30")}>
              <td className="px-3 py-2.5">
                <Checkbox
                  aria-label={`Seleccionar ${c.nombre}`}
                  checked={elegidos.includes(c.id)}
                  onCheckedChange={(v) => setElegidos((x) => (v ? [...x, c.id] : x.filter((id) => id !== c.id)))}
                />
              </td>
              <td className="px-2 py-2.5">
                <Link href={`/clientes/${c.id}`} className="font-medium hover:underline">
                  {c.nombre}
                </Link>
                {c.email && c.email !== c.nombre && <span className="block text-[13px] text-muted-foreground">{c.email}</span>}
                {c.etiquetas.length > 0 && <span className="block text-[12px] text-muted-foreground">{c.etiquetas.join(", ")}</span>}
              </td>
              <td className="px-2 py-2.5">{c.suscrito ? <Pastilla tono="hecho">Suscrito</Pastilla> : <Pastilla>No suscrito</Pastilla>}</td>
              <td className="px-2 py-2.5 text-muted-foreground">{c.ubicacion}</td>
              <td className="cifras px-2 py-2.5">{c.pedidos}</td>
              <td className="cifras px-2 py-2.5">{c.gastado}</td>
              <td className="px-2 py-2.5 pr-4 text-muted-foreground">{c.actualizado}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

"use client";

import { ChevronDownIcon } from "lucide-react";
import { useRouter } from "next/navigation";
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
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { eliminarInforme, guardarInforme, renombrarInforme } from "@/lib/informes/acciones";
import type { EstadoInforme } from "@/lib/informes/vista";

export type InformeAbierto = { clave: string | null; nombre: string; descripcion: string; tipo: "nuevo" | "predefinido" | "propio" };

/**
 * Guardar el informe. Un predefinido o uno nuevo se guarda «como» uno propio (copia del equipo);
 * uno propio se guarda encima, se renombra o se elimina.
 */
export function AccionesInforme({ informe, estado, cambios, alGuardar }: { informe: InformeAbierto; estado: EstadoInforme; cambios: boolean; alGuardar: () => void }) {
  const router = useRouter();
  const [pendiente, iniciar] = useTransition();
  const [dialogo, setDialogo] = useState<null | "como" | "renombrar">(null);
  const [borrar, setBorrar] = useState(false);
  const [nombre, setNombre] = useState("");

  const abrir = (tipo: "como" | "renombrar") => {
    setNombre(tipo === "renombrar" ? informe.nombre : informe.tipo === "predefinido" ? `${informe.nombre} (copia)` : "");
    setDialogo(tipo);
  };

  const guardarEncima = () =>
    iniciar(async () => {
      const r = await guardarInforme({ id: informe.clave!, nombre: informe.nombre, descripcion: informe.descripcion, estado });
      if (!r.ok) return void toast.error(r.error);
      toast.success("Informe guardado.");
      alGuardar();
    });

  const confirmar = () =>
    iniciar(async () => {
      if (dialogo === "renombrar") {
        const r = await renombrarInforme(informe.clave!, nombre);
        if (!r.ok) return void toast.error(r.error);
        toast.success("Nombre cambiado.");
        setDialogo(null);
        return;
      }
      const r = await guardarInforme({ nombre, descripcion: informe.tipo === "predefinido" ? informe.descripcion : "", estado });
      if (!r.ok || !r.id) return void toast.error(r.ok ? "No se pudo guardar." : r.error);
      toast.success("Informe guardado en «Personalizados».");
      setDialogo(null);
      router.push(`/estadisticas/informes/${r.id}`);
    });

  return (
    <>
      {informe.tipo === "propio" ? (
        <div className="flex">
          <Button size="sm" onClick={guardarEncima} disabled={!cambios || pendiente} className="rounded-r-none">
            {cambios ? "Guardar" : "Guardado"}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button size="sm" className="rounded-l-none border-l border-white/30 px-2" aria-label="Más acciones del informe" disabled={pendiente}>
                <ChevronDownIcon aria-hidden />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => abrir("como")}>Guardar como…</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => abrir("renombrar")}>Cambiar nombre</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => setBorrar(true)}>
                Eliminar informe
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      ) : (
        <Button size="sm" onClick={() => abrir("como")} disabled={pendiente}>
          {informe.tipo === "nuevo" ? "Guardar informe" : "Guardar como…"}
        </Button>
      )}

      <Dialog open={dialogo !== null} onOpenChange={(a) => !a && setDialogo(null)}>
        <DialogContent>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              confirmar();
            }}
            className="grid gap-4"
          >
            <DialogHeader>
              <DialogTitle>{dialogo === "renombrar" ? "Cambiar nombre" : "Guardar informe"}</DialogTitle>
              <DialogDescription>
                {dialogo === "renombrar" ? "El nombre lo ve todo tu equipo." : "Se guarda para todo tu equipo en «Personalizados», con las fechas, filtros y gráfica de ahora."}
              </DialogDescription>
            </DialogHeader>
            <label className="grid gap-1.5 text-sm font-medium">
              Nombre
              <input autoFocus required maxLength={120} value={nombre} onChange={(e) => setNombre(e.target.value)} className="h-10 rounded-lg border px-3 font-normal" />
            </label>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setDialogo(null)}>
                Cancelar
              </Button>
              <Button type="submit" disabled={pendiente || !nombre.trim()}>
                {dialogo === "renombrar" ? "Cambiar" : "Guardar"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={borrar} onOpenChange={setBorrar}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{informe.nombre}»?</AlertDialogTitle>
            <AlertDialogDescription>Desaparece para todo el equipo. Los datos de la tienda no se tocan.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() =>
                iniciar(async () => {
                  const r = await eliminarInforme(informe.clave!);
                  if (!r.ok) return void toast.error(r.error);
                  toast.success("Informe eliminado.");
                  router.push("/estadisticas/informes");
                })
              }
            >
              Eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

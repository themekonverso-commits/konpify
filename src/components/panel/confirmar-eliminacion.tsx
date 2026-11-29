"use client";

import { Trash2Icon } from "lucide-react";
import { useTransition } from "react";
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

/** Botón «Eliminar» con confirmación. `accion` devuelve { error } o redirige. */
export function ConfirmarEliminacion({
  titulo,
  descripcion,
  textoBoton = "Eliminar",
  accion,
}: {
  titulo: string;
  descripcion: string;
  textoBoton?: string;
  accion: () => Promise<{ error?: string } | void>;
}) {
  const [trabajando, empezar] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button type="button" variant="destructive" disabled={trabajando}>
          <Trash2Icon aria-hidden /> {trabajando ? "Eliminando…" : textoBoton}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{titulo}</AlertDialogTitle>
          <AlertDialogDescription>{descripcion}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() =>
              empezar(async () => {
                const r = await accion();
                if (r && r.error) toast.error(r.error);
              })
            }
          >
            {textoBoton}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

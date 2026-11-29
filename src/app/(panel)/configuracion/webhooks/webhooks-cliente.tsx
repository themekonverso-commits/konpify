"use client";

import { CheckIcon, CopyIcon, TriangleAlertIcon } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ConfirmarEliminacion } from "@/components/panel/confirmar-eliminacion";
import { cambiarWebhook, crearWebhook, eliminarWebhook, type EstadoWebhook } from "@/lib/webhooks/acciones";
import { TEMAS_WEBHOOK } from "@/lib/webhooks/temas";

export function DialogoNuevoWebhook() {
  const [abierto, setAbierto] = useState(false);
  const [intento, setIntento] = useState(0);
  return (
    <Dialog
      open={abierto}
      onOpenChange={(v) => {
        setAbierto(v);
        if (!v) setIntento((n) => n + 1);
      }}
    >
      <DialogTrigger asChild>
        <Button>Crear webhook</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <Formulario key={intento} alCerrar={() => setAbierto(false)} />
      </DialogContent>
    </Dialog>
  );
}

function Formulario({ alCerrar }: { alCerrar: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoWebhook, FormData>(crearWebhook, {});
  const [copiado, setCopiado] = useState(false);

  if (estado.secreto) {
    return (
      <>
        <DialogHeader>
          <DialogTitle>Copia el secreto de firma</DialogTitle>
          <DialogDescription>Tu tienda lo usa para comprobar que el aviso viene de Konpify. No se volverá a mostrar.</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-lg bg-rojo-suave px-3.5 py-3 text-[13px] text-rojo-texto">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          Guárdalo como variable de entorno de tu tienda (KONPIFY_WEBHOOK_SECRET). No lo subas a GitHub.
        </div>
        <div className="flex gap-2">
          <Input readOnly value={estado.secreto} aria-label="Secreto de firma" className="h-10 bg-white font-mono text-[13px]" onFocus={(e) => e.target.select()} />
          <Button
            type="button"
            variant="outline"
            className="h-10"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(estado.secreto!);
                setCopiado(true);
              } catch {
                toast.error("No se pudo copiar. Selecciónalo y cópialo a mano.");
              }
            }}
          >
            {copiado ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
            {copiado ? "Copiado" : "Copiar"}
          </Button>
        </div>
        <DialogFooter>
          <Button type="button" onClick={alCerrar}>
            Ya lo he guardado
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form action={accion} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Crear webhook</DialogTitle>
        <DialogDescription>Konpify enviará un POST firmado a esta dirección con cada cambio elegido.</DialogDescription>
      </DialogHeader>
      <div className="grid gap-1.5">
        <Label htmlFor="url">URL</Label>
        <Input id="url" name="url" type="url" required placeholder="https://mitienda.com/api/konpify" className="h-10 bg-white text-base md:text-sm" />
      </div>
      <fieldset className="grid gap-2">
        <legend className="mb-1 text-sm font-medium">Temas</legend>
        <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
          {TEMAS_WEBHOOK.map((t) => (
            <label key={t} className="flex items-center gap-2 font-mono text-[13px]">
              <input type="checkbox" name="temas" value={t} defaultChecked={t.startsWith("products/") || t.startsWith("collections/")} className="size-4 accent-[var(--primary)]" />
              {t}
            </label>
          ))}
        </div>
      </fieldset>
      {estado.error && (
        <p role="alert" className="text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}
      <DialogFooter>
        <Button type="submit" disabled={enviando}>
          {enviando ? "Creando…" : "Crear webhook"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function AccionesWebhook({ id, activo, url }: { id: string; activo: boolean; url: string }) {
  const [trabajando, empezar] = useTransition();
  return (
    <div className="flex gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={trabajando}
        onClick={() =>
          empezar(async () => {
            const r = await cambiarWebhook(id, !activo);
            if (r.error) toast.error(r.error);
          })
        }
      >
        {activo ? "Desactivar" : "Activar"}
      </Button>
      <ConfirmarEliminacion titulo="¿Eliminar este webhook?" descripcion={`Se dejará de avisar a ${url}. No se puede deshacer.`} accion={() => eliminarWebhook(id)} />
    </div>
  );
}

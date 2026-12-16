"use client";

import { CheckIcon, CopyIcon, TriangleAlertIcon } from "lucide-react";
import { useActionState, useState, useTransition } from "react";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { crearClave, revocarClave, type EstadoClave } from "@/lib/tiendas-acciones";

export function DialogoNuevaClave() {
  const [abierto, setAbierto] = useState(false);
  // Al cerrar, el formulario se vuelve a montar: la clave mostrada desaparece de la memoria.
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
        <Button>Crear clave</Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-lg">
        <FormClave key={intento} alCerrar={() => setAbierto(false)} />
      </DialogContent>
    </Dialog>
  );
}

function FormClave({ alCerrar }: { alCerrar: () => void }) {
  const [estado, accion, enviando] = useActionState<EstadoClave, FormData>(crearClave, {});
  const [copiada, setCopiada] = useState(false);

  if (estado.claveNueva) {
    const { clave, nombre, tipo } = estado.claveNueva;
    const esMcp = tipo === "mcp_read" || tipo === "mcp_write";
    const esVisitas = tipo === "public";
    const comando = `claude mcp add --transport http konpify ${typeof window === "undefined" ? "" : window.location.origin}/api/mcp --header "Authorization: Bearer ${clave}"`;
    return (
      <>
        <DialogHeader>
          <DialogTitle>Copia tu clave ahora</DialogTitle>
          <DialogDescription>«{nombre}». Por seguridad no la guardamos: no se volverá a mostrar.</DialogDescription>
        </DialogHeader>
        <div className="flex items-start gap-2 rounded-lg bg-rojo-suave px-3.5 py-3 text-[13px] text-rojo-texto">
          <TriangleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
          {esVisitas
            ? "Esta sí puede ir en el código de tu web: solo sirve para contar visitas y solo desde tus orígenes permitidos (Configuración › General). Mándala únicamente si el visitante acepta la medición."
            : esMcp
            ? "Úsala solo en tu ordenador. Actúa en tu nombre: no la subas a GitHub ni la pegues en un chat."
            : "Pégala en las variables de entorno de tu tienda (por ejemplo, en Vercel). No la subas a GitHub ni la compartas por chat."}
        </div>
        <div className="flex gap-2">
          <Input readOnly value={clave} aria-label="Clave de API" className="h-10 bg-white font-mono text-[13px]" onFocus={(e) => e.target.select()} />
          <Button
            type="button"
            variant="outline"
            className="h-10"
            onClick={async () => {
              try {
                await navigator.clipboard.writeText(clave);
                setCopiada(true);
                toast.success("Clave copiada");
              } catch {
                toast.error("No se pudo copiar. Selecciónala y cópiala a mano.");
              }
            }}
          >
            {copiada ? <CheckIcon aria-hidden /> : <CopyIcon aria-hidden />}
            {copiada ? "Copiada" : "Copiar"}
          </Button>
        </div>
        {esMcp && (
          <div className="grid gap-1.5">
            <p className="text-[13px] text-muted-foreground">Para conectarla a Claude Code, ejecuta en tu terminal:</p>
            <Input readOnly value={comando} aria-label="Comando para conectar Claude Code" className="h-10 bg-white font-mono text-[12px]" onFocus={(e) => e.target.select()} />
          </div>
        )}
        <DialogFooter>
          <Button type="button" onClick={alCerrar}>
            Ya la he guardado
          </Button>
        </DialogFooter>
      </>
    );
  }

  return (
    <form action={accion} className="grid gap-5">
      <DialogHeader>
        <DialogTitle>Crear clave de API</DialogTitle>
        <DialogDescription>Elige qué podrá hacer la clave.</DialogDescription>
      </DialogHeader>

      <RadioGroup name="tipo" defaultValue="read" className="grid gap-2">
        {[
          { v: "read", t: "Lectura", d: "Catálogo y metacampos publicados. En el servidor de tu tienda." },
          { v: "public", t: "Visitas", d: "Solo cuenta visitas para la Vista en tiempo real. Puede ir en el código de tu web; solo funciona desde tus orígenes permitidos." },
          { v: "server", t: "Servidor", d: "Crear checkouts y pedidos contra entrega, y leer pedidos. Solo en el servidor de la tienda." },
          { v: "server_reparto", t: "App de reparto", d: "Solo para la app de repartidores: ver y avanzar las entregas de cada repartidor. No crea pedidos ni cobra." },
          { v: "mcp_read", t: "Asistente · solo consultar", d: "Claude (MCP) puede ver productos, pedidos, clientes, descuentos y ventas. No cambia nada." },
          { v: "mcp_write", t: "Asistente · consultar y actuar", d: "Además puede crear descuentos, ajustar existencias o anotar pedidos. Lo delicado pide tu confirmación." },
        ].map((o) => (
          <Label
            key={o.v}
            htmlFor={`tipo-${o.v}`}
            className="flex cursor-pointer items-start gap-3 rounded-lg border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-rojo-suave/40"
          >
            <RadioGroupItem id={`tipo-${o.v}`} value={o.v} className="mt-0.5" />
            <span>
              <span className="block text-sm font-medium">{o.t}</span>
              <span className="block text-[13px] text-muted-foreground">{o.d}</span>
            </span>
          </Label>
        ))}
      </RadioGroup>

      <div className="grid gap-1.5">
        <Label htmlFor="nombre-clave">Nombre</Label>
        <Input id="nombre-clave" name="nombre" required maxLength={60} placeholder="Web en Vercel" className="h-10 bg-white text-base md:text-sm" />
      </div>

      {estado.error && (
        <p role="alert" className="text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <DialogFooter>
        <Button type="submit" disabled={enviando}>
          {enviando ? "Creando…" : "Crear clave"}
        </Button>
      </DialogFooter>
    </form>
  );
}

export function BotonRevocar({ id, nombre }: { id: string; nombre: string }) {
  const [revocando, empezar] = useTransition();
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="destructive" size="sm" disabled={revocando}>
          {revocando ? "Revocando…" : "Revocar"}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>¿Revocar «{nombre}»?</AlertDialogTitle>
          <AlertDialogDescription>
            La tienda que use esta clave dejará de funcionar al momento. No se puede deshacer: tendrás que crear otra clave.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction
            className="bg-destructive text-white hover:bg-destructive/90"
            onClick={() =>
              empezar(async () => {
                const r = await revocarClave(id);
                if (r.error) toast.error(r.error);
                else toast.success("Clave revocada");
              })
            }
          >
            Revocar clave
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

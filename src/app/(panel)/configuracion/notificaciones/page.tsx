import type { Metadata } from "next";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { AjustesNotificaciones } from "./ajustes";
import { SonidoTienda } from "./sonido-tienda";

export const metadata: Metadata = { title: "Notificaciones" };

export default function Notificaciones() {
  return (
    <Pagina
      titulo="Notificaciones"
      descripcion="Un sonido y un aviso cada vez que entra un pedido de tu tienda. El sonido es de la tienda; el volumen y los avisos se ajustan en cada ordenador."
    >
      <div className="grid gap-5">
        <Suspense fallback={<div className="h-40 animate-pulse rounded-xl bg-card shadow-xs" />}>
          <Sonido />
        </Suspense>
        <AjustesNotificaciones />
      </div>
    </Pagina>
  );
}

async function Sonido() {
  const tienda = await tiendaActiva();
  if (!tienda) return null;
  const [s] = await comoUsuario((tx) => tx<{ sha256: string; file_name: string; size_bytes: number; duration_ms: number | null; updated_at: Date }[]>`
    select sha256, file_name, size_bytes, duration_ms, updated_at from public.store_order_sounds where store_id = ${tienda.id}`);
  const subido = s
    ? new Intl.DateTimeFormat("es-ES", { dateStyle: "medium", timeStyle: "short", timeZone: tienda.timezone }).format(s.updated_at)
    : "";
  return (
    <SonidoTienda
      dueno={tienda.role === "owner"}
      sonido={s ? { huella: s.sha256, nombre: s.file_name, bytes: s.size_bytes, duracionMs: s.duration_ms, subido } : null}
    />
  );
}

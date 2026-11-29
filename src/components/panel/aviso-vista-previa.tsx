import { vistaPreviaActiva } from "@/lib/entorno";

export function AvisoVistaPrevia() {
  if (!vistaPreviaActiva()) return null;
  return (
    <div role="status" className="bg-primary px-4 py-1.5 text-center text-xs font-medium text-primary-foreground">
      Vista previa sin autenticación: Supabase no está configurado. Solo funciona en desarrollo.
    </div>
  );
}

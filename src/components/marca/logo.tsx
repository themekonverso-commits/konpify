import Image from "next/image";
import { cn } from "@/lib/utils";

/**
 * Icono de Konpify: bolsa roja con la K blanca, sin fondo. Se ve igual sobre la
 * barra negra y sobre fondos claros, así que no necesita placa.
 * Se regenera con scripts/marca/limpiar-logo.py.
 */
export function LogoKonpify({ className, tamano = 32 }: { className?: string; tamano?: number }) {
  return (
    <span className={cn("inline-flex shrink-0 items-center justify-center", className)} style={{ width: tamano, height: tamano }}>
      <Image src="/marca/konpify-icono-192.png" alt="" width={tamano} height={tamano} priority />
    </span>
  );
}

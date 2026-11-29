import { StoreIcon } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export function SinTienda({ texto = "Para usar esta sección necesitas una tienda." }: { texto?: string }) {
  return (
    <section className="flex flex-col items-center rounded-xl border bg-card px-6 py-12 text-center shadow-xs">
      <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
        <StoreIcon className="size-5" aria-hidden />
      </span>
      <h2 className="mt-3 text-base font-semibold">Crea tu primera tienda</h2>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{texto}</p>
      <Button asChild className="mt-5">
        <Link href="/tiendas/nueva">Crear tienda</Link>
      </Button>
    </section>
  );
}

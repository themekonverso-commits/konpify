import Link from "next/link";
import { LogoKonpify } from "@/components/marca/logo";
import { Button } from "@/components/ui/button";

export default function NoEncontrado() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-4 bg-sidebar px-4 text-center">
      <LogoKonpify tamano={48} />
      <p className="font-mono text-xs uppercase tracking-[0.1em] text-primary">Error 404</p>
      <h1 className="text-xl font-semibold text-white">Esta página no existe</h1>
      <Button asChild>
        <Link href="/">Volver al inicio</Link>
      </Button>
    </main>
  );
}

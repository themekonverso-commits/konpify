import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { LogoKonpify } from "@/components/marca/logo";
import { Button } from "@/components/ui/button";
import { configSupabase, vistaPreviaActiva } from "@/lib/entorno";
import { FormAcceso, FormAccesoEsqueleto } from "./form-acceso";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default function Acceso() {
  const sinSupabase = configSupabase() === null;
  const vistaPrevia = vistaPreviaActiva();

  return (
    <main className="flex min-h-dvh items-center justify-center bg-sidebar px-4 py-10">
      <div className="w-full max-w-[400px]">
        <div className="rounded-2xl bg-card p-6 shadow-xl shadow-black/40 md:p-8">
          <LogoKonpify tamano={44} className="ring-black/10" />
          <h1 className="mt-5 text-xl font-semibold tracking-tight">Inicia sesión</h1>
          <p className="mt-1 text-sm text-muted-foreground">Entra en el panel de Konpify.</p>

          {sinSupabase && (
            <div role="status" className="mt-5 rounded-lg bg-rojo-suave px-3.5 py-3 text-[13px] text-rojo-texto">
              Supabase todavía no está configurado, así que no se puede iniciar sesión.
              {vistaPrevia && " En desarrollo puedes ver el panel en vista previa."}
            </div>
          )}

          {vistaPrevia ? (
            <Button asChild size="lg" className="mt-5 h-10 w-full">
              <Link href="/">Entrar en vista previa</Link>
            </Button>
          ) : (
            <Suspense fallback={<FormAccesoEsqueleto />}>
              <FormAcceso deshabilitado={sinSupabase} />
            </Suspense>
          )}
        </div>
        <p className="mt-5 text-center text-xs text-sidebar-muted">
          No hay registro público: las cuentas las crea el administrador.
        </p>
      </div>
    </main>
  );
}

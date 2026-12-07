import { SignIn } from "@clerk/nextjs";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import { AvisoEscritorio } from "@/components/auth/aviso-escritorio";
import { EsqueletoClerk, MarcoAcceso } from "@/components/auth/marco-acceso";
import { Button } from "@/components/ui/button";
import { clerkConfigurado, vistaPreviaActiva } from "@/lib/entorno";

export const metadata: Metadata = { title: "Iniciar sesión" };

export default function Acceso() {
  if (clerkConfigurado()) {
    return (
      <MarcoAcceso>
        <AvisoEscritorio />
        <Suspense fallback={<EsqueletoClerk />}>
          <SignIn path="/acceso" routing="path" signUpUrl="/registro" />
        </Suspense>
      </MarcoAcceso>
    );
  }

  const vistaPrevia = vistaPreviaActiva();
  return (
    <MarcoAcceso>
      <div className="w-full max-w-[400px] rounded-2xl bg-card p-6 shadow-xl shadow-black/40 md:p-8">
        <h1 className="text-xl font-semibold tracking-tight">Inicia sesión</h1>
        <div role="status" className="mt-4 rounded-lg bg-rojo-suave px-3.5 py-3 text-[13px] text-rojo-texto">
          Clerk todavía no está configurado, así que no se puede iniciar sesión.
          {vistaPrevia && " En desarrollo puedes ver el panel en vista previa."}
        </div>
        {vistaPrevia && (
          <Button asChild size="lg" className="mt-5 h-10 w-full">
            <Link href="/">Entrar en vista previa</Link>
          </Button>
        )}
      </div>
    </MarcoAcceso>
  );
}

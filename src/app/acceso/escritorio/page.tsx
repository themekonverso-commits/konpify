import { SignIn } from "@clerk/nextjs";
import { auth } from "@clerk/nextjs/server";
import type { Metadata } from "next";
import { Suspense } from "react";
import { EsqueletoClerk, MarcoAcceso } from "@/components/auth/marco-acceso";
import { FORMATO_TOKEN } from "@/lib/auth/escritorio";
import { ConectarEscritorio } from "./conectar";

export const metadata: Metadata = { title: "Iniciar sesión en la app de Konpify" };

/**
 * Se abre en el navegador del sistema desde la app de escritorio (Google no deja iniciar sesión
 * dentro de la app). Tras entrar, devuelve la sesión a la app por konpify://.
 */
export default function AccesoEscritorio({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  return (
    <MarcoAcceso>
      <Suspense fallback={<EsqueletoClerk />}>
        <Contenido searchParams={searchParams} />
      </Suspense>
    </MarcoAcceso>
  );
}

async function Contenido({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { reto } = await searchParams;
  const valido = typeof reto === "string" && FORMATO_TOKEN.test(reto) ? reto : null;
  if (!valido) {
    return (
      <div className="w-full max-w-[400px] rounded-2xl bg-card p-6 text-[14px] shadow-xl shadow-black/40 md:p-8">
        <h1 className="text-lg font-semibold">Abre este enlace desde la app</h1>
        <p className="mt-2 text-muted-foreground">
          Esta página conecta la app de escritorio de Konpify. Ábrela pulsando «Continuar con Google» o «Iniciar sesión en el navegador» dentro de la app.
        </p>
      </div>
    );
  }

  const { userId } = await auth();
  if (!userId) {
    const volver = `/acceso/escritorio?reto=${valido}`;
    return (
      <div className="grid w-full max-w-[400px] justify-items-center gap-4">
        <p className="text-center text-[14px] text-white/70">Inicia sesión para conectar la app de escritorio de Konpify.</p>
        <SignIn routing="hash" forceRedirectUrl={volver} signUpForceRedirectUrl={volver} />
      </div>
    );
  }
  return <ConectarEscritorio reto={valido} />;
}

"use client";

import { useAuth, useSignIn } from "@clerk/nextjs";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

/**
 * La app de escritorio carga esta página con #codigo=…&verificador=… (el fragmento no llega al
 * servidor ni a los registros). Canjea el código por un ticket de Clerk y abre la sesión.
 */
export function CanjearEscritorio() {
  const { isLoaded, isSignedIn } = useAuth();
  const { signIn } = useSignIn();
  const [error, setError] = useState<string | null>(null);
  const empezado = useRef(false);

  useEffect(() => {
    if (!isLoaded || !signIn || empezado.current) return;
    empezado.current = true;
    const datos = new URLSearchParams(window.location.hash.slice(1));
    history.replaceState(null, "", window.location.pathname);
    if (isSignedIn) {
      window.location.replace("/");
      return;
    }
    void (async () => {
      try {
        const r = await fetch("/api/escritorio/canjear", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ codigo: datos.get("codigo"), verificador: datos.get("verificador") }),
        });
        const cuerpo = (await r.json()) as { ticket?: string; error?: string };
        if (!r.ok || !cuerpo.ticket) throw new Error(cuerpo.error ?? "No se pudo iniciar sesión.");
        const t = await signIn.ticket({ ticket: cuerpo.ticket });
        if (t.error) throw new Error(t.error.message);
        const f = await signIn.finalize({ navigate: ({ decorateUrl }) => window.location.assign(decorateUrl("/")) });
        if (f.error) throw new Error(f.error.message);
      } catch (e) {
        setError(e instanceof Error ? e.message : "No se pudo iniciar sesión.");
      }
    })();
  }, [isLoaded, isSignedIn, signIn]);

  return (
    <div className="w-full max-w-[400px] rounded-2xl bg-card p-6 text-center shadow-xl shadow-black/40 md:p-8">
      {error ? (
        <>
          <h1 className="text-lg font-semibold">No se pudo iniciar sesión</h1>
          <p role="alert" className="mt-2 text-[14px] text-rojo-texto">
            {error}
          </p>
          <Link href="/acceso" className="mt-4 inline-block text-[14px] font-medium underline underline-offset-4">
            Volver a intentarlo
          </Link>
        </>
      ) : (
        <>
          <div className="mx-auto size-8 animate-spin rounded-full border-2 border-muted border-t-foreground" aria-hidden />
          <p className="mt-4 text-[14px] text-muted-foreground">Entrando en Konpify…</p>
        </>
      )}
    </div>
  );
}

"use client";

import { CircleCheckIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { codigoParaEscritorio } from "@/lib/auth/acciones-escritorio";

/** Ya con sesión en el navegador: pasa la sesión a la app (konpify://) y dice que se puede volver. */
export function ConectarEscritorio({ reto }: { reto: string }) {
  const [estado, setEstado] = useState<"enviando" | "listo" | "error">("enviando");
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const hecho = useRef(false);

  const abrirApp = useCallback(() => {
    iniciar(async () => {
      const r = await codigoParaEscritorio(reto);
      if (!r.codigo) {
        setError(r.error ?? "No se pudo conectar la app.");
        setEstado("error");
        return;
      }
      window.location.href = `konpify://acceso?codigo=${r.codigo}`;
      setEstado("listo");
    });
  }, [reto]);

  useEffect(() => {
    if (hecho.current) return;
    hecho.current = true;
    abrirApp();
  }, [abrirApp]);

  return (
    <div className="w-full max-w-[420px] rounded-2xl bg-card p-6 text-center shadow-xl shadow-black/40 md:p-8">
      {estado === "error" ? (
        <>
          <h1 className="text-lg font-semibold">No se pudo conectar la app</h1>
          <p role="alert" className="mt-2 text-[14px] text-rojo-texto">
            {error}
          </p>
        </>
      ) : (
        <>
          <CircleCheckIcon className="mx-auto size-10 text-emerald-600" aria-hidden />
          <h1 className="mt-3 text-xl font-semibold tracking-tight">¡Listo, ya has iniciado sesión!</h1>
          <p className="mt-2 text-[14px] text-muted-foreground">
            Vuelve a la app de Konpify: ya estás dentro. Puedes cerrar esta pestaña.
          </p>
          <p className="mt-4 text-[13px] text-muted-foreground">Si el navegador te pregunta si quieres abrir Konpify, pulsa «Abrir».</p>
          <Button variant="outline" className="mt-5" onClick={abrirApp} disabled={pendiente}>
            {pendiente ? "Abriendo…" : "Abrir Konpify"}
          </Button>
        </>
      )}
    </div>
  );
}

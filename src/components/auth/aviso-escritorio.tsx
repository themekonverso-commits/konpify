"use client";

import { ExternalLinkIcon } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";

type PuenteAcceso = { iniciarSesionEnNavegador?: () => void };
const nada = () => () => {};

/**
 * Solo en la app de escritorio: Google no deja iniciar sesión dentro de la app, así que se hace en
 * el navegador del sistema y la sesión vuelve sola a la app.
 */
export function AvisoEscritorio() {
  // El puente lo pone el preload antes de cargar la página: no cambia, así que no hace falta suscribirse.
  const puente = useSyncExternalStore(
    nada,
    () => (window as unknown as { konpifyEscritorio?: PuenteAcceso }).konpifyEscritorio ?? null,
    () => null,
  );
  // La app recarga /acceso?navegador=abierto tras cortar «Continuar con Google» de Clerk.
  const [abierto, setAbierto] = useState(
    () => typeof window !== "undefined" && new URLSearchParams(window.location.search).get("navegador") === "abierto",
  );

  if (!puente?.iniciarSesionEnNavegador) return null;
  return (
    <div className="w-full max-w-[400px] rounded-2xl bg-card p-5 text-[14px] shadow-xl shadow-black/40">
      <p className="font-medium">¿Entras con Google?</p>
      <p className="mt-1 text-[13px] text-muted-foreground">
        {abierto
          ? "Te hemos abierto el navegador. Inicia sesión allí y vuelve: la app entrará sola."
          : "Google no deja iniciar sesión dentro de la app. Hazlo en tu navegador y la sesión vuelve sola aquí."}
      </p>
      <Button
        className="mt-3 w-full"
        onClick={() => {
          puente.iniciarSesionEnNavegador?.();
          setAbierto(true);
        }}
      >
        <ExternalLinkIcon />
        {abierto ? "Abrir el navegador otra vez" : "Iniciar sesión en el navegador"}
      </Button>
    </div>
  );
}

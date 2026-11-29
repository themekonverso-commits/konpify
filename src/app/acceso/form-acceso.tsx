"use client";

import { useSearchParams } from "next/navigation";
import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { iniciarSesion, type EstadoAcceso } from "@/lib/auth/acciones";

export function FormAcceso({ deshabilitado }: { deshabilitado: boolean }) {
  const siguiente = useSearchParams().get("siguiente") ?? "";
  const [estado, accion, enviando] = useActionState<EstadoAcceso, FormData>(iniciarSesion, {});

  return (
    <form action={accion} className="mt-6 grid gap-4" noValidate>
      <input type="hidden" name="siguiente" value={siguiente} />
      <div className="grid gap-1.5">
        <Label htmlFor="email">Email</Label>
        <Input
          id="email"
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          defaultValue={estado.email}
          disabled={deshabilitado}
          aria-invalid={estado.error ? true : undefined}
          aria-describedby={estado.error ? "error-acceso" : undefined}
          className="h-10 bg-white text-base md:text-sm"
        />
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="password">Contraseña</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          required
          disabled={deshabilitado}
          aria-invalid={estado.error ? true : undefined}
          aria-describedby={estado.error ? "error-acceso" : undefined}
          className="h-10 bg-white text-base md:text-sm"
        />
      </div>

      {estado.error && (
        <p id="error-acceso" role="alert" className="text-[13px] font-medium text-rojo-texto">
          {estado.error}
        </p>
      )}

      <Button type="submit" size="lg" className="mt-1 h-10 w-full" disabled={deshabilitado || enviando}>
        {enviando ? "Entrando…" : "Iniciar sesión"}
      </Button>
    </form>
  );
}

export function FormAccesoEsqueleto() {
  return (
    <div aria-hidden className="mt-6 grid gap-4">
      <div className="h-[62px] animate-pulse rounded-lg bg-muted" />
      <div className="h-[62px] animate-pulse rounded-lg bg-muted" />
      <div className="h-10 animate-pulse rounded-lg bg-muted" />
    </div>
  );
}

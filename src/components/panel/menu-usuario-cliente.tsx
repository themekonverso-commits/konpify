"use client";

import { useClerk } from "@clerk/nextjs";
import { LogOutIcon, UserCogIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function MenuUsuarioCliente({ email, vistaPrevia }: { email: string; vistaPrevia: boolean }) {
  const inicial = (email.trim()[0] ?? "?").toUpperCase();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        className="flex size-9 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-sidebar-ring"
        aria-label={`Cuenta: ${email}`}
      >
        <span className="flex size-8 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
          {inicial}
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-64">
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="text-xs font-normal text-muted-foreground">
            {vistaPrevia ? "Vista previa (sin cuenta)" : "Sesión iniciada como"}
          </span>
          <span className="truncate text-sm">{email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {vistaPrevia ? <SalirVistaPrevia /> : <OpcionesCuenta />}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Solo se monta con Clerk configurado (dentro de su proveedor). */
function OpcionesCuenta() {
  const { signOut, openUserProfile } = useClerk();
  const [saliendo, setSaliendo] = useState(false);

  return (
    <>
      <DropdownMenuItem onSelect={() => openUserProfile()}>
        <UserCogIcon aria-hidden />
        Gestionar mi cuenta
      </DropdownMenuItem>
      <DropdownMenuItem
        disabled={saliendo}
        onSelect={(evento) => {
          evento.preventDefault();
          setSaliendo(true);
          // Fuera de una transición: dentro, la navegación interna de Clerk no
          // termina nunca. La navegación completa además vacía la caché del router
          // para que no quede ningún dato de la sesión anterior en memoria.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- se quiere una carga completa
          void signOut({ redirectUrl: "/acceso" }).finally(() => window.location.assign("/acceso"));
        }}
      >
        <LogOutIcon aria-hidden />
        {saliendo ? "Cerrando sesión…" : "Cerrar sesión"}
      </DropdownMenuItem>
    </>
  );
}

function SalirVistaPrevia() {
  const router = useRouter();
  return (
    <DropdownMenuItem onSelect={() => router.push("/acceso")}>
      <LogOutIcon aria-hidden />
      Salir de la vista previa
    </DropdownMenuItem>
  );
}

"use client";

import { LogOutIcon } from "lucide-react";
import { useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cerrarSesion } from "@/lib/auth/acciones";

export function MenuUsuarioCliente({ email, vistaPrevia }: { email: string; vistaPrevia: boolean }) {
  const [saliendo, empezar] = useTransition();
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
        <DropdownMenuItem
          disabled={saliendo}
          onSelect={(evento) => {
            evento.preventDefault();
            empezar(() => cerrarSesion());
          }}
        >
          <LogOutIcon aria-hidden />
          {saliendo ? "Cerrando sesión…" : "Cerrar sesión"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

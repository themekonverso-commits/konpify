"use client";

import { CheckIcon, ChevronsUpDownIcon, PlusIcon, StoreIcon } from "lucide-react";
import Link from "next/link";
import { useTransition } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cambiarTienda } from "@/lib/tiendas-acciones";

type Opcion = { id: string; nombre: string };

export function SelectorTiendaCliente({ tiendas, activa }: { tiendas: Opcion[]; activa: Opcion | null }) {
  const [cambiando, empezar] = useTransition();

  if (!activa) {
    return (
      <Link
        href="/tiendas/nueva"
        className="flex h-9 w-full items-center gap-1.5 rounded-lg border border-dashed border-sidebar-border px-2.5 text-[13px] text-sidebar-foreground outline-none hover:bg-sidebar-accent focus-visible:ring-2 focus-visible:ring-sidebar-ring"
      >
        <PlusIcon className="size-3.5" aria-hidden />
        Crear tienda
      </Link>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        disabled={cambiando}
        className="flex h-9 w-full items-center gap-2 rounded-lg bg-sidebar-accent px-2.5 text-[13px] font-medium text-white outline-none hover:bg-[#2a2a2a] focus-visible:ring-2 focus-visible:ring-sidebar-ring disabled:opacity-60"
        aria-label={`Tienda: ${activa.nombre}. Cambiar de tienda`}
      >
        <StoreIcon className="size-3.5 shrink-0 text-sidebar-muted" aria-hidden />
        <span className="min-w-0 flex-1 truncate text-left">{activa.nombre}</span>
        <ChevronsUpDownIcon className="size-3.5 shrink-0 text-sidebar-muted" aria-hidden />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" align="start" className="w-(--radix-dropdown-menu-trigger-width) min-w-56">
        <DropdownMenuLabel className="text-xs font-normal text-muted-foreground">Tus tiendas</DropdownMenuLabel>
        {tiendas.map((t) => (
          <DropdownMenuItem
            key={t.id}
            onSelect={() => {
              if (t.id !== activa.id) empezar(() => cambiarTienda(t.id));
            }}
          >
            <span className="min-w-0 flex-1 truncate">{t.nombre}</span>
            {t.id === activa.id && <CheckIcon className="text-primary" aria-label="Activa" />}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem asChild>
          <Link href="/tiendas/nueva">
            <PlusIcon aria-hidden />
            Crear otra tienda
          </Link>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

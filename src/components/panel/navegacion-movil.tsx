"use client";

import { MenuIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { BarraLateral } from "./navegacion";

export function NavegacionMovil({ pie }: { pie?: ReactNode }) {
  const [abierta, setAbierta] = useState(false);

  return (
    <Sheet open={abierta} onOpenChange={setAbierta}>
      <SheetTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-10 text-sidebar-foreground hover:bg-sidebar-accent hover:text-white md:hidden"
          aria-label="Abrir menú"
        >
          <MenuIcon className="size-5" />
        </Button>
      </SheetTrigger>
      <SheetContent side="left" className="w-72 border-sidebar-border bg-sidebar p-0 pt-12 text-sidebar-foreground">
        <SheetTitle className="sr-only">Menú</SheetTitle>
        <BarraLateral alNavegar={() => setAbierta(false)} pie={pie} />
      </SheetContent>
    </Sheet>
  );
}

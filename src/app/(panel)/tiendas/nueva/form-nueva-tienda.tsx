"use client";

import { useActionState, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { crearTienda, type EstadoFormulario } from "@/lib/tiendas-acciones";

/** «Mi Tienda Ñandú» → «mi-tienda-nandu» */
function aSlug(texto: string) {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40)
    .replace(/-+$/g, "");
}

export function FormNuevaTienda() {
  const [estado, accion, enviando] = useActionState<EstadoFormulario, FormData>(crearTienda, {});
  const [nombre, setNombre] = useState(estado.campos?.nombre ?? "");
  const [slug, setSlug] = useState(estado.campos?.slug ?? "");
  const [slugTocado, setSlugTocado] = useState(false);

  return (
    <form action={accion} className="max-w-xl rounded-xl border bg-card p-5 shadow-xs md:p-6">
      <div className="grid gap-5">
        <div className="grid gap-1.5">
          <Label htmlFor="nombre">Nombre de la tienda</Label>
          <Input
            id="nombre"
            name="nombre"
            required
            maxLength={80}
            autoComplete="off"
            value={nombre}
            onChange={(e) => {
              setNombre(e.target.value);
              if (!slugTocado) setSlug(aSlug(e.target.value));
            }}
            className="h-10 bg-white text-base md:text-sm"
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="slug">Identificador</Label>
          <Input
            id="slug"
            name="slug"
            required
            maxLength={40}
            autoComplete="off"
            spellCheck={false}
            value={slug}
            onChange={(e) => {
              setSlugTocado(true);
              setSlug(aSlug(e.target.value) || e.target.value.toLowerCase());
            }}
            aria-describedby="ayuda-slug"
            className="h-10 bg-white font-mono text-base md:text-sm"
          />
          <p id="ayuda-slug" className="text-[13px] text-muted-foreground">
            Lo usa la API para reconocer tu tienda. Letras sin tilde, números y guiones.
          </p>
        </div>

        {estado.error && (
          <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
            {estado.error}
          </p>
        )}

        <div className="flex justify-end">
          <Button type="submit" disabled={enviando}>
            {enviando ? "Creando…" : "Crear tienda"}
          </Button>
        </div>
      </div>
    </form>
  );
}

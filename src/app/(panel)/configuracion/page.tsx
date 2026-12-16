import { ChevronRightIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Pagina } from "@/components/panel/pagina";

export const metadata: Metadata = { title: "Configuración" };

const SECCIONES = [
  { titulo: "General", descripcion: "Nombre de la tienda, moneda, idioma, zona horaria, prefijo de pedido y orígenes permitidos.", bloque: "1", href: "/configuracion/general" },
  { titulo: "Claves de API", descripcion: "Clave de lectura y clave de servidor para tu tienda externa.", bloque: "1", href: "/configuracion/claves" },
  { titulo: "Metacampos y metaobjetos", descripcion: "Definiciones de los campos propios y de los contenidos estructurados.", bloque: "3", href: "/configuracion/datos-personalizados" },
  { titulo: "Webhooks", descripcion: "Avisos a tu tienda cuando cambia el catálogo o entra un pedido.", bloque: "4", href: "/configuracion/webhooks" },
  { titulo: "Envío e impuestos", descripcion: "Tarifas de envío y tipos de IVA.", bloque: "5", href: "/configuracion/envio" },
  { titulo: "Repartidores", descripcion: "Quién reparte los pedidos a domicilio y los ajustes de la app de reparto.", href: "/configuracion/repartidores" },
  { titulo: "Pagos", descripcion: "Tu cuenta de Stripe para cobrar los checkouts, con la clave cifrada en el servidor.", bloque: "6", href: "/configuracion/pagos" },
  { titulo: "Notificaciones", descripcion: "Sonido y aviso en este ordenador cada vez que entra un pedido.", href: "/configuracion/notificaciones" },
];

export default function Configuracion() {
  return (
    <Pagina titulo="Configuración">
      <ul className="divide-y overflow-hidden rounded-xl border bg-card shadow-xs">
        {SECCIONES.map((s) => {
          const contenido = (
            <>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{s.titulo}</p>
                <p className="mt-0.5 text-[13px] text-muted-foreground">{s.descripcion}</p>
              </div>
              {"bloque" in s && (
                <span className="font-mono text-[11px] uppercase tracking-[0.06em] text-muted-foreground">
                  Bloque {s.bloque}
                </span>
              )}
              {s.href && <ChevronRightIcon className="size-4 text-muted-foreground" aria-hidden />}
            </>
          );
          return (
            <li key={s.titulo}>
              {s.href ? (
                <Link
                  href={s.href}
                  className="flex items-center gap-4 px-5 py-4 outline-none transition-colors hover:bg-muted/60 focus-visible:bg-muted/60"
                >
                  {contenido}
                </Link>
              ) : (
                <div className="flex items-center gap-4 px-5 py-4">{contenido}</div>
              )}
            </li>
          );
        })}
      </ul>

      <p className="mt-6 text-sm text-muted-foreground">
        Referencia de diseño:{" "}
        <Link href="/sistema-visual" className="font-medium text-rojo-texto underline-offset-4 hover:underline">
          sistema visual de Konpify
        </Link>
        .
      </p>
    </Pagina>
  );
}

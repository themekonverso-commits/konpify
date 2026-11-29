import { ImageIcon, PackageIcon, SearchIcon } from "lucide-react";
import type { Metadata } from "next";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Pagina } from "@/components/panel/pagina";
import { Pastilla } from "@/components/panel/pastilla";
import { contraste } from "@/lib/contraste";

export const metadata: Metadata = { title: "Sistema visual" };

const PALETA = [
  { nombre: "Negro (barras)", hex: "#0d0d0d", texto: "#ffffff" },
  { nombre: "Tinta", hex: "#111111", texto: "#ffffff" },
  { nombre: "Rojo de marca", hex: "#de2a2a", texto: "#ffffff" },
  { nombre: "Rojo al pasar", hex: "#c21f1f", texto: "#ffffff" },
  { nombre: "Rojo suave", hex: "#fdecec", texto: "#b41e1e" },
  { nombre: "Fondo", hex: "#f4f4f3", texto: "#111111" },
  { nombre: "Tarjeta", hex: "#ffffff", texto: "#5c5c59" },
  { nombre: "Borde", hex: "#e3e3e0", texto: "#111111" },
];

function Bloque({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border bg-card shadow-xs">
      <h2 className="border-b px-5 py-3.5 text-sm font-semibold">{titulo}</h2>
      <div className="p-5">{children}</div>
    </section>
  );
}

export default function SistemaVisual() {
  return (
    <Pagina
      titulo="Sistema visual"
      descripcion="Referencia interna: colores, tipografía, botones, estados y patrones del panel. Los datos de esta página son de ejemplo."
    >
      <div className="grid gap-5">
        <Bloque titulo="Paleta y contraste">
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {PALETA.map((c) => (
              <li key={c.hex} className="overflow-hidden rounded-lg border">
                <div
                  className="flex h-16 items-end p-2 text-xs font-medium"
                  style={{ background: c.hex, color: c.texto }}
                >
                  Aa {contraste(c.hex, c.texto).toFixed(1)}:1
                </div>
                <div className="px-2.5 py-2">
                  <p className="text-xs font-medium">{c.nombre}</p>
                  <p className="font-mono text-[11px] text-muted-foreground">{c.hex}</p>
                </div>
              </li>
            ))}
          </ul>
        </Bloque>

        <Bloque titulo="Tipografía">
          <div className="grid gap-2">
            <p className="text-xl font-semibold tracking-tight">Título de página · Inter 20 semibold</p>
            <p className="text-sm font-semibold">Título de tarjeta · Inter 14 semibold</p>
            <p className="text-sm">Texto · Inter 14. Así se leen descripciones y celdas de las tablas.</p>
            <p className="text-[13px] text-muted-foreground">Texto secundario · Inter 13 en gris (6,7:1 sobre blanco)</p>
            <p className="font-mono text-xs">#1001 · SKU-CAM-NEGRA-M · kp_read_••••a91f · JetBrains Mono</p>
            <p className="cifras text-2xl font-semibold tracking-tight">1.234,50 €</p>
          </div>
        </Bloque>

        <Bloque titulo="Botones">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Guardar</Button>
            <Button variant="outline">Exportar</Button>
            <Button variant="secondary">Secundario</Button>
            <Button variant="ghost">Fantasma</Button>
            <Button variant="destructive">Eliminar producto</Button>
            <Button disabled>Deshabilitado</Button>
          </div>
          <p className="mt-3 text-[13px] text-muted-foreground">
            Una sola acción primaria (roja) por pantalla. «Eliminar» va siempre dentro de «Más acciones» y pide confirmación.
          </p>
        </Bloque>

        <Bloque titulo="Estados">
          <div className="flex flex-wrap gap-2">
            <Pastilla tono="hecho">Activo</Pastilla>
            <Pastilla tono="hecho">Pagado</Pastilla>
            <Pastilla tono="hecho">Preparado</Pastilla>
            <Pastilla tono="neutro">Borrador</Pastilla>
            <Pastilla tono="neutro">Archivado</Pastilla>
            <Pastilla tono="atencion">Pago pendiente</Pastilla>
            <Pastilla tono="atencion">No preparado</Pastilla>
            <Pastilla tono="critico">Cancelado</Pastilla>
          </div>
          <p className="mt-3 text-[13px] text-muted-foreground">
            Sin verdes ni amarillos: negro para lo terminado, gris para lo que está en reposo y rojo para lo que pide atención.
          </p>
        </Bloque>

        <Bloque titulo="Formulario">
          <div className="grid max-w-md gap-4">
            <div className="grid gap-1.5">
              <Label htmlFor="sv-titulo">Título</Label>
              <Input id="sv-titulo" placeholder="Camiseta de algodón" className="bg-white" />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="sv-precio">Precio</Label>
              <Input id="sv-precio" aria-invalid defaultValue="-5" className="bg-white" />
              <p className="text-[13px] font-medium text-rojo-texto">El precio no puede ser negativo.</p>
            </div>
          </div>
        </Bloque>

        <Bloque titulo="Lista (patrón)">
          <div className="overflow-hidden rounded-lg border">
            <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-2">
              <SearchIcon className="size-4 text-muted-foreground" aria-hidden />
              <span className="text-[13px] text-muted-foreground">Buscar y filtrar</span>
            </div>
            <table className="w-full text-sm">
              <thead className="text-left text-[13px] text-muted-foreground">
                <tr className="border-b">
                  <th className="px-3 py-2 font-medium">Producto</th>
                  <th className="px-3 py-2 font-medium">Estado</th>
                  <th className="hidden px-3 py-2 font-medium sm:table-cell">Inventario</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {[
                  { n: "[Producto de ejemplo A]", e: "hecho" as const, el: "Activo", i: "12 en existencias" },
                  { n: "[Producto de ejemplo B]", e: "neutro" as const, el: "Borrador", i: "Sin seguimiento" },
                ].map((p) => (
                  <tr key={p.n} className="hover:bg-muted/40">
                    <td className="px-3 py-2.5">
                      <span className="flex items-center gap-2.5">
                        <span className="flex size-8 items-center justify-center rounded-md border bg-muted text-muted-foreground">
                          <ImageIcon className="size-4" aria-hidden />
                        </span>
                        {p.n}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <Pastilla tono={p.e}>{p.el}</Pastilla>
                    </td>
                    <td className="hidden px-3 py-2.5 text-muted-foreground sm:table-cell">{p.i}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Bloque>

        <Bloque titulo="Estado vacío">
          <div className="flex flex-col items-center px-4 py-8 text-center">
            <span className="flex size-12 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto">
              <PackageIcon className="size-5" aria-hidden />
            </span>
            <p className="mt-3 text-sm font-semibold">Añade tu primer producto</p>
            <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">
              Cuando lo publiques, tu tienda lo recibirá por la API.
            </p>
            <Button className="mt-4">Agregar producto</Button>
          </div>
        </Bloque>

        <Bloque titulo="Barra de cambios sin guardar">
          <div className="flex flex-wrap items-center gap-3 rounded-xl bg-sidebar px-4 py-2.5">
            <span className="text-sm font-medium text-white">Cambios no guardados</span>
            <div className="ml-auto flex gap-2">
              <Button variant="outline" size="sm" className="border-white/20 bg-transparent text-white hover:bg-white/10 hover:text-white">
                Descartar
              </Button>
              <Button size="sm">Guardar</Button>
            </div>
          </div>
          <p className="mt-3 text-[13px] text-muted-foreground">
            Aparece fija arriba en cualquier formulario con cambios, como en el admin de referencia.
          </p>
        </Bloque>
      </div>
    </Pagina>
  );
}

"use client";

import { CheckCircle2Icon, FileUpIcon, TriangleAlertIcon } from "lucide-react";
import Link from "next/link";
import { startTransition, useActionState, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Pastilla } from "@/components/panel/pastilla";
import { Tarjeta } from "@/components/panel/tarjeta";
import { importarProductos, revisarImportacion, type ResultadoImportacion } from "@/lib/catalogo/acciones-importar";
import { NOMBRE_ESTADO, type EstadoProducto } from "@/lib/catalogo/esquemas";
import { cn } from "@/lib/utils";

const ACCION: Record<string, { texto: string; tono: "hecho" | "neutro" | "atencion" }> = {
  crear: { texto: "Nuevo", tono: "hecho" },
  actualizar: { texto: "Se sobrescribe", tono: "atencion" },
  omitir: { texto: "Ya existe · se omite", tono: "neutro" },
};

export function FormImportar() {
  const entrada = useRef<HTMLInputElement>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [sobrescribir, setSobrescribir] = useState(false);
  const [arrastrando, setArrastrando] = useState(false);
  const [revision, revisar, revisando] = useActionState<ResultadoImportacion, FormData>(revisarImportacion, {});
  const [resultado, importar, importando] = useActionState<ResultadoImportacion, FormData>(importarProductos, {});

  const datos = () => {
    const f = new FormData();
    if (archivo) f.set("archivo", archivo);
    if (sobrescribir) f.set("sobrescribir", "on");
    return f;
  };
  const elegir = (f: File | null | undefined) => {
    if (!f) return;
    setArchivo(f);
  };
  // La vista previa vale para el archivo y la casilla con los que se hizo.
  const [revisadoCon, setRevisadoCon] = useState<{ archivo: File; sobrescribir: boolean } | null>(null);
  const vigente = revisadoCon !== null && revisadoCon.archivo === archivo && revisadoCon.sobrescribir === sobrescribir;
  const lanzarRevision = () => {
    if (!archivo) return;
    setRevisadoCon({ archivo, sobrescribir });
    startTransition(() => revisar(datos()));
  };
  const lanzarImportacion = () => startTransition(() => importar(datos()));

  const r = vigente ? revision.revision : undefined;
  const aImportar = r ? r.productos.filter((p) => p.accion !== "omitir").length : 0;
  const hecho = resultado.hecho;

  if (hecho) {
    return (
      <Tarjeta>
        <div className="flex items-start gap-3">
          <CheckCircle2Icon className="mt-0.5 size-5 shrink-0 text-tinta" aria-hidden />
          <div>
            <h2 className="text-base font-semibold">Importación terminada</h2>
            <ul className="mt-2 grid gap-0.5 text-sm">
              <li>{hecho.creados} productos creados</li>
              {hecho.actualizados > 0 && <li>{hecho.actualizados} productos sobrescritos</li>}
              {hecho.omitidos > 0 && <li>{hecho.omitidos} omitidos porque ya existían</li>}
              {hecho.conError > 0 && <li className="text-rojo-texto">{hecho.conError} filas o productos con errores no se importaron</li>}
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button asChild>
                <Link href="/productos">Ver productos</Link>
              </Button>
              <Button variant="outline" onClick={() => window.location.reload()}>
                Importar otro archivo
              </Button>
            </div>
          </div>
        </div>
      </Tarjeta>
    );
  }

  return (
    <div className="grid gap-5">
      <Tarjeta
        titulo="Archivo CSV de Shopify"
        descripcion={
          <>
            Usa el CSV de productos que exporta Shopify o su plantilla (también vale la de exportaciones antiguas).{" "}
            <a href="/plantillas/plantilla-productos.csv" download className="font-medium text-rojo-texto hover:underline">
              Descargar plantilla
            </a>
          </>
        }
      >
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setArrastrando(true);
          }}
          onDragLeave={() => setArrastrando(false)}
          onDrop={(e) => {
            e.preventDefault();
            setArrastrando(false);
            elegir(e.dataTransfer.files[0]);
          }}
          className={cn(
            "flex flex-col items-center gap-2 rounded-lg border border-dashed px-4 py-8 text-center transition-colors",
            arrastrando ? "border-primary bg-rojo-suave/40" : "border-input bg-muted/30",
          )}
        >
          <FileUpIcon className="size-6 text-muted-foreground" aria-hidden />
          {archivo ? (
            <p className="text-sm">
              <span className="font-medium">{archivo.name}</span>{" "}
              <span className="text-muted-foreground">({(archivo.size / 1024).toLocaleString("es-ES", { maximumFractionDigits: 0 })} KB)</span>
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">Arrastra aquí el archivo .csv (máx. 5 MB)</p>
          )}
          <input ref={entrada} type="file" accept=".csv,text/csv" className="sr-only" aria-label="Archivo CSV" onChange={(e) => elegir(e.target.files?.[0])} />
          <Button type="button" variant="outline" size="sm" onClick={() => entrada.current?.click()}>
            {archivo ? "Cambiar archivo" : "Elegir archivo"}
          </Button>
        </div>
        <label className="flex items-start gap-2 text-sm">
          <Checkbox checked={sobrescribir} onCheckedChange={(v) => setSobrescribir(v === true)} className="mt-0.5" />
          <span>
            Sobrescribir los productos que ya existan con el mismo identificador («URL handle»)
            <span className="block text-[13px] text-muted-foreground">
              Se reemplazan sus datos, variantes, imágenes y existencias. Sus colecciones manuales y metacampos se conservan.
            </span>
          </span>
        </label>
        {(resultado.error || (vigente && revision.error)) && (
          <p role="alert" className="rounded-lg bg-rojo-suave px-3.5 py-2.5 text-[13px] font-medium text-rojo-texto">
            {resultado.error ?? revision.error}
          </p>
        )}
        {revisadoCon && !vigente && <p className="text-[13px] text-muted-foreground">Has cambiado el archivo o la casilla: vuelve a revisar antes de importar.</p>}
        <div>
          <Button type="button" disabled={!archivo || revisando || vigente} onClick={lanzarRevision}>
            {revisando ? "Revisando…" : revisadoCon ? "Volver a revisar" : "Revisar archivo"}
          </Button>
        </div>
      </Tarjeta>

      {r && (
        <>
          <Tarjeta
            titulo="Vista previa"
            descripcion={`${r.archivo}: ${r.productos.length} productos válidos${r.errores.length ? `, ${r.errores.length} con errores` : ""}. Todavía no se ha guardado nada.`}
            sinRelleno
          >
            {r.productos.length > 0 && (
              <div className="max-h-[420px] overflow-auto border-t">
                <table className="w-full min-w-[560px] text-sm">
                  <thead className="sticky top-0 bg-card text-left text-[13px] text-muted-foreground">
                    <tr className="border-b">
                      <th className="px-5 py-2 font-medium">Producto</th>
                      <th className="px-2 py-2 font-medium">Variantes</th>
                      <th className="px-2 py-2 font-medium">Imágenes</th>
                      <th className="px-2 py-2 font-medium">Estado</th>
                      <th className="px-2 py-2 pr-5 font-medium">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {r.productos.map((p) => (
                      <tr key={p.handle}>
                        <td className="px-5 py-2">
                          <span className="font-medium">{p.titulo}</span>
                          <span className="block font-mono text-[12px] text-muted-foreground">{p.handle}</span>
                        </td>
                        <td className="cifras px-2 py-2">{p.variantes}</td>
                        <td className="cifras px-2 py-2">{p.imagenes}</td>
                        <td className="px-2 py-2">{NOMBRE_ESTADO[p.estado as EstadoProducto] ?? p.estado}</td>
                        <td className="px-2 py-2 pr-5">
                          <Pastilla tono={ACCION[p.accion].tono}>{ACCION[p.accion].texto}</Pastilla>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Tarjeta>

          {r.errores.length > 0 && (
            <Tarjeta titulo={`No se importarán (${r.errores.length})`} descripcion="Corrígelos en el archivo y vuelve a revisarlo si los necesitas.">
              <ul className="grid gap-1.5 text-sm">
                {r.errores.slice(0, 100).map((e, i) => (
                  <li key={i} className="flex gap-2">
                    <TriangleAlertIcon className="mt-0.5 size-4 shrink-0 text-rojo-texto" aria-hidden />
                    <span>
                      <span className="font-medium">Fila {e.fila}</span>
                      {e.producto && ` · ${e.producto}`}: {e.mensaje}
                    </span>
                  </li>
                ))}
              </ul>
            </Tarjeta>
          )}

          {(r.avisos.length > 0 || r.ignoradas.length > 0) && (
            <Tarjeta titulo="Avisos">
              {r.avisos.length > 0 && (
                <ul className="grid list-disc gap-1 pl-5 text-sm">
                  {r.avisos.slice(0, 100).map((a, i) => (
                    <li key={i}>{a}</li>
                  ))}
                </ul>
              )}
              {r.ignoradas.length > 0 && (
                <p className="text-[13px] text-muted-foreground">
                  Columnas que Konpify no usa y se ignoran: {r.ignoradas.join(", ")}.
                </p>
              )}
            </Tarjeta>
          )}

          <div className="flex flex-wrap items-center gap-3">
            <Button type="button" disabled={aImportar === 0 || importando} onClick={lanzarImportacion}>
              {importando ? "Importando…" : `Importar ${aImportar} ${aImportar === 1 ? "producto" : "productos"}`}
            </Button>
            {aImportar === 0 && r.productos.length > 0 && (
              <p className="text-[13px] text-muted-foreground">Todos ya existen. Marca «Sobrescribir» y vuelve a revisar para actualizarlos.</p>
            )}
          </div>
        </>
      )}
    </div>
  );
}

import "server-only";

import { mensajeDeError, type Tx } from "@/lib/db/sesion";
import { escribirProducto } from "./escribir-producto";
import { leerShopify, type ErrorImportacion } from "./importar-shopify";

/** Importación del CSV de Shopify, compartida por el panel (Productos › Importar) y el MCP. */

export type FilaRevision = {
  handle: string;
  titulo: string;
  variantes: number;
  imagenes: number;
  estado: string;
  accion: "crear" | "actualizar" | "omitir";
};

export type Revision = { productos: FilaRevision[]; errores: ErrorImportacion[]; avisos: string[]; ignoradas: string[] };
export type Hecho = { creados: number; actualizados: number; omitidos: number; conError: number };

async function existentes(tx: Tx, tienda: string, handles: string[]) {
  if (handles.length === 0) return new Map<string, string>();
  const filas = await tx<{ id: string; handle: string }[]>`
    select id, handle from public.products where store_id = ${tienda} and handle = any(${handles}::text[])`;
  return new Map(filas.map((f) => [f.handle, f.id]));
}

/** Paso 1: qué se va a hacer, sin escribir nada. */
export async function revisarCsv(tx: Tx, tienda: string, texto: string, sobrescribir: boolean): Promise<Revision> {
  const r = leerShopify(texto);
  const ya = await existentes(tx, tienda, r.productos.map((p) => p.handle));
  return {
    productos: r.productos.map((p) => ({
      handle: p.handle,
      titulo: p.producto.titulo,
      variantes: p.producto.variantes.length,
      imagenes: p.producto.medios.length,
      estado: p.producto.estado,
      accion: ya.has(p.handle) ? (sobrescribir ? "actualizar" : "omitir") : "crear",
    })),
    errores: r.errores,
    avisos: r.avisos,
    ignoradas: r.ignoradas,
  };
}

/**
 * Paso 2: importa dentro de la transacción `tx` (si algo falla, no queda nada a medias). Los
 * productos con errores de formato se saltan. Con `sobrescribir`, un handle existente se
 * actualiza conservando el id del producto y de las variantes que coinciden.
 */
export async function aplicarCsv(tx: Tx, tienda: string, texto: string, sobrescribir: boolean): Promise<Hecho> {
  const r = leerShopify(texto);
  if (r.productos.length === 0) throw Object.assign(new Error("No hay ningún producto válido que importar."), { code: "P0001" });
  const ya = await existentes(tx, tienda, r.productos.map((p) => p.handle));
  const cuenta = { creados: 0, actualizados: 0, omitidos: 0, conError: r.errores.length };
  for (const p of r.productos) {
    const id = ya.get(p.handle);
    if (id && !sobrescribir) {
      cuenta.omitidos++;
      continue;
    }
    try {
      await escribirProducto(tx, { id: tienda }, { ...p.producto, id }, { soloCatalogo: true });
    } catch (error) {
      throw Object.assign(new Error(`«${p.producto.titulo}» (fila ${p.fila}): ${mensajeDeError(error, "no se pudo guardar.")}`), { code: "P0001" });
    }
    if (id) cuenta.actualizados++;
    else cuenta.creados++;
  }
  // Las colecciones automáticas se recalculan una sola vez, al final.
  await tx`select public.recalcular_colecciones(${tienda})`;
  return cuenta;
}

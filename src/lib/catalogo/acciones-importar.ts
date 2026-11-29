"use server";

import { refresh } from "next/cache";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { escribirProducto } from "./escribir-producto";
import { leerShopify, MAX_BYTES, type ErrorImportacion } from "./importar-shopify";

export type FilaRevision = {
  handle: string;
  titulo: string;
  variantes: number;
  imagenes: number;
  estado: string;
  accion: "crear" | "actualizar" | "omitir";
};

export type ResultadoImportacion = {
  error?: string;
  revision?: {
    archivo: string;
    productos: FilaRevision[];
    errores: ErrorImportacion[];
    avisos: string[];
    ignoradas: string[];
  };
  hecho?: { creados: number; actualizados: number; omitidos: number; conError: number };
};

async function leerArchivo(form: FormData) {
  const archivo = form.get("archivo");
  if (!(archivo instanceof File) || archivo.size === 0) return { error: "Elige un archivo CSV." };
  if (archivo.size > MAX_BYTES) return { error: "El archivo supera los 5 MB." };
  if (!/\.(csv|txt)$/i.test(archivo.name)) return { error: "El archivo tiene que ser un CSV (.csv)." };
  const bytes = new Uint8Array(await archivo.arrayBuffer());
  // UTF-8 estricto; si no lo es (Excel en Windows), se lee como Windows-1252.
  let texto: string;
  try {
    texto = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    texto = new TextDecoder("windows-1252").decode(bytes);
  }
  return { nombre: archivo.name, texto };
}

/** Handles del CSV que ya existen en la tienda → id del producto. */
async function existentes(tienda: string, handles: string[]) {
  if (handles.length === 0) return new Map<string, string>();
  const filas = await comoUsuario(
    (tx) => tx<{ id: string; handle: string }[]>`
      select id, handle from public.products where store_id = ${tienda} and handle = any(${handles}::text[])`,
  );
  return new Map(filas.map((f) => [f.handle, f.id]));
}

/** Paso 1: lee el archivo y enseña qué se va a hacer, sin escribir nada. */
export async function revisarImportacion(_prev: ResultadoImportacion, form: FormData): Promise<ResultadoImportacion> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const archivo = await leerArchivo(form);
  if ("error" in archivo) return { error: archivo.error };
  const sobrescribir = form.get("sobrescribir") === "on";

  const r = leerShopify(archivo.texto);
  const ya = await existentes(tienda.id, r.productos.map((p) => p.handle));
  return {
    revision: {
      archivo: archivo.nombre,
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
    },
  };
}

/**
 * Paso 2: importa. Todo en una transacción: si algo falla en la base de datos, no queda
 * ningún producto a medias. Los productos con errores de formato se saltan (ya se avisó
 * en la revisión). Con «sobrescribir», un handle existente se actualiza conservando el id
 * del producto y de las variantes que coinciden; sin él, se deja como está.
 */
export async function importarProductos(_prev: ResultadoImportacion, form: FormData): Promise<ResultadoImportacion> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const archivo = await leerArchivo(form);
  if ("error" in archivo) return { error: archivo.error };
  const sobrescribir = form.get("sobrescribir") === "on";

  const r = leerShopify(archivo.texto);
  if (r.productos.length === 0) return { error: "No hay ningún producto válido que importar." };

  let hecho: NonNullable<ResultadoImportacion["hecho"]>;
  try {
    hecho = await comoUsuario(async (tx) => {
      const ya = new Map(
        (
          await tx<{ id: string; handle: string }[]>`
            select id, handle from public.products where store_id = ${tienda.id} and handle = any(${r.productos.map((p) => p.handle)}::text[])`
        ).map((f) => [f.handle, f.id]),
      );
      const cuenta = { creados: 0, actualizados: 0, omitidos: 0, conError: r.errores.length };
      for (const p of r.productos) {
        const id = ya.get(p.handle);
        if (id && !sobrescribir) {
          cuenta.omitidos++;
          continue;
        }
        try {
          await escribirProducto(tx, tienda, { ...p.producto, id }, { soloCatalogo: true });
        } catch (error) {
          throw Object.assign(new Error(`«${p.producto.titulo}» (fila ${p.fila}): ${mensajeDeError(error, "no se pudo guardar.")}`), {
            code: "P0001",
          });
        }
        if (id) cuenta.actualizados++;
        else cuenta.creados++;
      }
      // Las colecciones automáticas se recalculan una sola vez, al final.
      // Cada producto creado o actualizado ya queda en audit_log por los triggers del catálogo.
      await tx`select public.recalcular_colecciones(${tienda.id})`;
      return cuenta;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo completar la importación. No se ha guardado ningún producto.") };
  }
  programarEntregaWebhooks();
  refresh();
  return { hecho };
}

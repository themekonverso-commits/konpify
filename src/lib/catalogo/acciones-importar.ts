"use server";

import { refresh } from "next/cache";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { aplicarCsv, revisarCsv, type FilaRevision, type Hecho } from "./importar";
import { MAX_BYTES, type ErrorImportacion } from "./importar-shopify";

export type { FilaRevision };

export type ResultadoImportacion = {
  error?: string;
  revision?: {
    archivo: string;
    productos: FilaRevision[];
    errores: ErrorImportacion[];
    avisos: string[];
    ignoradas: string[];
  };
  hecho?: Hecho;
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

/** Paso 1: lee el archivo y enseña qué se va a hacer, sin escribir nada. */
export async function revisarImportacion(_prev: ResultadoImportacion, form: FormData): Promise<ResultadoImportacion> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const archivo = await leerArchivo(form);
  if ("error" in archivo) return { error: archivo.error };
  const sobrescribir = form.get("sobrescribir") === "on";

  const revision = await comoUsuario((tx) => revisarCsv(tx, tienda.id, archivo.texto, sobrescribir));
  return { revision: { archivo: archivo.nombre, ...revision } };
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

  let hecho: Hecho;
  try {
    hecho = await comoUsuario((tx) => aplicarCsv(tx, tienda.id, archivo.texto, sobrescribir));
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo completar la importación. No se ha guardado ningún producto.") };
  }
  programarEntregaWebhooks();
  refresh();
  return { hecho };
}

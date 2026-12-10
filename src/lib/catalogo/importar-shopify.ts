/**
 * Importación de productos desde el CSV de Shopify (la plantilla actual, «URL handle»,
 * «Price»…, y la de exportaciones antiguas, «Handle», «Variant Price»…). Sin dependencias
 * de servidor: lo usan la acción del panel y las pruebas.
 *
 * Reglas del formato: las filas con el mismo handle son un producto; la primera trae los
 * datos del producto y los nombres de las opciones; cada fila con valor de opción, SKU o
 * precio es una variante; una fila solo con imagen añade una imagen.
 */
import { esquemaProducto, type ProductoEntrada } from "./esquemas.ts";
import { aHandle, htmlATexto } from "./formato.ts";

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_FILAS = 20_000;
export const MAX_PRODUCTOS = 2_000;

/** CSV (RFC 4180): comillas, comillas dobles, saltos de línea dentro de celdas, BOM; separador , ; o tabulador. */
export function leerCsv(texto: string): string[][] {
  const t = texto.replace(/^﻿/, "");
  const cabecera = t.slice(0, t.search(/\r?\n|$/));
  const fuera = cabecera.replace(/"[^"]*"/g, "");
  const cuenta = (c: string) => fuera.split(c).length - 1;
  const sep = [",", ";", "\t"].reduce((a, b) => (cuenta(b) > cuenta(a) ? b : a), ",");

  const filas: string[][] = [];
  let fila: string[] = [];
  let celda = "";
  let entre = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (entre) {
      if (c === '"') {
        if (t[i + 1] === '"') {
          celda += '"';
          i++;
        } else entre = false;
      } else celda += c;
    } else if (c === '"' && celda === "") entre = true;
    else if (c === sep) {
      fila.push(celda);
      celda = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(celda);
      filas.push(fila);
      fila = [];
      celda = "";
    } else celda += c;
  }
  if (celda !== "" || fila.length) {
    fila.push(celda);
    filas.push(fila);
  }
  return filas.filter((f) => f.some((c) => c.trim() !== ""));
}

/** Columna → nombres que puede tener en la plantilla actual o en la antigua (en minúsculas). */
const COLUMNAS = {
  handle: ["url handle", "handle"],
  titulo: ["title"],
  descripcion: ["description", "body (html)", "body html"],
  proveedor: ["vendor"],
  tipo: ["type"],
  etiquetas: ["tags"],
  publicado: ["published on online store", "published"],
  estado: ["status"],
  sku: ["sku", "variant sku"],
  codigoBarras: ["variant barcodes", "variant barcode", "barcode"],
  opcion1Nombre: ["option1 name"],
  opcion1Valor: ["option1 value"],
  opcion2Nombre: ["option2 name"],
  opcion2Valor: ["option2 value"],
  opcion3Nombre: ["option3 name"],
  opcion3Valor: ["option3 value"],
  precio: ["price", "variant price"],
  comparacion: ["compare-at price", "variant compare at price", "compare at price"],
  coste: ["cost per item"],
  impuestos: ["charge tax", "variant taxable"],
  seguimiento: ["inventory tracker", "variant inventory tracker"],
  cantidad: ["inventory quantity", "variant inventory qty"],
  politica: ["continue selling when out of stock", "variant inventory policy"],
  peso: ["weight value (grams)", "variant grams"],
  envio: ["requires shipping", "variant requires shipping"],
  imagen: ["product image url", "image src"],
  posicionImagen: ["image position"],
  altImagen: ["image alt text"],
  imagenVariante: ["variant image url", "variant image"],
  seoTitulo: ["seo title"],
  seoDescripcion: ["seo description"],
  tarjetaRegalo: ["gift card"],
} as const;

type Campo = keyof typeof COLUMNAS;

export type ErrorImportacion = { fila: number; producto: string; mensaje: string };
export type ProductoImportado = { fila: number; handle: string; producto: Omit<ProductoEntrada, "id"> };
export type ResultadoLectura = {
  productos: ProductoImportado[];
  errores: ErrorImportacion[];
  avisos: string[];
  ignoradas: string[];
};

const VERDADERO = new Set(["true", "verdadero", "yes", "sí", "si", "1", "y"]);
const FALSO = new Set(["false", "falso", "no", "0", "n"]);

function booleano(v: string, porDefecto: boolean) {
  const t = v.trim().toLowerCase();
  if (VERDADERO.has(t)) return true;
  if (FALSO.has(t)) return false;
  return porDefecto;
}

/** «ean:4006381333931; upc:036000291452» → «4006381333931». */
function primerCodigo(v: string) {
  const primero = v.split(/[;,]/)[0]?.trim() ?? "";
  return primero.replace(/^[a-z0-9_-]+:\s*/i, "").slice(0, 255);
}

/** El CSV de Shopify trae la descripción en HTML: se pasa a texto (los párrafos y saltos se conservan). */
function descripcionATexto(v: string) {
  if (!/<[a-z!/]/i.test(v)) return v.trim();
  return htmlATexto(
    v
      .replace(/<\/(p|div|h[1-6]|li|ul|ol)>/gi, "</p><p>")
      .replace(/<li[^>]*>/gi, "• ")
      .replace(/&nbsp;/g, " ")
      .replace(/&#39;|&apos;/g, "'"),
  )
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function recortar(v: string, max: number, que: string, producto: string, avisos: string[]) {
  if (v.length <= max) return v;
  avisos.push(`«${producto}»: ${que} se ha recortado a ${max} caracteres.`);
  return v.slice(0, max);
}

const ESTADOS: Record<string, ProductoEntrada["estado"]> = {
  active: "active",
  activo: "active",
  draft: "draft",
  borrador: "draft",
  archived: "archived",
  archivado: "archived",
  unlisted: "unlisted",
  oculto: "unlisted",
};

export function leerShopify(texto: string): ResultadoLectura {
  const filas = leerCsv(texto);
  const errores: ErrorImportacion[] = [];
  const avisos: string[] = [];
  if (filas.length < 2) return { productos: [], errores: [{ fila: 1, producto: "", mensaje: "El archivo no tiene filas de productos." }], avisos, ignoradas: [] };
  if (filas.length - 1 > MAX_FILAS) {
    return { productos: [], errores: [{ fila: 1, producto: "", mensaje: `Máximo ${MAX_FILAS.toLocaleString("es-ES")} filas por archivo.` }], avisos, ignoradas: [] };
  }

  const cabecera = filas[0].map((c) => c.trim().toLowerCase());
  const indice = {} as Record<Campo, number>;
  for (const [campo, nombres] of Object.entries(COLUMNAS) as [Campo, readonly string[]][]) {
    indice[campo] = cabecera.findIndex((c) => nombres.includes(c));
  }
  const usadas = new Set(Object.values(indice).filter((i) => i >= 0));
  const ignoradas = filas[0].filter((c, i) => c.trim() && !usadas.has(i));
  if (indice.handle < 0 && indice.titulo < 0) {
    return {
      productos: [],
      errores: [{ fila: 1, producto: "", mensaje: "No parece un CSV de productos de Shopify: falta la columna «URL handle» (o «Handle») y «Title»." }],
      avisos,
      ignoradas,
    };
  }
  const val = (f: string[], c: Campo) => (indice[c] >= 0 ? (f[indice[c]] ?? "").trim() : "");

  // Agrupar por handle (las filas de un producto no tienen por qué ir seguidas).
  const grupos = new Map<string, { fila: number; filas: string[][] }>();
  let anterior: string | null = null;
  filas.slice(1).forEach((f, i) => {
    const handle = aHandle(val(f, "handle")) || (val(f, "titulo") ? aHandle(val(f, "titulo")) : anterior);
    if (!handle) {
      errores.push({ fila: i + 2, producto: "", mensaje: "Fila sin «URL handle» ni título: no se sabe a qué producto pertenece." });
      return;
    }
    anterior = handle;
    const g = grupos.get(handle) ?? { fila: i + 2, filas: [] };
    g.filas.push(f);
    grupos.set(handle, g);
  });
  if (grupos.size > MAX_PRODUCTOS) {
    return { productos: [], errores: [{ fila: 1, producto: "", mensaje: `Máximo ${MAX_PRODUCTOS} productos por archivo.` }], avisos, ignoradas };
  }

  const productos: ProductoImportado[] = [];
  for (const [handle, g] of grupos) {
    const base = g.filas.find((f) => val(f, "titulo")) ?? g.filas[0];
    const titulo = val(base, "titulo");
    const nombreAviso = titulo || handle;
    const fallo = (mensaje: string) => errores.push({ fila: g.fila, producto: nombreAviso, mensaje });
    if (!titulo) {
      fallo("La primera fila del producto no tiene título («Title»).");
      continue;
    }

    // Opciones: nombres de la primera fila. «Title / Default Title» = producto sin opciones.
    const nombres = (["opcion1Nombre", "opcion2Nombre", "opcion3Nombre"] as const).map((c) => val(base, c));
    const columnasValor = ["opcion1Valor", "opcion2Valor", "opcion3Valor"] as const;
    const esVariante = (f: string[]) =>
      columnasValor.some((c) => val(f, c)) || Boolean(val(f, "sku")) || Boolean(val(f, "precio"));
    const filasVariante = g.filas.filter(esVariante);
    const sinOpciones =
      nombres.every((n) => !n) ||
      (nombres[0].toLowerCase() === "title" && !nombres[1] && filasVariante.every((f) => ["", "default title"].includes(val(f, "opcion1Valor").toLowerCase())));
    const activas = sinOpciones ? [] : nombres.map((n, i) => ({ n, i })).filter((o) => o.n);

    if (filasVariante.length === 0) {
      fallo("No tiene ninguna variante (falta precio, SKU o valor de opción).");
      continue;
    }
    if (filasVariante.length > 100) {
      fallo(`Tiene ${filasVariante.length} variantes y el máximo es 100.`);
      continue;
    }
    if (sinOpciones && filasVariante.length > 1) {
      fallo("Tiene varias variantes pero ninguna opción (Option1 name).");
      continue;
    }

    const opciones = activas.map((o) => ({ nombre: o.n, valores: [] as string[] }));
    let sinValor = false;
    const seguimiento = g.filas.some((f) => val(f, "seguimiento") !== "");
    const variantes = filasVariante.map((f) => {
      const valores = activas.map((o, k) => {
        const v = val(f, columnasValor[o.i]);
        if (!v) sinValor = true;
        else if (!opciones[k].valores.includes(v)) opciones[k].valores.push(v);
        return v;
      });
      const peso = val(f, "peso");
      const cantidad = val(f, "cantidad");
      return {
        valores,
        precio: val(f, "precio"),
        comparacion: val(f, "comparacion"),
        coste: val(f, "coste"),
        sku: val(f, "sku").slice(0, 255),
        codigoBarras: primerCodigo(val(f, "codigoBarras")),
        cantidad: seguimiento && /^-?\d+(\.0+)?$/.test(cantidad) ? String(Math.trunc(Number(cantidad))) : "",
        venderSinExistencias: val(f, "politica").toLowerCase() === "continue",
        requiereEnvio: booleano(val(f, "envio"), true),
        pesoGramos: peso && Number.isFinite(Number(peso.replace(",", "."))) ? String(Math.round(Number(peso.replace(",", ".")))) : "",
        sujetoImpuestos: booleano(val(f, "impuestos"), true),
        // Se valida más abajo: tiene que ser una URL https y estar entre las imágenes del producto.
        imagen: val(f, "imagenVariante").slice(0, 2048),
      };
    });
    if (sinValor) {
      fallo("Alguna variante no tiene valor para todas sus opciones.");
      continue;
    }
    if (variantes.some((v) => v.precio === "")) {
      fallo("Alguna variante no tiene precio («Price»).");
      continue;
    }

    // Imágenes: todas las filas, ordenadas por posición y sin repetir.
    const imagenes = new Map<string, { url: string; alt: string; pos: number }>();
    g.filas.forEach((f, i) => {
      for (const [col, alt] of [
        [val(f, "imagen"), val(f, "altImagen")],
        [val(f, "imagenVariante"), ""],
      ] as const) {
        if (!col || imagenes.has(col)) continue;
        if (!/^https?:\/\//i.test(col)) {
          avisos.push(`«${nombreAviso}»: se omite una imagen que no es una URL (${col.slice(0, 60)}).`);
          continue;
        }
        const pos = Number(val(f, "posicionImagen")) || 1000 + i;
        imagenes.set(col, { url: col.slice(0, 2048), alt: alt.slice(0, 512), pos });
      }
    });
    const medios = [...imagenes.values()].sort((a, b) => a.pos - b.pos).slice(0, 50).map(({ url, alt }) => ({ url, alt }));
    // La imagen de una variante solo vale si está entre las del producto (no era una URL válida, o sobraba de las 50).
    const urlsMedios = new Set(medios.map((m) => m.url));
    for (const v of variantes) if (v.imagen && !urlsMedios.has(v.imagen)) v.imagen = "";
    if (imagenes.size > 50) avisos.push(`«${nombreAviso}»: solo se importan las 50 primeras imágenes.`);

    const estadoCsv = val(base, "estado").toLowerCase();
    let estado: ProductoEntrada["estado"] = ESTADOS[estadoCsv] ?? "active";
    if (estadoCsv && !ESTADOS[estadoCsv]) avisos.push(`«${nombreAviso}»: estado «${val(base, "estado")}» desconocido; se importa como activo.`);
    if (estado === "active" && val(base, "publicado") && !booleano(val(base, "publicado"), true)) {
      estado = "draft";
      avisos.push(`«${nombreAviso}»: no estaba publicado en la tienda online; se importa como borrador.`);
    }
    if (booleano(val(base, "tarjetaRegalo"), false)) {
      avisos.push(`«${nombreAviso}»: era una tarjeta regalo; se importa como producto normal (Konpify no tiene tarjetas regalo).`);
    }

    const producto = {
      titulo: recortar(titulo, 255, "el título", nombreAviso, avisos),
      descripcion: recortar(descripcionATexto(val(base, "descripcion")), 20000, "la descripción", nombreAviso, avisos),
      estado,
      handle,
      proveedor: val(base, "proveedor").slice(0, 255),
      tipo: val(base, "tipo").slice(0, 255),
      etiquetas: [...new Set(val(base, "etiquetas").split(",").map((t) => t.trim().slice(0, 255)).filter(Boolean))].slice(0, 250),
      seoTitulo: recortar(val(base, "seoTitulo"), 70, "el título SEO", nombreAviso, avisos),
      seoDescripcion: recortar(val(base, "seoDescripcion"), 320, "la descripción SEO", nombreAviso, avisos),
      seguirInventario: seguimiento,
      medios,
      opciones,
      variantes,
      colecciones: [],
      metacampos: {},
    };
    const ok = esquemaProducto.safeParse(producto);
    if (!ok.success) {
      fallo(ok.error.issues[0]?.message ?? "Datos no válidos.");
      continue;
    }
    productos.push({ fila: g.fila, handle, producto: ok.data });
  }
  return { productos, errores, avisos, ignoradas };
}

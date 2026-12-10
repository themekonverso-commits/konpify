import { z } from "zod";
import { aCentimos } from "./formato.ts";

export const ESTADOS_PRODUCTO = ["active", "draft", "archived", "unlisted"] as const;
export type EstadoProducto = (typeof ESTADOS_PRODUCTO)[number];

export const NOMBRE_ESTADO: Record<EstadoProducto, string> = {
  active: "Activo",
  draft: "Borrador",
  archived: "Archivado",
  unlisted: "Oculto",
};

const importe = (obligatorio: boolean, campo: string) =>
  z
    .string()
    .trim()
    .refine((v) => (v === "" ? !obligatorio : aCentimos(v) !== null), {
      error: obligatorio ? `${campo}: escribe un importe válido (ej. 19,99).` : `${campo}: importe no válido.`,
    });

const texto = (max: number) => z.string().trim().max(max);

export const esquemaVariante = z.object({
  valores: z.array(texto(120).min(1)),
  precio: importe(true, "Precio"),
  comparacion: importe(false, "Precio de comparación"),
  coste: importe(false, "Coste"),
  sku: texto(255),
  codigoBarras: texto(255),
  cantidad: z
    .string()
    .trim()
    .refine((v) => v === "" || /^-?\d{1,8}$/.test(v), { error: "La cantidad debe ser un número entero." }),
  venderSinExistencias: z.boolean(),
  requiereEnvio: z.boolean(),
  pesoGramos: z
    .string()
    .trim()
    .refine((v) => v === "" || (/^\d{1,8}$/.test(v) && Number(v) <= 10_000_000), { error: "Peso en gramos no válido." }),
  sujetoImpuestos: z.boolean(),
  /** URL de una de las imágenes del producto (`medios`); vacío o ausente = sin imagen propia. */
  imagen: z.string().trim().max(2048).optional(),
});

export const esquemaProducto = z
  .object({
    id: z.uuid().optional(),
    titulo: texto(255).min(1, { error: "El producto necesita un título." }),
    descripcion: texto(20000),
    estado: z.enum(ESTADOS_PRODUCTO),
    handle: texto(255),
    proveedor: texto(255),
    tipo: texto(255),
    etiquetas: z.array(texto(255).min(1)).max(250),
    seoTitulo: texto(70),
    seoDescripcion: texto(320),
    seguirInventario: z.boolean(),
    medios: z
      .array(
        z.object({
          url: z.url({ protocol: /^https?$/, error: "Cada imagen debe ser una URL que empiece por https://" }).max(2048),
          alt: texto(512),
        }),
      )
      .max(50),
    opciones: z
      .array(
        z.object({
          nombre: texto(60).min(1, { error: "Cada opción necesita un nombre (ej. Talla)." }),
          valores: z.array(texto(120).min(1)).min(1, { error: "Cada opción necesita al menos un valor." }).max(100),
        }),
      )
      .max(3, { error: "Máximo 3 opciones." }),
    variantes: z.array(esquemaVariante).min(1).max(100, { error: "Máximo 100 variantes por producto." }),
    colecciones: z.array(z.uuid()).max(250),
    metacampos: z.record(z.uuid(), z.string().max(65535)),
  })
  .superRefine((p, ctx) => {
    const nombres = p.opciones.map((o) => o.nombre.toLowerCase());
    if (new Set(nombres).size !== nombres.length) {
      ctx.addIssue({ code: "custom", message: "Hay dos opciones con el mismo nombre." });
    }
    for (const o of p.opciones) {
      const v = o.valores.map((x) => x.toLowerCase());
      if (new Set(v).size !== v.length) ctx.addIssue({ code: "custom", message: `La opción «${o.nombre}» repite un valor.` });
    }
    // Como en Shopify, no hace falta que estén todas las combinaciones (un CSV puede traer
    // solo algunas), pero cada variante tiene que ser una combinación válida y no repetirse.
    const recibidas = p.variantes.map((v) => v.valores.join(" / "));
    if (new Set(recibidas).size !== recibidas.length) {
      ctx.addIssue({ code: "custom", message: "Hay dos variantes con la misma combinación de opciones." });
    }
    const urls = new Set(p.medios.map((m) => m.url));
    for (const v of p.variantes) {
      if (v.imagen && !urls.has(v.imagen)) {
        ctx.addIssue({ code: "custom", message: `La imagen de la variante «${v.valores.join(" / ") || "Default Title"}» tiene que ser una de las imágenes del producto.` });
      }
    }
    const validas = p.opciones.length
      ? p.variantes.every((v) => v.valores.length === p.opciones.length && v.valores.every((x, i) => p.opciones[i].valores.includes(x)))
      : p.variantes.length === 1 && p.variantes[0].valores.length === 0;
    if (!validas) {
      ctx.addIssue({ code: "custom", message: "Las variantes no coinciden con las opciones. Vuelve a generarlas." });
    }
  });

export type ProductoEntrada = z.infer<typeof esquemaProducto>;

// Colecciones -------------------------------------------------------------------

const TEXTO = ["EQUALS", "NOT_EQUALS", "STARTS_WITH", "ENDS_WITH", "CONTAINS", "NOT_CONTAINS"] as const;
const NUMERO = ["EQUALS", "NOT_EQUALS", "GREATER_THAN", "LESS_THAN"] as const;

/** Misma matriz que el CHECK de collection_rules (migración del catálogo). */
export const RELACIONES_POR_COLUMNA = {
  TITLE: TEXTO,
  TYPE: TEXTO,
  VENDOR: TEXTO,
  VARIANT_TITLE: TEXTO,
  TAG: ["EQUALS", "NOT_EQUALS"],
  VARIANT_PRICE: NUMERO,
  VARIANT_COMPARE_AT_PRICE: [...NUMERO, "IS_SET", "IS_NOT_SET"],
  VARIANT_WEIGHT: NUMERO,
  VARIANT_INVENTORY: NUMERO,
  IS_PRICE_REDUCED: ["IS_SET", "IS_NOT_SET"],
} as const satisfies Record<string, readonly string[]>;

export type ColumnaRegla = keyof typeof RELACIONES_POR_COLUMNA;
export const COLUMNAS = Object.keys(RELACIONES_POR_COLUMNA) as ColumnaRegla[];

export const NOMBRE_COLUMNA: Record<ColumnaRegla, string> = {
  TITLE: "Título del producto",
  TYPE: "Tipo de producto",
  VENDOR: "Proveedor",
  TAG: "Etiqueta",
  VARIANT_TITLE: "Título de la variante",
  VARIANT_PRICE: "Precio",
  VARIANT_COMPARE_AT_PRICE: "Precio de comparación",
  VARIANT_WEIGHT: "Peso (g)",
  VARIANT_INVENTORY: "Existencias",
  IS_PRICE_REDUCED: "Precio rebajado",
};

export const NOMBRE_RELACION: Record<string, string> = {
  EQUALS: "es igual a",
  NOT_EQUALS: "no es igual a",
  STARTS_WITH: "empieza por",
  ENDS_WITH: "termina en",
  CONTAINS: "contiene",
  NOT_CONTAINS: "no contiene",
  GREATER_THAN: "es mayor que",
  LESS_THAN: "es menor que",
  IS_SET: "sí",
  IS_NOT_SET: "no",
};

export const sinValor = (relacion: string) => relacion === "IS_SET" || relacion === "IS_NOT_SET";
export const esNumerica = (c: ColumnaRegla) =>
  c === "VARIANT_PRICE" || c === "VARIANT_COMPARE_AT_PRICE" || c === "VARIANT_WEIGHT" || c === "VARIANT_INVENTORY";

export const COLUMNAS_METACAMPO = ["PRODUCT_METAFIELD_DEFINITION", "VARIANT_METAFIELD_DEFINITION"] as const;
export const esColumnaMetacampo = (c: string) => (COLUMNAS_METACAMPO as readonly string[]).includes(c);
export const RELACIONES_METACAMPO = [...TEXTO, "GREATER_THAN", "LESS_THAN"] as const;

/** Relaciones que tiene sentido ofrecer para un metacampo según su tipo. */
export function relacionesDeMetacampo(tipo: string): readonly string[] {
  if (tipo === "number_integer" || tipo === "number_decimal") return NUMERO;
  if (tipo === "boolean") return ["EQUALS"];
  return TEXTO;
}

export const ORDENES = ["MANUAL", "ALPHA_ASC", "ALPHA_DESC", "PRICE_ASC", "PRICE_DESC", "CREATED_DESC", "CREATED"] as const;
export const NOMBRE_ORDEN: Record<(typeof ORDENES)[number], string> = {
  MANUAL: "Manual",
  ALPHA_ASC: "Alfabético (A-Z)",
  ALPHA_DESC: "Alfabético (Z-A)",
  PRICE_ASC: "Precio: de menor a mayor",
  PRICE_DESC: "Precio: de mayor a menor",
  CREATED_DESC: "Más recientes primero",
  CREATED: "Más antiguos primero",
};

export const esquemaColeccion = z
  .object({
    id: z.uuid().optional(),
    titulo: texto(255).min(1, { error: "La colección necesita un título." }),
    descripcion: texto(20000),
    tipo: z.enum(["manual", "smart"]),
    disyuntiva: z.boolean(),
    orden: z.enum(ORDENES),
    handle: texto(255),
    imagen: z.union([z.literal(""), z.url({ protocol: /^https?$/, error: "La imagen debe ser una URL https." }).max(2048)]),
    seoTitulo: texto(70),
    seoDescripcion: texto(320),
    reglas: z
      .array(
        z.object({
          columna: z.enum([...COLUMNAS, ...COLUMNAS_METACAMPO] as unknown as [string, ...string[]]),
          relacion: z.string(),
          condicion: texto(255),
          definicion: z.uuid().optional(),
        }),
      )
      .max(60, { error: "Máximo 60 condiciones." }),
    productos: z.array(z.uuid()).max(5000),
  })
  .superRefine((c, ctx) => {
    if (c.tipo === "smart" && c.reglas.length === 0) {
      ctx.addIssue({ code: "custom", message: "Una colección automática necesita al menos una condición." });
    }
    for (const r of c.tipo === "smart" ? c.reglas : []) {
      if (esColumnaMetacampo(r.columna)) {
        if (!r.definicion) ctx.addIssue({ code: "custom", message: "Elige el metacampo de la condición." });
        if (!(RELACIONES_METACAMPO as readonly string[]).includes(r.relacion)) ctx.addIssue({ code: "custom", message: "Relación no válida para un metacampo." });
        if (!r.condicion) ctx.addIssue({ code: "custom", message: "Falta el valor de la condición del metacampo." });
        continue;
      }
      const validas: readonly string[] = RELACIONES_POR_COLUMNA[r.columna as ColumnaRegla];
      if (!validas.includes(r.relacion)) {
        ctx.addIssue({ code: "custom", message: `«${NOMBRE_COLUMNA[r.columna as ColumnaRegla]}» no admite «${NOMBRE_RELACION[r.relacion] ?? r.relacion}».` });
      } else if (!sinValor(r.relacion) && r.columna !== "IS_PRICE_REDUCED") {
        if (!r.condicion) ctx.addIssue({ code: "custom", message: `Falta el valor de «${NOMBRE_COLUMNA[r.columna as ColumnaRegla]}».` });
        else if (esNumerica(r.columna as ColumnaRegla) && !/^-?\d+([.,]\d+)?$/.test(r.condicion)) {
          ctx.addIssue({ code: "custom", message: `«${NOMBRE_COLUMNA[r.columna as ColumnaRegla]}» necesita un número.` });
        }
      }
    }
  });

export type ColeccionEntrada = z.infer<typeof esquemaColeccion>;
export type VarianteEntrada = z.infer<typeof esquemaVariante>;

/**
 * Tipos de metacampo: catálogo, validación y (de)serialización.
 * El valor se guarda siempre como texto (como en la API de referencia):
 *   número "42" · booleano "true" · lista '["a","b"]' · dinero '{"amount":"12.50","currency_code":"EUR"}'
 *   valoración '{"value":"4","scale_min":"1","scale_max":"5"}' · referencia: el id (uuid) del recurso.
 * Sin dependencias de servidor: lo usan el panel (cliente), las acciones y la API.
 */

export const TIPOS_BASE = [
  "single_line_text_field",
  "multi_line_text_field",
  "rich_text_field",
  "number_integer",
  "number_decimal",
  "boolean",
  "date",
  "date_time",
  "color",
  "url",
  "json",
  "rating",
  "money",
  "file_reference",
  "product_reference",
  "collection_reference",
  "variant_reference",
  "metaobject_reference",
] as const;

export type TipoBase = (typeof TIPOS_BASE)[number];

/** Tipos que admiten versión «lista». */
export const ADMITEN_LISTA: TipoBase[] = [
  "single_line_text_field",
  "number_integer",
  "number_decimal",
  "date",
  "color",
  "url",
  "file_reference",
  "product_reference",
  "collection_reference",
  "variant_reference",
  "metaobject_reference",
];

export type TipoMetacampo = TipoBase | `list.${TipoBase}`;

export const TODOS_LOS_TIPOS: TipoMetacampo[] = [...TIPOS_BASE, ...ADMITEN_LISTA.map((t) => `list.${t}` as const)];

export const NOMBRE_TIPO: Record<TipoBase, string> = {
  single_line_text_field: "Texto de una línea",
  multi_line_text_field: "Texto de varias líneas",
  rich_text_field: "Texto con párrafos",
  number_integer: "Número entero",
  number_decimal: "Número decimal",
  boolean: "Verdadero o falso",
  date: "Fecha",
  date_time: "Fecha y hora",
  color: "Color",
  url: "URL",
  json: "JSON",
  rating: "Valoración",
  money: "Dinero",
  file_reference: "Archivo (URL)",
  product_reference: "Producto",
  collection_reference: "Colección",
  variant_reference: "Variante de producto",
  metaobject_reference: "Metaobjeto",
};

export const esLista = (t: string): t is `list.${TipoBase}` => t.startsWith("list.");
export const tipoBase = (t: string) => (esLista(t) ? t.slice(5) : t) as TipoBase;
export const esReferencia = (t: string) => tipoBase(t).endsWith("_reference") && tipoBase(t) !== "file_reference";
export const nombreTipo = (t: string) => `${NOMBRE_TIPO[tipoBase(t)] ?? t}${esLista(t) ? " (lista)" : ""}`;

/** Validaciones admitidas (subconjunto de las de referencia). */
export type Validaciones = {
  min?: string; // números: valor mínimo · textos: longitud mínima
  max?: string; // números: valor máximo · textos: longitud máxima
  choices?: string[]; // texto de una línea: valores permitidos
  list_min?: string;
  list_max?: string;
  scale_max?: string; // valoración: máximo de la escala (mínimo 0)
};

export type Resultado = { ok: true; valor: string } | { ok: false; error: string };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function validarUno(tipo: TipoBase, crudo: string, v: Validaciones, nombre: string): Resultado {
  const t = crudo.trim();
  const mal = (error: string): Resultado => ({ ok: false, error: `${nombre}: ${error}` });
  const num = (x?: string) => (x === undefined || x === "" ? undefined : Number(x));

  switch (tipo) {
    case "single_line_text_field":
    case "multi_line_text_field":
    case "rich_text_field": {
      const texto = tipo === "single_line_text_field" ? t : crudo.replace(/\r\n/g, "\n").trim();
      if (tipo === "single_line_text_field" && /\n/.test(texto)) return mal("solo admite una línea.");
      const min = num(v.min);
      const max = num(v.max) ?? (tipo === "single_line_text_field" ? 255 : 65535);
      if (min !== undefined && texto.length < min) return mal(`mínimo ${min} caracteres.`);
      if (texto.length > max) return mal(`máximo ${max} caracteres.`);
      if (v.choices?.length && !v.choices.includes(texto)) return mal(`debe ser uno de: ${v.choices.join(", ")}.`);
      return { ok: true, valor: texto };
    }
    case "number_integer":
    case "number_decimal": {
      const normal = t.replace(",", ".");
      const patron = tipo === "number_integer" ? /^-?\d{1,15}$/ : /^-?\d{1,15}(\.\d{1,9})?$/;
      if (!patron.test(normal)) return mal(tipo === "number_integer" ? "debe ser un número entero." : "debe ser un número.");
      const n = Number(normal);
      if (num(v.min) !== undefined && n < num(v.min)!) return mal(`mínimo ${v.min}.`);
      if (num(v.max) !== undefined && n > num(v.max)!) return mal(`máximo ${v.max}.`);
      return { ok: true, valor: String(n) };
    }
    case "boolean":
      if (!["true", "false"].includes(t)) return mal("debe ser verdadero o falso.");
      return { ok: true, valor: t };
    case "date":
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t) || Number.isNaN(Date.parse(`${t}T00:00:00Z`))) return mal("fecha no válida (AAAA-MM-DD).");
      return { ok: true, valor: t };
    case "date_time": {
      const d = new Date(t);
      if (!t || Number.isNaN(d.getTime())) return mal("fecha y hora no válidas.");
      return { ok: true, valor: d.toISOString() };
    }
    case "color":
      if (!/^#[0-9a-f]{6}$/i.test(t)) return mal("color en formato #RRGGBB.");
      return { ok: true, valor: t.toLowerCase() };
    case "url":
    case "file_reference":
      try {
        const u = new URL(t);
        if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error();
        if (t.length > 2048) return mal("URL demasiado larga.");
        return { ok: true, valor: u.toString() };
      } catch {
        return mal("URL no válida (debe empezar por https://).");
      }
    case "json":
      try {
        return { ok: true, valor: JSON.stringify(JSON.parse(t)) };
      } catch {
        return mal("JSON no válido.");
      }
    case "rating": {
      const escala = num(v.scale_max) ?? 5;
      const n = Number(t.replace(",", "."));
      if (t === "" || Number.isNaN(n) || n < 0 || n > escala) return mal(`valoración entre 0 y ${escala}.`);
      return { ok: true, valor: JSON.stringify({ value: String(n), scale_min: "0", scale_max: String(escala) }) };
    }
    case "money": {
      let importe = t;
      let moneda = "EUR";
      try {
        const o = JSON.parse(t) as { amount?: string; currency_code?: string };
        importe = String(o.amount ?? "");
        moneda = String(o.currency_code ?? "EUR");
      } catch {
        /* texto plano «12,50» */
      }
      const normal = importe.replace(",", ".");
      if (!/^\d{1,13}(\.\d{1,2})?$/.test(normal)) return mal("importe no válido (ej. 12,50).");
      if (!/^[A-Z]{3}$/.test(moneda)) return mal("moneda no válida.");
      return { ok: true, valor: JSON.stringify({ amount: Number(normal).toFixed(2), currency_code: moneda }) };
    }
    case "product_reference":
    case "collection_reference":
    case "variant_reference":
    case "metaobject_reference":
      if (!UUID.test(t)) return mal("referencia no válida.");
      return { ok: true, valor: t.toLowerCase() };
  }
}

/**
 * Valida un valor según su tipo. Para listas, `crudo` es un JSON con un array de textos.
 * Devuelve el valor normalizado listo para guardar, o el error para el usuario.
 * Un valor vacío se indica con { ok: true, valor: "" } (el llamador decide si borrarlo).
 */
export function validarValor(tipo: string, crudo: string, validaciones: Validaciones = {}, nombre = "Valor"): Resultado {
  if (!TODOS_LOS_TIPOS.includes(tipo as TipoMetacampo)) return { ok: false, error: `${nombre}: tipo desconocido.` };
  const base = tipoBase(tipo);

  if (!esLista(tipo)) {
    if (crudo.trim() === "") return { ok: true, valor: "" };
    return validarUno(base, crudo, validaciones, nombre);
  }

  let lista: unknown;
  try {
    lista = crudo.trim() === "" ? [] : JSON.parse(crudo);
  } catch {
    return { ok: false, error: `${nombre}: lista no válida.` };
  }
  if (!Array.isArray(lista)) return { ok: false, error: `${nombre}: lista no válida.` };
  const elementos = lista.map((x) => String(x)).filter((x) => x.trim() !== "");
  if (elementos.length === 0) return { ok: true, valor: "" };
  const min = validaciones.list_min ? Number(validaciones.list_min) : undefined;
  const max = validaciones.list_max ? Number(validaciones.list_max) : 128;
  if (min !== undefined && elementos.length < min) return { ok: false, error: `${nombre}: mínimo ${min} elementos.` };
  if (elementos.length > max) return { ok: false, error: `${nombre}: máximo ${max} elementos.` };

  const normalizados: (string | number)[] = [];
  for (const e of elementos) {
    const r = validarUno(base, e, validaciones, nombre);
    if (!r.ok) return r;
    normalizados.push(base.startsWith("number_") ? Number(r.valor) : r.valor);
  }
  return { ok: true, valor: JSON.stringify(normalizados) };
}

/** Valor guardado → valor tipado para la API (números, booleanos, objetos y listas ya interpretados). */
export function interpretarValor(tipo: string, valor: string): unknown {
  const base = tipoBase(tipo);
  try {
    if (esLista(tipo)) return JSON.parse(valor);
    if (base === "number_integer" || base === "number_decimal") return Number(valor);
    if (base === "boolean") return valor === "true";
    if (base === "json" || base === "money" || base === "rating") return JSON.parse(valor);
  } catch {
    return null;
  }
  return valor;
}

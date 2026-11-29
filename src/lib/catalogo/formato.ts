/**
 * Dinero y texto del catálogo. Sin dependencias de servidor: lo usan también
 * los componentes de cliente.
 */

/** «12,50», «12.50», «1.234,5» o «12» → céntimos. null si no es un importe válido. */
export function aCentimos(texto: string): number | null {
  const limpio = texto.trim().replace(/\s|€|\$/g, "");
  if (limpio === "") return null;
  // Formato español: la coma es siempre decimal y el punto separa miles,
  // salvo un único punto con 1-2 decimales al final («12.50»), que se acepta como decimal.
  let normal: string;
  if (limpio.includes(",")) normal = limpio.replace(/\./g, "").replace(",", ".");
  else if (/^\d+\.\d{1,2}$/.test(limpio)) normal = limpio;
  else normal = limpio.replace(/\./g, "");
  if (!/^\d+(\.\d{1,2})?$/.test(normal)) return null;
  const [entero, decimales = ""] = normal.split(".");
  return Number(entero) * 100 + Number(decimales.padEnd(2, "0"));
}

/** Céntimos → texto editable («12,50»). */
export function centimosATexto(centimos: number | null | undefined): string {
  if (centimos === null || centimos === undefined) return "";
  const entero = Math.floor(centimos / 100);
  const resto = String(centimos % 100).padStart(2, "0");
  return `${entero},${resto}`;
}

export function formatoDinero(centimos: number, moneda = "EUR", idioma = "es-ES"): string {
  return new Intl.NumberFormat(idioma, { style: "currency", currency: moneda }).format(centimos / 100);
}

/** «Camiseta de Algodón» → «camiseta-de-algodon» */
export function aHandle(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 255)
    .replace(/-+$/g, "");
}

function escaparHtml(texto: string) {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** Texto con párrafos separados por línea en blanco → HTML seguro. */
export function textoAHtml(texto: string): string {
  return texto
    .replace(/\r\n/g, "\n")
    .split(/\n{2,}/)
    .map((p) => p.trim())
    .filter(Boolean)
    .map((p) => `<p>${escaparHtml(p).replace(/\n/g, "<br>")}</p>`)
    .join("");
}

/** HTML guardado → texto editable (inversa de textoAHtml). */
export function htmlATexto(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p>/gi, "\n\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .trim();
}

/** Producto cartesiano de los valores de las opciones: [["S","M"],["Rojo"]] → [["S","Rojo"],["M","Rojo"]]. */
export function combinaciones(valores: string[][]): string[][] {
  return valores.reduce<string[][]>((acc, lista) => acc.flatMap((c) => lista.map((v) => [...c, v])), [[]]);
}

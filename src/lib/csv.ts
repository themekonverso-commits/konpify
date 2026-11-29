/**
 * CSV para abrir en Excel o Numbers en español: separador «;», BOM UTF-8, saltos CRLF
 * y protección contra inyección de fórmulas (una celda que empieza por = + - @ o un
 * tabulador se prefija con ' para que la hoja de cálculo la trate como texto).
 */
export function celdaCsv(valor: unknown): string {
  if (valor === null || valor === undefined) return "";
  let t = Array.isArray(valor) ? valor.join(", ") : String(valor);
  if (/^[=+\-@\t\r]/.test(t)) t = `'${t}`;
  return /[;"\r\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
}

export function aCsv(cabecera: string[], filas: unknown[][]): string {
  return "﻿" + [cabecera, ...filas].map((f) => f.map(celdaCsv).join(";")).join("\r\n") + "\r\n";
}

/** Céntimos → «12,50» (coma decimal, sin símbolo: la moneda va en su columna). */
export function importeCsv(centimos: number | string | null): string {
  if (centimos === null) return "";
  const n = Number(centimos);
  const signo = n < 0 ? "-" : "";
  const a = Math.abs(n);
  return `${signo}${Math.floor(a / 100)},${String(a % 100).padStart(2, "0")}`;
}

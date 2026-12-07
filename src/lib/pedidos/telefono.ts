/** Teléfonos de los pedidos por la API (sin dependencias: lo usan también las pruebas). */

const PREFIJOS: Record<string, { prefijo: string; digitos: number }> = {
  ES: { prefijo: "34", digitos: 9 },
  CO: { prefijo: "57", digitos: 10 },
  MX: { prefijo: "52", digitos: 10 },
};

/**
 * Teléfono a E.164: quita espacios, guiones, puntos y paréntesis; «00» pasa a «+». Sin prefijo,
 * se añade el del país (España, Colombia y México) si la longitud cuadra. Si no, null.
 */
export function telefonoE164(valor: string, pais?: string | null): string | null {
  let t = valor.trim().replace(/[\s\-.()]/g, "");
  if (t.startsWith("00")) t = `+${t.slice(2)}`;
  if (!t.startsWith("+")) {
    const p = pais ? PREFIJOS[pais.toUpperCase()] : undefined;
    if (!p || !/^\d+$/.test(t) || t.length !== p.digitos) return null;
    t = `+${p.prefijo}${t}`;
  }
  return /^\+[1-9][0-9]{6,14}$/.test(t) ? t : null;
}

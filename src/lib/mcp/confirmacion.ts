import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Confirmación de acciones delicadas sin guardar estado: la primera llamada devuelve un
 * resumen y un código firmado (HMAC) atado a la herramienta, sus argumentos exactos, la clave
 * MCP y 10 minutos. Solo con ese código vuelve a ejecutarse. Si cambia cualquier argumento,
 * el código deja de valer y hay que volver a confirmar.
 */
const VIGENCIA_MS = 10 * 60 * 1000;

function secreto(): Buffer {
  const maestra = process.env.KONPIFY_CLAVE_MAESTRA;
  if (!maestra) throw new Error("Falta KONPIFY_CLAVE_MAESTRA.");
  return createHash("sha256").update(`konpify-mcp-confirmacion:${maestra}`).digest();
}

/** JSON estable: mismas claves en el mismo orden, sin el propio código de confirmación. */
function huella(herramienta: string, clave: string, args: Record<string, unknown>): string {
  const ordenar = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(ordenar) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, ordenar((v as Record<string, unknown>)[k])])) : v;
  const resto = Object.fromEntries(Object.entries(args).filter(([k]) => k !== "confirmacion"));
  return createHash("sha256").update(JSON.stringify([herramienta, clave, ordenar(resto)])).digest("base64url");
}

export function crearConfirmacion(herramienta: string, clave: string, args: Record<string, unknown>): string {
  const caduca = Date.now() + VIGENCIA_MS;
  const cuerpo = `${caduca}.${huella(herramienta, clave, args)}`;
  const firma = createHmac("sha256", secreto()).update(cuerpo).digest("base64url");
  return `${caduca}.${firma}`;
}

export function confirmacionValida(token: unknown, herramienta: string, clave: string, args: Record<string, unknown>): boolean {
  if (typeof token !== "string" || !/^\d{13}\.[A-Za-z0-9_-]{43}$/.test(token)) return false;
  const [caduca, firma] = token.split(".");
  if (Number(caduca) < Date.now()) return false;
  const esperada = createHmac("sha256", secreto()).update(`${caduca}.${huella(herramienta, clave, args)}`).digest();
  const recibida = Buffer.from(firma, "base64url");
  return recibida.length === esperada.length && timingSafeEqual(recibida, esperada);
}

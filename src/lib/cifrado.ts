import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Cifrado de secretos en reposo (secretos de webhooks y, en el bloque 6, claves
 * de Stripe): AES-256-GCM con la clave maestra KONPIFY_CLAVE_MAESTRA (32 bytes
 * en base64), que solo existe en variables de entorno del servidor.
 * Formato guardado: "v1:<iv>:<etiqueta>:<cifrado>" en base64url.
 */

function claveMaestra(): Buffer {
  const b64 = process.env.KONPIFY_CLAVE_MAESTRA;
  if (!b64) throw new Error("Falta KONPIFY_CLAVE_MAESTRA (32 bytes en base64). Genérala con: openssl rand -base64 32");
  const clave = Buffer.from(b64, "base64");
  if (clave.length !== 32) throw new Error("KONPIFY_CLAVE_MAESTRA debe tener exactamente 32 bytes.");
  return clave;
}

export function cifrar(texto: string, clave: Buffer = claveMaestra()): string {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", clave, iv);
  const datos = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  const etiqueta = cifrador.getAuthTag();
  return ["v1", iv.toString("base64url"), etiqueta.toString("base64url"), datos.toString("base64url")].join(":");
}

export function descifrar(guardado: string, clave: Buffer = claveMaestra()): string {
  const [version, iv, etiqueta, datos] = guardado.split(":");
  if (version !== "v1" || !iv || !etiqueta || !datos) throw new Error("Formato de secreto cifrado no válido.");
  const descifrador = createDecipheriv("aes-256-gcm", clave, Buffer.from(iv, "base64url"));
  descifrador.setAuthTag(Buffer.from(etiqueta, "base64url"));
  return Buffer.concat([descifrador.update(Buffer.from(datos, "base64url")), descifrador.final()]).toString("utf8");
}

/** Firma de un aviso: HMAC-SHA256 de "<marca de tiempo>.<cuerpo>" con el secreto del endpoint. */
export function firmar(secreto: string, marca: number, cuerpo: string): string {
  return createHmac("sha256", secreto).update(`${marca}.${cuerpo}`).digest("hex");
}

/** Comprueba una firma en tiempo constante (para quien recibe los avisos; ver docs/API.md). */
export function firmaValida(secreto: string, marca: number, cuerpo: string, firma: string, toleranciaSeg = 300): boolean {
  if (Math.abs(Date.now() / 1000 - marca) > toleranciaSeg) return false;
  const esperada = Buffer.from(firmar(secreto, marca, cuerpo), "hex");
  const recibida = Buffer.from(firma, "hex");
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}

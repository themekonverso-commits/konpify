/**
 * Verificación del token de sesión de Clerk del repartidor (cabecera X-Courier-Token).
 *
 * Sin dependencias (solo node:crypto) para poder probarlo. Konpify comprueba el token él mismo con
 * las claves públicas (JWKS) de la instancia de Clerk de la app de reparto, guardadas en los ajustes
 * de reparto de la tienda: no se fía de lo que diga el servidor de la app.
 *
 * Se comprueba: firma RS256 con la clave `kid` del JWKS, emisor (`iss`), caducidad (`exp`, `nbf`) y,
 * si el token trae `azp`, que sea una de las partes autorizadas de la tienda.
 */
import { createPublicKey, verify, type JsonWebKey } from "node:crypto";

export type Jwk = JsonWebKey & { kid?: string; alg?: string; use?: string };
export type Jwks = { keys: Jwk[] };

export type AjustesToken = {
  /** Emisor esperado, p. ej. https://algo.clerk.accounts.dev */
  emisor: string;
  /** Orígenes de la app autorizados (claim `azp`). Vacío = no se comprueba. */
  partes: string[];
  /** Segundos de margen de reloj. */
  margen?: number;
  /** Para las pruebas. */
  ahora?: number;
};

export type Repartidor = { clerkId: string; email: string | null; emailVerificado: boolean };

export class ErrorToken extends Error {}

function decodificar(parte: string): unknown {
  try {
    return JSON.parse(Buffer.from(parte, "base64url").toString("utf8"));
  } catch {
    throw new ErrorToken("El token no se puede leer.");
  }
}

/** Devuelve quién es el repartidor si el token es válido; si no, lanza ErrorToken. */
export function verificarToken(token: string, jwks: Jwks, ajustes: AjustesToken): Repartidor {
  if (typeof token !== "string" || token.length > 8192) throw new ErrorToken("Token no válido.");
  const partes = token.split(".");
  if (partes.length !== 3 || partes.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) throw new ErrorToken("Token no válido.");

  const cabecera = decodificar(partes[0]) as { alg?: string; kid?: string };
  // Solo RS256: nunca «none» ni algoritmos simétricos.
  if (cabecera?.alg !== "RS256" || typeof cabecera.kid !== "string") throw new ErrorToken("Algoritmo de firma no admitido.");
  const jwk = jwks.keys.find((k) => k.kid === cabecera.kid && k.kty === "RSA" && (!k.use || k.use === "sig"));
  if (!jwk) throw new ErrorToken("clave_desconocida");

  let valido = false;
  try {
    const clave = createPublicKey({ key: jwk, format: "jwk" });
    valido = verify("RSA-SHA256", Buffer.from(`${partes[0]}.${partes[1]}`), clave, Buffer.from(partes[2], "base64url"));
  } catch {
    valido = false;
  }
  if (!valido) throw new ErrorToken("La firma del token no es válida.");

  const c = decodificar(partes[1]) as Record<string, unknown>;
  const ahora = ajustes.ahora ?? Math.floor(Date.now() / 1000);
  const margen = ajustes.margen ?? 10;
  if (typeof c.iss !== "string" || c.iss !== ajustes.emisor) throw new ErrorToken("El token es de otra aplicación.");
  if (typeof c.exp !== "number" || c.exp + margen < ahora) throw new ErrorToken("La sesión ha caducado.");
  if (typeof c.nbf === "number" && c.nbf - margen > ahora) throw new ErrorToken("El token aún no es válido.");
  if (typeof c.azp === "string" && ajustes.partes.length > 0 && !ajustes.partes.includes(c.azp)) {
    throw new ErrorToken("El token viene de un origen no autorizado.");
  }
  if (typeof c.sub !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(c.sub)) throw new ErrorToken("El token no dice quién eres.");

  const email = typeof c.email === "string" && c.email.length <= 254 ? c.email : null;
  return { clerkId: c.sub, email, emailVerificado: c.email_verified === true || c.email_verified === "true" };
}

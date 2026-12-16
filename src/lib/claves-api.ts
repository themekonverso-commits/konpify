import "server-only";

import { createHash, randomBytes } from "node:crypto";

export type TipoClave = "read" | "server" | "public" | "mcp_read" | "mcp_write" | "server_reparto";

const PREFIJO: Record<TipoClave, string> = { read: "kp_read_", server: "kp_srv_", public: "kp_pub_", mcp_read: "kp_mcp_", mcp_write: "kp_mcp_", server_reparto: "kp_srv_" };

/**
 * Genera una clave de API: 32 bytes aleatorios (256 bits) en base64url.
 * Se guarda solo su SHA-256 (con esa entropía no hace falta un hash lento)
 * y un prefijo visible para reconocerla. La clave completa se muestra una vez.
 */
export function generarClave(tipo: TipoClave) {
  const secreto = randomBytes(32).toString("base64url");
  const clave = `${PREFIJO[tipo]}${secreto}`;
  return { clave, prefijo: clave.slice(0, PREFIJO[tipo].length + 6), hash: hashClave(clave) };
}

export function hashClave(clave: string): string {
  return createHash("sha256").update(clave, "utf8").digest("hex");
}

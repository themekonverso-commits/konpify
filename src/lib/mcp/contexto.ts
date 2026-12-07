import "server-only";

import { hashClave } from "@/lib/claves-api";
import { sql } from "@/lib/db/cliente";
import { comoApi } from "@/lib/db/contextos";
import type { Tx } from "@/lib/db/sesion";
import { dentroDelLimite } from "@/lib/api/http";

export type ContextoMcp = {
  clave: string;
  tienda: string;
  usuario: string;
  email: string;
  alcances: string[];
  nombreTienda: string;
  moneda: string;
  idioma: string;
  zona: string;
  /** Origen público de Konpify (https://…), para construir URLs como las de las imágenes subidas. */
  origen: string;
};

export class ErrorMcpAuth extends Error {
  constructor(
    public estado: number,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

/** Autentica la petición con una clave MCP (kp_mcp_…). Actúa como la persona que la creó. */
export async function autenticarMcp(req: Request): Promise<ContextoMcp> {
  const auth = req.headers.get("authorization");
  const clave = auth?.startsWith("Bearer ") ? auth.slice(7).trim() : req.headers.get("x-konpify-key")?.trim();
  if (!clave || !/^kp_mcp_[A-Za-z0-9_-]{20,100}$/.test(clave)) {
    throw new ErrorMcpAuth(401, "Falta la clave MCP (kp_mcp_…) en la cabecera Authorization: Bearer.");
  }
  const hash = hashClave(clave);
  // Más bajo que la API pública: un asistente no necesita más de 120 llamadas por minuto.
  if (!dentroDelLimite(`mcp:${hash}`, 120)) throw new ErrorMcpAuth(429, "Demasiadas peticiones. Espera un minuto.");
  const [fila] = await comoApi(null, (tx) =>
    tx<{ key_id: string; store_id: string; user_id: string; email: string; scopes: string[]; store_name: string; currency: string; locale: string; timezone: string }[]>`
      select * from public.verificar_clave_mcp(${hash})`,
  );
  if (!fila) throw new ErrorMcpAuth(401, "La clave MCP no es válida, se ha revocado o su dueña ya no es miembro de la tienda.");
  return {
    clave: fila.key_id,
    tienda: fila.store_id,
    usuario: fila.user_id,
    email: fila.email,
    alcances: fila.scopes,
    nombreTienda: fila.store_name,
    moneda: fila.currency,
    idioma: fila.locale,
    zona: fila.timezone,
    origen: new URL(req.url).origin,
  };
}

/** Transacción como la persona dueña de la clave: rol authenticated, RLS y comprobaciones del panel. */
export function comoClave<T>(ctx: ContextoMcp, fn: (tx: Tx) => Promise<T>): Promise<T> {
  const claims = JSON.stringify({ sub: ctx.usuario, email: ctx.email, role: "authenticated" });
  return sql().begin(async (tx) => {
    await tx`select set_config('request.jwt.claims', ${claims}, true)`;
    await tx`set local role authenticated`;
    return fn(tx);
  }) as Promise<T>;
}

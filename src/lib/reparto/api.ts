import "server-only";

import { autenticar, ErrorApi } from "@/lib/api/http";
import { comoServicio } from "@/lib/db/contextos";
import type { Tx } from "@/lib/db/sesion";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { ErrorToken, verificarToken, type Jwks, type Repartidor } from "./token";

/**
 * Piezas comunes de /api/v1/reparto.
 *
 * Cada petición trae dos credenciales: la clave de servidor de la app (alcance `reparto`), que dice de
 * qué tienda es, y el token de sesión de Clerk del repartidor (X-Courier-Token), que dice quién es.
 */

export type ContextoReparto = { tienda: string; repartidor: string; clerk: Repartidor };

type Ajustes = { clerk_issuer: string | null; clerk_jwks_url: string | null; clerk_authorized_parties: string[] };

// JWKS en memoria: una hora, y como mucho una recarga por minuto si aparece una clave desconocida.
const cacheJwks = new Map<string, { jwks: Jwks; leido: number }>();
const HORA = 3_600_000;

async function leerJwks(url: string, forzar: boolean): Promise<Jwks> {
  // Solo en desarrollo: JWKS escrito en una variable, para probar sin una instancia de Clerk.
  if (process.env.NODE_ENV !== "production" && process.env.KONPIFY_REPARTO_JWKS_PRUEBA) {
    return JSON.parse(process.env.KONPIFY_REPARTO_JWKS_PRUEBA) as Jwks;
  }
  const previo = cacheJwks.get(url);
  const ahora = Date.now();
  if (previo && ahora - previo.leido < (forzar ? 60_000 : HORA)) return previo.jwks;
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(5000), redirect: "error", cache: "no-store" });
    if (!r.ok) throw new Error(`JWKS ${r.status}`);
    const jwks = (await r.json()) as Jwks;
    if (!Array.isArray(jwks?.keys) || jwks.keys.length === 0 || jwks.keys.length > 20) throw new Error("JWKS vacío");
    cacheJwks.set(url, { jwks, leido: ahora });
    if (cacheJwks.size > 200) cacheJwks.clear();
    return jwks;
  } catch (error) {
    if (previo) return previo.jwks;
    console.error("[reparto] no se pudo leer el JWKS", error);
    throw new ErrorApi(503, "clerk_no_disponible", "No se pudo comprobar la sesión. Inténtalo de nuevo.");
  }
}

/** Clave de la app + token del repartidor → quién llama (aún sin saber si es repartidor de la tienda). */
export async function identificar(req: Request): Promise<{ tienda: string; clerk: Repartidor }> {
  const ctx = await autenticar(req, "reparto");
  const token = req.headers.get("x-courier-token")?.trim();
  if (!token) throw new ErrorApi(401, "sesion_requerida", "Falta la sesión del repartidor (X-Courier-Token).");

  const [a] = await comoServicio((tx) => tx<Ajustes[]>`
    select clerk_issuer, clerk_jwks_url, clerk_authorized_parties from public.store_delivery_settings where store_id = ${ctx.tienda}`);
  if (!a?.clerk_issuer || !a.clerk_jwks_url) {
    throw new ErrorApi(503, "reparto_sin_configurar", "La tienda no tiene configurada la app de reparto (Configuración › Repartidores).");
  }
  const ajustes = { emisor: a.clerk_issuer, partes: a.clerk_authorized_parties };
  try {
    try {
      return { tienda: ctx.tienda, clerk: verificarToken(token, await leerJwks(a.clerk_jwks_url, false), ajustes) };
    } catch (error) {
      // Clerk ha rotado sus claves: se vuelve a leer el JWKS una vez.
      if (!(error instanceof ErrorToken) || error.message !== "clave_desconocida") throw error;
      return { tienda: ctx.tienda, clerk: verificarToken(token, await leerJwks(a.clerk_jwks_url, true), ajustes) };
    }
  } catch (error) {
    if (error instanceof ErrorToken) {
      throw new ErrorApi(401, "sesion_no_valida", error.message === "clave_desconocida" ? "La sesión no es válida." : error.message);
    }
    throw error;
  }
}

/** Además exige que esa cuenta sea un repartidor activo de la tienda. */
export async function identificarRepartidor(req: Request): Promise<ContextoReparto> {
  const { tienda, clerk } = await identificar(req);
  const [c] = await comoServicio((tx) => tx<{ id: string }[]>`
    select id from public.couriers where store_id = ${tienda} and clerk_user_id = ${clerk.clerkId} and active`);
  if (!c) throw new ErrorApi(403, "no_eres_repartidor", "Tu cuenta no está dada de alta como repartidor.");
  return { tienda, repartidor: c.id, clerk };
}

/** Errores de las funciones de reparto de la base de datos → respuestas de la API. */
export function errorDeReparto(error: unknown): never {
  const e = error as { code?: string; message?: string };
  if (e?.code === "RP409") throw new ErrorApi(409, "transicion_no_valida", e.message ?? "Ese paso no toca ahora.");
  if (e?.code === "RP403") throw new ErrorApi(403, "no_es_tu_entrega", e.message ?? "Este pedido no es tuyo.");
  if (e?.code === "RP422") throw new ErrorApi(422, "cobro_pendiente", e.message ?? "Registra el cobro antes de entregar.");
  if (e?.code === "P0001") throw new ErrorApi(422, "datos_no_validos", e.message ?? "Datos no válidos.");
  if (e?.code === "P0002") throw new ErrorApi(404, "no_encontrado", e.message ?? "No encontrado.");
  throw error;
}

export function claveIdempotencia(req: Request): string {
  const clave = req.headers.get("idempotency-key")?.trim();
  if (!clave) throw new ErrorApi(400, "idempotencia_requerida", "Falta la cabecera Idempotency-Key.");
  if (clave.length > 255 || !/^[\x21-\x7e]+$/.test(clave)) throw new ErrorApi(422, "datos_no_validos", "Idempotency-Key no válida.");
  return clave;
}

/** Lecturas: una transacción de servicio con los errores traducidos. */
export async function leer<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await comoServicio(fn);
  } catch (error) {
    errorDeReparto(error);
  }
}

/**
 * Ejecuta una escritura una sola vez por (repartidor, Idempotency-Key): si el móvil reenvía la misma
 * petición por mala cobertura, se devuelve la respuesta guardada sin repetir nada.
 */
export async function escribir(
  ctx: ContextoReparto,
  clave: string,
  accion: string,
  fn: (tx: Tx) => Promise<unknown>,
): Promise<{ estado: number; datos: unknown }> {
  const guardada = (tx: Tx) => tx<{ status: number; response: unknown; action: string }[]>`
    select status, response, action from public.delivery_idempotency where courier_id = ${ctx.repartidor} and key = ${clave}`;
  const repetida = (g: { status: number; response: unknown; action: string }) => {
    if (g.action !== accion) throw new ErrorApi(422, "idempotencia_reutilizada", "Esa Idempotency-Key ya se usó para otra acción.");
    return { estado: g.status, datos: g.response };
  };
  try {
    const resultado = await comoServicio(async (tx) => {
      const [g] = await guardada(tx);
      if (g) return repetida(g);
      const datos = await fn(tx);
      await tx`
        insert into public.delivery_idempotency (store_id, courier_id, key, action, status, response)
        values (${ctx.tienda}, ${ctx.repartidor}, ${clave}, ${accion}, 200, ${JSON.stringify(datos)}::text::jsonb)`;
      return { estado: 200, datos };
    });
    programarEntregaWebhooks();
    return resultado;
  } catch (error) {
    // Dos envíos a la vez de la misma clave: gana uno y el otro lee su respuesta.
    if ((error as { code?: string })?.code === "23505") {
      const [g] = await comoServicio(guardada);
      if (g) return repetida(g);
    }
    errorDeReparto(error);
  }
}

export const CABECERAS = { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } as const;

export function respuestaError(error: unknown, donde: string): Response {
  if (error instanceof ErrorApi) {
    return Response.json({ error: { codigo: error.codigo, mensaje: error.message } }, { status: error.estado, headers: CABECERAS });
  }
  console.error(`[reparto] ${donde}`, error);
  return Response.json({ error: { codigo: "error_interno", mensaje: "Error interno." } }, { status: 500, headers: CABECERAS });
}

/** Cuerpo JSON pequeño (máx. 8 KB). Sin cuerpo, objeto vacío. */
export async function cuerpoJson(req: Request): Promise<unknown> {
  const texto = await req.text();
  if (texto.length > 8192) throw new ErrorApi(413, "cuerpo_demasiado_grande", "El cuerpo supera 8 KB.");
  if (texto.trim() === "") return {};
  try {
    return JSON.parse(texto);
  } catch {
    throw new ErrorApi(400, "json_no_valido", "El cuerpo no es JSON válido.");
  }
}

import "server-only";

import { createHash } from "node:crypto";
import { hashClave } from "@/lib/claves-api";
import { comoApi } from "@/lib/db/contextos";
import { comprobarOrigen, LIMITE_POR_MINUTO } from "@/lib/api/origen";

export type ContextoApi = {
  tienda: string;
  tipo: "read" | "server" | "public";
  alcances: string[];
  origenes: string[];
  moneda: string;
  idioma: string;
};

export class ErrorApi extends Error {
  constructor(
    public estado: number,
    public codigo: string,
    mensaje: string,
  ) {
    super(mensaje);
  }
}

// Límite de peticiones por clave: 600 por minuto. En memoria del proceso: sirve
// como freno en desarrollo y en una sola instancia; en producción con varias
// instancias hará falta un almacén compartido (pendiente, ver docs).
const ventanas = new Map<string, { inicio: number; n: number }>();
export function dentroDelLimite(clave: string, max = 600, ventanaMs = 60_000) {
  const ahora = Date.now();
  const v = ventanas.get(clave);
  if (!v || ahora - v.inicio > ventanaMs) {
    ventanas.set(clave, { inicio: ahora, n: 1 });
    if (ventanas.size > 10_000) ventanas.clear();
    return true;
  }
  v.n++;
  return v.n <= max;
}

function leerClave(req: Request): string | null {
  const auth = req.headers.get("authorization");
  if (auth?.startsWith("Bearer ")) return auth.slice(7).trim();
  return req.headers.get("x-konpify-key")?.trim() ?? null;
}

/** Autentica la petición con una clave de API y comprueba el alcance pedido. */
export async function autenticar(req: Request, alcance: string): Promise<ContextoApi> {
  const clave = leerClave(req);
  if (!clave || !/^kp_(read|srv|pub)_[A-Za-z0-9_-]{20,100}$/.test(clave)) {
    throw new ErrorApi(401, "clave_requerida", "Falta la clave de API o no tiene un formato válido.");
  }
  const hash = hashClave(clave);
  if (!dentroDelLimite(hash, clave.startsWith("kp_pub_") ? LIMITE_POR_MINUTO.public : LIMITE_POR_MINUTO.otras)) throw new ErrorApi(429, "demasiadas_peticiones", "Demasiadas peticiones. Espera un minuto.");

  const [fila] = await comoApi(null, (tx) =>
    tx<{ store_id: string; kind: "read" | "server" | "public"; scopes: string[]; allowed_origins: string[]; currency: string; locale: string }[]>`
      select * from public.verificar_clave_api(${hash})`,
  );
  if (!fila) throw new ErrorApi(401, "clave_no_valida", "La clave de API no es válida o se ha revocado.");
  if (!fila.scopes.includes(alcance)) throw new ErrorApi(403, "sin_permiso", "Esta clave no tiene permiso para esta operación.");
  // La clave de visitas va en el código del navegador: solo vale desde los orígenes de la tienda.
  if (!comprobarOrigen(fila.kind, req.headers.get("origin"), fila.allowed_origins)) {
    throw new ErrorApi(403, "origen_no_permitido", "Esta clave solo funciona desde los orígenes permitidos de la tienda (Configuración › General).");
  }

  return {
    tienda: fila.store_id,
    tipo: fila.kind,
    alcances: fila.scopes,
    origenes: fila.allowed_origins,
    moneda: fila.currency,
    idioma: fila.locale,
  };
}

/** CORS: solo para los orígenes permitidos de la tienda. Sin origen (servidor a servidor) no hace falta. */
function cabecerasCors(req: Request, origenes: string[] | null): Record<string, string> {
  const origen = req.headers.get("origin");
  if (!origen || !origenes?.includes(origen)) return { Vary: "Origin" };
  return {
    "Access-Control-Allow-Origin": origen,
    "Access-Control-Allow-Headers": "Authorization, X-Konpify-Key, Content-Type, If-None-Match, Idempotency-Key",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
}

/** Respuesta JSON con ETag: si el cliente ya tiene esa versión, 304 sin cuerpo. */
function respuestaJson(req: Request, datos: unknown, cors: Record<string, string>) {
  const cuerpo = JSON.stringify(datos);
  const etiqueta = `"${createHash("sha1").update(cuerpo).digest("base64url")}"`;
  const comunes = {
    ...cors,
    ETag: etiqueta,
    // La respuesta depende de la clave: no se guarda en cachés compartidas.
    "Cache-Control": "private, no-cache",
    "X-Content-Type-Options": "nosniff",
  };
  if (req.headers.get("if-none-match") === etiqueta) return new Response(null, { status: 304, headers: comunes });
  return new Response(cuerpo, { status: 200, headers: { ...comunes, "Content-Type": "application/json; charset=utf-8" } });
}

function respuestaError(error: unknown, cors: Record<string, string>) {
  if (error instanceof ErrorApi) {
    return Response.json({ error: { codigo: error.codigo, mensaje: error.message } }, { status: error.estado, headers: cors });
  }
  console.error("[api] error inesperado", error);
  return Response.json({ error: { codigo: "error_interno", mensaje: "Error interno." } }, { status: 500, headers: cors });
}

/**
 * Envuelve un handler de la API pública: autenticación, CORS, ETag y errores.
 * `fn` recibe el contexto de la clave y devuelve los datos de la respuesta.
 */
export function manejadorLectura<P>(fn: (ctx: ContextoApi, params: P, url: URL) => Promise<unknown>) {
  return async (req: Request, { params }: { params: Promise<P> }) => {
    let cors: Record<string, string> = { Vary: "Origin" };
    try {
      const ctx = await autenticar(req, "catalog:read");
      cors = cabecerasCors(req, ctx.origenes);
      return respuestaJson(req, await fn(ctx, await params, new URL(req.url)), cors);
    } catch (error) {
      return respuestaError(error, cors);
    }
  };
}

/**
 * Envuelve un endpoint con cuerpo JSON (por defecto, máx. 4 KB): autenticación con el
 * alcance pedido, CORS y errores. `fn` devuelve el estado HTTP y los datos.
 */
export function manejadorEscritura(
  alcance: string,
  fn: (ctx: ContextoApi, cuerpo: unknown, req: Request) => Promise<{ estado: number; datos: unknown }>,
  maxBytes = 4096,
) {
  return async (req: Request) => {
    let cors: Record<string, string> = { Vary: "Origin" };
    try {
      const ctx = await autenticar(req, alcance);
      cors = cabecerasCors(req, ctx.origenes);
      if (!req.headers.get("content-type")?.includes("application/json")) {
        throw new ErrorApi(415, "tipo_no_admitido", "El cuerpo tiene que ser JSON.");
      }
      const texto = await req.text();
      if (texto.length > maxBytes) throw new ErrorApi(413, "cuerpo_demasiado_grande", `El cuerpo supera ${Math.round(maxBytes / 1024)} KB.`);
      let cuerpo: unknown;
      try {
        cuerpo = JSON.parse(texto);
      } catch {
        throw new ErrorApi(400, "json_no_valido", "El cuerpo no es JSON válido.");
      }
      const { estado, datos } = await fn(ctx, cuerpo, req);
      return Response.json(datos, { status: estado, headers: { ...cors, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" } });
    } catch (error) {
      return respuestaError(error, cors);
    }
  };
}

/** Preflight CORS: el navegador no envía la clave en OPTIONS, así que se responde de forma genérica y la comprobación real va en el GET. */
export function preflight(req: Request) {
  const origen = req.headers.get("origin");
  return new Response(null, {
    status: 204,
    headers: origen
      ? {
          "Access-Control-Allow-Origin": origen,
          "Access-Control-Allow-Headers": "Authorization, X-Konpify-Key, Content-Type, If-None-Match, Idempotency-Key",
          "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
          "Access-Control-Max-Age": "600",
          Vary: "Origin",
        }
      : { Vary: "Origin" },
  });
}

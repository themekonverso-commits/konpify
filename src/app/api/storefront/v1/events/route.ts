import { z } from "zod";
import { comoApi } from "@/lib/db/contextos";
import { ErrorApi, manejadorEscritura, preflight } from "@/lib/api/http";
import { clasificarFuente, clasificarPagina, ubicacionDesdeCabeceras } from "@/lib/analitica/clasificar";

/**
 * POST /api/storefront/v1/events — analítica de sesiones (clave de lectura, alcance events:write).
 * La tienda solo llama aquí si el visitante ha dado su consentimiento (`consent: true`).
 * No se guarda IP ni identificador de visitante. La ubicación es aproximada (cabeceras de
 * geolocalización del alojamiento, coordenadas a 1 decimal). Ver docs/API.md.
 */
const esquema = z.object({
  consent: z.literal(true, { error: "Sin consentimiento no se registra nada." }),
  session_id: z.uuid({ error: "session_id tiene que ser un UUID." }),
  type: z.enum(["page_view", "product_viewed", "cart_updated", "cart_viewed", "checkout_started"], { error: "type no válido." }),
  path: z.string().max(512).regex(/^\//, { error: "path tiene que empezar por /." }),
  referrer: z.string().max(2048).optional(),
  utm: z.object({ source: z.string().max(100).optional(), medium: z.string().max(100).optional(), campaign: z.string().max(100).optional() }).optional(),
  device: z.enum(["mobile", "tablet", "desktop", "other"]).optional(),
  // Solo en cart_updated: artículos que quedan en el carrito tras el cambio.
  cart_items: z.number().int().min(0).max(10000).optional(),
});

/** Del referente solo se guarda el dominio. */
function dominio(url?: string): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.slice(0, 255) || null;
  } catch {
    return null;
  }
}

export const POST = manejadorEscritura("events:write", async (ctx, cuerpo, peticion) => {
  const e = esquema.safeParse(cuerpo);
  if (!e.success) throw new ErrorApi(422, "datos_no_validos", e.error.issues[0]?.message ?? "Datos no válidos.");
  if (e.data.type === "cart_updated" && e.data.cart_items === undefined) {
    throw new ErrorApi(422, "datos_no_validos", "cart_updated necesita cart_items.");
  }
  // Solo la ruta, sin la consulta (puede llevar datos personales).
  const ruta = e.data.path.split(/[?#]/)[0];
  const referente = dominio(e.data.referrer);
  // El dominio de la propia tienda (el de la página que manda el evento) cuenta como directo.
  const origen = dominio(peticion.headers.get("origin") ?? undefined);
  const fuente = clasificarFuente(referente, e.data.utm, origen ? [origen] : []);
  const ubicacion = ubicacionDesdeCabeceras(peticion.headers, { simulada: process.env.NODE_ENV !== "production" });

  const datos = {
    ruta,
    referente,
    utm: e.data.utm ?? null,
    dispositivo: e.data.device ?? "other",
    fuente_tipo: fuente.tipo,
    fuente_nombre: fuente.nombre,
    tipo_pagina: clasificarPagina(ruta),
    articulos: e.data.cart_items ?? null,
    ubicacion,
  };
  const [{ r }] = await comoApi(
    ctx.tienda,
    (tx) => tx<{ r: string }[]>`
      select public.registrar_evento_sesion(${e.data.session_id}, ${e.data.type}, ${JSON.stringify(datos)}::text::jsonb) as r`,
  );
  return r === "ok" ? { estado: 202, datos: { estado: "registrado" } } : { estado: 409, datos: { estado: "sesion_expirada", mensaje: "Empieza una sesión nueva con otro session_id." } };
});

export const OPTIONS = preflight;

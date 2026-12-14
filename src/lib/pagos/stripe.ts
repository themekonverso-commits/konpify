import "server-only";

import Stripe from "stripe";
import { cifrar, descifrar } from "@/lib/cifrado";
import { comoServicio } from "@/lib/db/contextos";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";

/**
 * Stripe por tienda. Cada tienda usa SU cuenta, con la clave que pegó en Configuración › Pagos
 * (guardada cifrada). Nada de Stripe se guarda en variables de entorno de Konpify.
 */

export type ProveedorPago = {
  stripe: Stripe;
  modo: "test" | "live";
  webhookSecreto: string | null;
};

/** Eventos que escucha el webhook de cada tienda. */
export const EVENTOS_WEBHOOK = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
] as const;

export function clienteStripe(clave: string): Stripe {
  return new Stripe(clave, { maxNetworkRetries: 2, timeout: 20_000, appInfo: { name: "Konpify" } });
}

/** URL pública de Konpify (para el webhook). En local no hay: Stripe no puede llamar a localhost. */
export function urlPublica(): string | null {
  if (process.env.KONPIFY_URL_PUBLICA) return process.env.KONPIFY_URL_PUBLICA.replace(/\/$/, "");
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return null;
}

/** Analiza una clave pegada: tipo, modo y últimos 4. No la guarda ni la imprime. */
export function analizarClave(clave: string): { tipo: "secret" | "restricted"; modo: "test" | "live"; last4: string } | null {
  const m = /^(sk|rk)_(test|live)_[A-Za-z0-9]{20,255}$/.exec(clave);
  if (!m) return null;
  return { tipo: m[1] === "sk" ? "secret" : "restricted", modo: m[2] as "test" | "live", last4: clave.slice(-4) };
}

/** Conecta una cuenta: comprueba la clave, crea el webhook (si hay URL pública) y cifra los secretos. */
export async function prepararConexion(clave: string, tienda: string) {
  const datos = analizarClave(clave);
  if (!datos) throw new Error("La clave no tiene el formato de Stripe (sk_test_…, rk_test_…, sk_live_… o rk_live_…).");
  const stripe = clienteStripe(clave);

  // Prueba de permisos: leer sesiones de Checkout (incluido en «Checkout Sessions: Write»).
  try {
    await stripe.checkout.sessions.list({ limit: 1 });
  } catch (error) {
    throw new Error(mensajeStripe(error, "Stripe no aceptó la clave. Comprueba que está activa y que tiene permiso de escritura en Checkout Sessions."));
  }
  // Nombre de la cuenta: opcional (una clave restringida puede no tener permiso de lectura de la cuenta).
  let cuenta: string | null = null;
  let nombre: string | null = null;
  try {
    const a = await stripe.accounts.retrieveCurrent();
    cuenta = a.id;
    nombre = a.settings?.dashboard?.display_name ?? a.business_profile?.name ?? null;
  } catch {
    /* sin permiso: no pasa nada */
  }

  const base = urlPublica();
  let webhookId: string | null = null;
  let webhookSecreto: string | null = null;
  if (base) {
    const url = `${base}/api/stripe/webhook/${tienda}`;
    try {
      // Si ya había uno nuestro para esta tienda (reconexión), se sustituye.
      const existentes = await stripe.webhookEndpoints.list({ limit: 100 });
      for (const w of existentes.data) if (w.url === url) await stripe.webhookEndpoints.del(w.id);
      const w = await stripe.webhookEndpoints.create({
        url,
        enabled_events: [...EVENTOS_WEBHOOK],
        description: "Konpify: crea los pedidos cuando se cobra un checkout",
        metadata: { konpify_store_id: tienda },
      });
      webhookId = w.id;
      webhookSecreto = w.secret ?? null;
    } catch (error) {
      throw new Error(mensajeStripe(error, "No se pudo crear el webhook en Stripe. La clave necesita permiso de escritura en Webhook Endpoints."));
    }
  }

  return {
    ...datos,
    cuenta,
    nombre,
    claveCifrada: cifrar(clave),
    webhookId,
    webhookCifrado: webhookSecreto ? cifrar(webhookSecreto) : null,
  };
}

/** Borra el webhook de Konpify en la cuenta de la tienda al desconectar (si se puede). */
export async function borrarWebhook(tienda: string) {
  const p = await proveedorDeTienda(tienda);
  const [fila] = await comoServicio((tx) => tx<{ webhook_endpoint_id: string | null }[]>`
    select webhook_endpoint_id from public.payment_providers where store_id = ${tienda}`);
  if (!p || !fila?.webhook_endpoint_id) return;
  try {
    await p.stripe.webhookEndpoints.del(fila.webhook_endpoint_id);
  } catch {
    /* ya no existía o la clave se revocó: no bloquea la desconexión */
  }
}

/** Cliente de Stripe de una tienda (servidor). Null si la tienda no ha conectado pagos. */
export async function proveedorDeTienda(tienda: string): Promise<ProveedorPago | null> {
  const [p] = await comoServicio((tx) => tx<{ mode: "test" | "live"; secret_key_enc: string; webhook_secret_enc: string | null }[]>`
    select mode, secret_key_enc, webhook_secret_enc from public.payment_providers where store_id = ${tienda}`);
  if (!p) return null;
  return {
    stripe: clienteStripe(descifrar(p.secret_key_enc)),
    modo: p.mode,
    webhookSecreto: p.webhook_secret_enc ? descifrar(p.webhook_secret_enc) : null,
  };
}

/** Mensaje de error de Stripe apto para el usuario (sin detalles internos ni la clave). */
export function mensajeStripe(error: unknown, porDefecto: string): string {
  if (error instanceof Stripe.errors.StripeAuthenticationError) return "Stripe no reconoce la clave (revocada o mal copiada).";
  if (error instanceof Stripe.errors.StripePermissionError) return `${porDefecto} (falta un permiso en la clave restringida).`;
  if (error instanceof Stripe.errors.StripeConnectionError) return "No se pudo conectar con Stripe. Inténtalo de nuevo.";
  if (error instanceof Stripe.errors.StripeInvalidRequestError && error.message) return `Stripe: ${error.message}`;
  return porDefecto;
}

/** Datos del pago de una sesión de Checkout, en la forma que espera privado.completar_checkout. */
export function datosDePago(s: Stripe.Checkout.Session, codigoPromocional: string | null = null) {
  const envio = s.collected_information?.shipping_details ?? null;
  return {
    // Todo lo que descontó Stripe (el cupón de Konpify y, si lo hubo, el código promocional del cliente).
    stripe_discount_cents: s.total_details?.amount_discount ?? 0,
    stripe_discount_code: codigoPromocional,
    session_id: s.id,
    payment_intent: typeof s.payment_intent === "string" ? s.payment_intent : (s.payment_intent?.id ?? null),
    amount_paid_cents: s.amount_total,
    email: s.customer_details?.email ?? s.customer_email ?? null,
    name: s.customer_details?.name ?? null,
    phone: s.customer_details?.phone ?? null,
    shipping: envio ? { name: envio.name, address: envio.address } : null,
  };
}

/**
 * Completa (crea el pedido de) un checkout cuya sesión de Stripe está pagada. Idempotente: si ya
 * se completó, devuelve el mismo pedido. Lo llaman el webhook y la comprobación directa.
 */
export async function completarSiPagado(checkout: string, s: Stripe.Checkout.Session, stripe?: Stripe): Promise<string | null> {
  if (s.payment_status !== "paid" && s.payment_status !== "no_payment_required") return null;
  const codigo = await codigoPromocional(s, stripe);
  const [{ id }] = await comoServicio(
    (tx) => tx<{ id: string | null }[]>`select privado.completar_checkout(${checkout}, ${JSON.stringify(datosDePago(s, codigo))}::text::jsonb) as id`,
  );
  // El pedido nuevo dispara los avisos orders/create a la tienda.
  if (id) programarEntregaWebhooks();
  return id;
}

/**
 * El código que escribió el cliente en la página de pago (p. ej. «BIENVENIDA»), o null. El evento de
 * Stripe trae solo el id del código promocional: se consulta su texto. Si falla, el descuento se
 * apunta igual, sin el nombre.
 */
async function codigoPromocional(s: Stripe.Checkout.Session, stripe?: Stripe): Promise<string | null> {
  const promo = s.discounts?.find((d) => d.promotion_code)?.promotion_code ?? null;
  if (!promo) return null;
  if (typeof promo !== "string") return promo.code ?? null;
  if (!stripe) return null;
  try {
    return (await stripe.promotionCodes.retrieve(promo)).code ?? null;
  } catch (error) {
    console.error("[stripe] no se pudo leer el código promocional", promo, error instanceof Error ? error.message : error);
    return null;
  }
}

/** Comprueba en Stripe una sesión abierta y la completa o la marca como caducada. */
export async function sincronizarCheckout(tienda: string, checkout: string): Promise<void> {
  const [k] = await comoServicio((tx) => tx<{ status: string; stripe_session_id: string | null }[]>`
    select status, stripe_session_id from public.checkouts where id = ${checkout} and store_id = ${tienda}`);
  if (!k || k.status !== "open" || !k.stripe_session_id) return;
  const p = await proveedorDeTienda(tienda);
  if (!p) return;
  const s = await p.stripe.checkout.sessions.retrieve(k.stripe_session_id);
  if (s.status === "complete") await completarSiPagado(checkout, s, p.stripe);
  else if (s.status === "expired") await comoServicio((tx) => tx`update public.checkouts set status = 'expired' where id = ${checkout} and status = 'open'`);
}

/** Tarea diaria: repasa los checkouts abiertos de las últimas 48 h (por si falló algún webhook). */
export async function sincronizarPendientes(limite = 50) {
  const abiertos = await comoServicio((tx) => tx<{ id: string; store_id: string }[]>`
    select id, store_id from public.checkouts
    where status = 'open' and stripe_session_id is not null and created_at > now() - interval '48 hours' and created_at < now() - interval '5 minutes'
    order by created_at limit ${limite}`);
  let revisados = 0;
  for (const k of abiertos) {
    try {
      await sincronizarCheckout(k.store_id, k.id);
      revisados++;
    } catch (error) {
      console.error("[checkouts] no se pudo sincronizar", k.id, error instanceof Error ? error.message : error);
    }
  }
  return { revisados };
}

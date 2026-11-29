import "server-only";

import { after } from "next/server";
import { descifrar, firmar } from "@/lib/cifrado";
import { comoServicio } from "@/lib/db/contextos";

/** Esperas entre reintentos: 1 min, 5 min, 30 min, 2 h y 12 h. Después, «failed». */
const ESPERAS_SEG = [60, 300, 1800, 7200, 43200];

/**
 * En producción no se avisa a direcciones internas (localhost, redes privadas):
 * evita que una URL de webhook sirva para sondear la red del servidor.
 * Limitación conocida: no protege de un DNS que resuelva a una IP privada.
 */
export function urlPermitida(url: string): boolean {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (process.env.NODE_ENV !== "production") return true;
  if (u.protocol !== "https:") return false;
  const h = u.hostname;
  return !(
    h === "localhost" ||
    h.endsWith(".localhost") ||
    h.endsWith(".internal") ||
    /^127\./.test(h) ||
    /^10\./.test(h) ||
    /^192\.168\./.test(h) ||
    /^169\.254\./.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(h) ||
    h === "0.0.0.0" ||
    h.startsWith("[")
  );
}

type Pendiente = { id: string; topic: string; payload: unknown; attempts: number; url: string; secret_enc: string; endpoint_id: string };

/** Entrega hasta `limite` avisos pendientes. Devuelve cuántos se entregaron. */
export async function entregarPendientes(limite = 25): Promise<{ entregados: number; fallidos: number }> {
  // 1. Reservar (plazo de 2 minutos) sin dejar la transacción abierta durante las llamadas HTTP.
  const lote = await comoServicio(
    (tx) => tx<Pendiente[]>`
      update public.webhook_deliveries d set next_attempt_at = now() + interval '2 minutes'
      from public.webhook_endpoints e
      where d.endpoint_id = e.id and d.id in (
        select d2.id from public.webhook_deliveries d2 join public.webhook_endpoints e2 on e2.id = d2.endpoint_id
        where d2.status = 'pending' and d2.next_attempt_at <= now() and e2.active
        order by d2.next_attempt_at limit ${limite}
      )
      returning d.id, d.topic, d.payload, d.attempts, e.url, e.secret_enc, e.id as endpoint_id`,
  );

  let entregados = 0;
  let fallidos = 0;
  for (const d of lote) {
    const cuerpo = JSON.stringify(d.payload);
    const marca = Math.floor(Date.now() / 1000);
    let codigo: number | null = null;
    let error: string | null = null;
    try {
      if (!urlPermitida(d.url)) throw new Error("URL no permitida");
      const firma = firmar(descifrar(d.secret_enc), marca, cuerpo);
      const r = await fetch(d.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "User-Agent": "Konpify-Webhooks/1",
          "X-Konpify-Topic": d.topic,
          "X-Konpify-Timestamp": String(marca),
          "X-Konpify-Signature": `t=${marca},v1=${firma}`,
        },
        body: cuerpo,
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      codigo = r.status;
      if (r.status < 200 || r.status >= 300) error = `Respuesta ${r.status}`;
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 200) : "Error de red";
    }

    const intentos = d.attempts + 1;
    if (!error) {
      entregados++;
      await comoServicio(async (tx) => {
        await tx`update public.webhook_deliveries set status = 'delivered', attempts = ${intentos}, last_status_code = ${codigo},
          last_error = null, delivered_at = now() where id = ${d.id}`;
        await tx`update public.webhook_endpoints set failing_since = null where id = ${d.endpoint_id}`;
      });
    } else {
      fallidos++;
      const agotado = intentos > ESPERAS_SEG.length;
      await comoServicio(async (tx) => {
        await tx`update public.webhook_deliveries set
          status = ${agotado ? "failed" : "pending"}, attempts = ${intentos}, last_status_code = ${codigo}, last_error = ${error},
          next_attempt_at = now() + make_interval(secs => ${ESPERAS_SEG[Math.min(intentos - 1, ESPERAS_SEG.length - 1)]})
          where id = ${d.id}`;
        // Siete días fallando seguidos: el endpoint se desactiva (se reactiva desde el panel).
        await tx`update public.webhook_endpoints set
          failing_since = coalesce(failing_since, now()),
          active = case when failing_since < now() - interval '7 days' then false else active end
          where id = ${d.endpoint_id}`;
      });
    }
  }
  return { entregados, fallidos };
}

/** Programa la entrega para justo después de responder (no retrasa la respuesta al usuario). */
export function programarEntregaWebhooks() {
  after(async () => {
    try {
      await entregarPendientes();
    } catch (e) {
      console.error("[webhooks] entrega", e);
    }
  });
}

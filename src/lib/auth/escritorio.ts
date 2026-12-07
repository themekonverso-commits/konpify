import "server-only";

import { clerkClient } from "@clerk/nextjs/server";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { comoServicio } from "@/lib/db/contextos";

/**
 * Inicio de sesión de la app de escritorio por el navegador del sistema (ver la migración
 * 20261210130000_acceso_escritorio.sql). Patrón PKCE: la app guarda un secreto (verificador) y
 * manda al navegador solo su SHA-256 (reto). El código que vuelve por konpify:// no sirve sin él.
 */

/** 32 bytes en base64url, sin relleno: 43 caracteres. */
export const FORMATO_TOKEN = /^[A-Za-z0-9_-]{43}$/;
const VIGENCIA_CODIGO_S = 120;
const VIGENCIA_TICKET_S = 60;

const sha256Hex = (s: string) => createHash("sha256").update(s).digest("hex");
const sha256B64 = (s: string) => createHash("sha256").update(s).digest("base64url");

export class ErrorAccesoEscritorio extends Error {}

/** Crea el código de un solo uso para la app (el usuario ya ha iniciado sesión en el navegador). */
export async function crearCodigoEscritorio(clerkUserId: string, reto: string): Promise<string> {
  if (!FORMATO_TOKEN.test(reto)) throw new ErrorAccesoEscritorio("El enlace de la app no es válido. Vuelve a pulsar «Continuar con Google» en Konpify.");
  const codigo = randomBytes(32).toString("base64url");
  await comoServicio(async (tx) => {
    await tx`delete from public.desktop_sign_ins where expires_at < now() - interval '1 day'`;
    await tx`insert into public.desktop_sign_ins (code_hash, challenge, clerk_user_id, expires_at)
      values (${sha256Hex(codigo)}, ${reto}, ${clerkUserId}, now() + make_interval(secs => ${VIGENCIA_CODIGO_S}))`;
  });
  return codigo;
}

/**
 * La app canjea el código con su verificador y recibe un ticket de Clerk (1 min, un solo uso) para
 * abrir la sesión en su ventana. El código se gasta aunque el verificador no cuadre.
 */
export async function canjearCodigoEscritorio(codigo: string, verificador: string): Promise<string> {
  if (!FORMATO_TOKEN.test(codigo) || !FORMATO_TOKEN.test(verificador)) throw new ErrorAccesoEscritorio("Datos no válidos.");
  const [fila] = await comoServicio((tx) => tx<{ challenge: string; clerk_user_id: string }[]>`
    update public.desktop_sign_ins set used_at = now()
    where code_hash = ${sha256Hex(codigo)} and used_at is null and expires_at > now()
    returning challenge, clerk_user_id`);
  if (!fila) throw new ErrorAccesoEscritorio("El código ha caducado o ya se usó. Vuelve a iniciar sesión desde la app.");
  const esperado = Buffer.from(fila.challenge);
  const recibido = Buffer.from(sha256B64(verificador));
  if (esperado.length !== recibido.length || !timingSafeEqual(esperado, recibido)) {
    throw new ErrorAccesoEscritorio("Este código no es de esta app. Vuelve a iniciar sesión desde la app.");
  }
  const clerk = await clerkClient();
  const token = await clerk.signInTokens.createSignInToken({ userId: fila.clerk_user_id, expiresInSeconds: VIGENCIA_TICKET_S });
  return token.token;
}

import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import { test } from "node:test";
import { ErrorToken, verificarToken, type Jwks } from "../src/lib/reparto/token.ts";

const par = generateKeyPairSync("rsa", { modulusLength: 2048 });
const otro = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwks: Jwks = { keys: [{ ...par.publicKey.export({ format: "jwk" }), kid: "k1", use: "sig", alg: "RS256" }] };
const AHORA = 1_800_000_000;
const EMISOR = "https://reparto.clerk.ejemplo.test";
const ajustes = { emisor: EMISOR, partes: ["https://reparto.ejemplo.test"], ahora: AHORA };

const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function firmar(claims: Record<string, unknown>, cabecera: Record<string, unknown> = { alg: "RS256", kid: "k1", typ: "JWT" }, clave = par.privateKey) {
  const cuerpo = `${b64(cabecera)}.${b64(claims)}`;
  return `${cuerpo}.${createSign("RSA-SHA256").update(cuerpo).sign(clave).toString("base64url")}`;
}
const base = { iss: EMISOR, sub: "user_2abc", exp: AHORA + 60, nbf: AHORA - 10, azp: "https://reparto.ejemplo.test", email: "paco@ejemplo.test", email_verified: true };
const error = (token: string, a = ajustes) => {
  try {
    verificarToken(token, jwks, a);
  } catch (e) {
    assert.ok(e instanceof ErrorToken, String(e));
    return e.message;
  }
  throw new Error("Se esperaba un error.");
};

test("un token bien firmado dice quién es el repartidor", () => {
  assert.deepEqual(verificarToken(firmar(base), jwks, ajustes), { clerkId: "user_2abc", email: "paco@ejemplo.test", emailVerificado: true });
  const sinEmail = verificarToken(firmar({ ...base, email: undefined, email_verified: undefined }), jwks, ajustes);
  assert.equal(sinEmail.email, null);
  assert.equal(sinEmail.emailVerificado, false);
});

test("firma, emisor, caducidad y origen", () => {
  assert.match(error(firmar(base, undefined, otro.privateKey)), /firma/);
  assert.match(error(firmar({ ...base, iss: "https://otra.clerk.test" })), /otra aplicación/);
  assert.match(error(firmar({ ...base, exp: AHORA - 60 })), /caducado/);
  assert.match(error(firmar({ ...base, exp: undefined })), /caducado/);
  assert.match(error(firmar({ ...base, nbf: AHORA + 120 })), /aún no/);
  assert.match(error(firmar({ ...base, azp: "https://malo.test" })), /origen no autorizado/);
  assert.match(error(firmar({ ...base, sub: undefined })), /quién eres/);
  // sin partes configuradas no se comprueba azp; sin azp en el token, tampoco
  assert.ok(verificarToken(firmar({ ...base, azp: "https://malo.test" }), jwks, { ...ajustes, partes: [] }));
  assert.ok(verificarToken(firmar({ ...base, azp: undefined }), jwks, ajustes));
});

test("ni «none», ni HS256 con la clave pública, ni claves desconocidas, ni tokens manipulados", () => {
  assert.match(error(`${b64({ alg: "none", kid: "k1" })}.${b64(base)}.`), /no válido/);
  assert.match(error(`${b64({ alg: "none", kid: "k1" })}.${b64(base)}.AAAA`), /no admitido/);
  assert.match(error(`${b64({ alg: "HS256", kid: "k1" })}.${b64(base)}.AAAA`), /no admitido/);
  assert.equal(error(firmar(base, { alg: "RS256", kid: "otra" })), "clave_desconocida");
  const [c, , f] = firmar(base).split(".");
  assert.match(error(`${c}.${b64({ ...base, sub: "user_otro" })}.${f}`), /firma/);
  assert.match(error("hola"), /no válido/);
  assert.match(error("a.b.c.d"), /no válido/);
});

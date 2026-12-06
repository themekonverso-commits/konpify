import { test } from "node:test";
import assert from "node:assert/strict";

// Sin dependencias: Node ejecuta el TypeScript directamente.
const { destinoSeguro, esRutaPublica, vistaPreviaActiva } = await import("../src/lib/entorno.ts");

test("destinoSeguro solo deja rutas internas", () => {
  assert.equal(destinoSeguro("/productos"), "/productos");
  assert.equal(destinoSeguro("/productos/colecciones?x=1"), "/productos/colecciones?x=1");
  assert.equal(destinoSeguro("https://otro.com"), "/");
  assert.equal(destinoSeguro("//otro.com"), "/");
  assert.equal(destinoSeguro("/\\otro.com"), "/");
  assert.equal(destinoSeguro("/acceso"), "/");
  assert.equal(destinoSeguro(undefined), "/");
  assert.equal(destinoSeguro(""), "/");
});

test("rutas públicas", () => {
  assert.equal(esRutaPublica("/acceso"), true);
  assert.equal(esRutaPublica("/acceso/recuperar"), true);
  assert.equal(esRutaPublica("/registro/verificar"), true);
  assert.equal(esRutaPublica("/accesorios"), false);
  assert.equal(esRutaPublica("/"), false);
});

test("la vista previa nunca se activa en producción", () => {
  const antes = { ...process.env };
  process.env.KONPIFY_VISTA_PREVIA = "1";
  delete process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY;
  delete process.env.CLERK_SECRET_KEY;
  (process.env as Record<string, string>).NODE_ENV = "production";
  assert.equal(vistaPreviaActiva(), false);
  (process.env as Record<string, string>).NODE_ENV = "development";
  assert.equal(vistaPreviaActiva(), true);
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY = "pk_test_x";
  process.env.CLERK_SECRET_KEY = "sk_test_x";
  assert.equal(vistaPreviaActiva(), false, "con Clerk configurado se apaga sola");
  process.env = antes;
});

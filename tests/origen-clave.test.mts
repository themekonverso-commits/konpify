import assert from "node:assert/strict";
import { test } from "node:test";
import { comprobarOrigen } from "../src/lib/api/origen.ts";

const permitidos = ["https://bananas-fruit.vercel.app", "http://localhost:8930"];

test("la clave de visitas solo vale desde un origen permitido", () => {
  assert.equal(comprobarOrigen("public", "https://bananas-fruit.vercel.app", permitidos), true);
  assert.equal(comprobarOrigen("public", "https://otra-web.com", permitidos), false);
  assert.equal(comprobarOrigen("public", null, permitidos), false, "sin Origin (servidor a servidor) no vale");
  assert.equal(comprobarOrigen("public", "https://bananas-fruit.vercel.app", null), false, "sin orígenes configurados no vale");
  assert.equal(comprobarOrigen("public", "https://bananas-fruit.vercel.app/", permitidos), false, "el origen tiene que coincidir exacto");
});

test("las demás claves no dependen del origen", () => {
  for (const tipo of ["read", "server"]) {
    assert.equal(comprobarOrigen(tipo, null, permitidos), true);
    assert.equal(comprobarOrigen(tipo, "https://otra-web.com", []), true);
  }
});

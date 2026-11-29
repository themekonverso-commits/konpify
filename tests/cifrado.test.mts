import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { cifrar, descifrar, firmaValida, firmar } from "../src/lib/cifrado.ts";

const clave = randomBytes(32);

test("cifrar y descifrar; cada cifrado es distinto", () => {
  const a = cifrar("sk_test_secreto", clave);
  const b = cifrar("sk_test_secreto", clave);
  assert.notEqual(a, b, "IV aleatorio");
  assert.ok(!a.includes("secreto"));
  assert.equal(descifrar(a, clave), "sk_test_secreto");
});

test("con otra clave o manipulado, no se descifra", () => {
  const c = cifrar("dato", clave);
  assert.throws(() => descifrar(c, randomBytes(32)));
  const partes = c.split(":");
  partes[3] = Buffer.from("otro").toString("base64url");
  assert.throws(() => descifrar(partes.join(":"), clave));
});

test("firma de avisos con tolerancia de tiempo", () => {
  const ahora = Math.floor(Date.now() / 1000);
  const f = firmar("whsec", ahora, '{"a":1}');
  assert.equal(firmaValida("whsec", ahora, '{"a":1}', f), true);
  assert.equal(firmaValida("whsec", ahora, '{"a":2}', f), false);
  assert.equal(firmaValida("otro", ahora, '{"a":1}', f), false);
  assert.equal(firmaValida("whsec", ahora - 3600, '{"a":1}', firmar("whsec", ahora - 3600, '{"a":1}')), false);
});

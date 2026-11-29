import assert from "node:assert/strict";
import { test } from "node:test";
import { interpretarValor, validarValor } from "../src/lib/metacampos/tipos.ts";

const ok = (tipo: string, crudo: string, v = {}) => {
  const r = validarValor(tipo, crudo, v);
  assert.ok(r.ok, `${tipo} «${crudo}» debería ser válido: ${!r.ok ? r.error : ""}`);
  return r.ok ? r.valor : "";
};
const malo = (tipo: string, crudo: string, v = {}) => assert.equal(validarValor(tipo, crudo, v).ok, false, `${tipo} «${crudo}» debería fallar`);

test("texto, con longitud y opciones", () => {
  assert.equal(ok("single_line_text_field", "  Algodón  "), "Algodón");
  malo("single_line_text_field", "dos\nlíneas");
  malo("single_line_text_field", "abc", { max: "2" });
  malo("single_line_text_field", "Lana", { choices: ["Algodón", "Lino"] });
  assert.equal(ok("multi_line_text_field", "una\r\ndos"), "una\ndos");
});

test("números con mínimo y máximo", () => {
  assert.equal(ok("number_integer", "42"), "42");
  assert.equal(ok("number_decimal", "3,5"), "3.5");
  malo("number_integer", "3.5");
  malo("number_integer", "11", { max: "10" });
  malo("number_decimal", "-1", { min: "0" });
});

test("fechas, color, URL, booleano y JSON", () => {
  assert.equal(ok("date", "2026-11-29"), "2026-11-29");
  malo("date", "29/11/2026");
  assert.equal(ok("color", "#DE2A2A"), "#de2a2a");
  malo("color", "rojo");
  assert.equal(ok("url", "https://konpify.test/a"), "https://konpify.test/a");
  malo("url", "javascript:alert(1)");
  malo("boolean", "sí");
  assert.equal(ok("json", '{ "a": 1 }'), '{"a":1}');
  malo("json", "{a:1}");
});

test("dinero y valoración se guardan como objeto", () => {
  assert.equal(ok("money", "12,5"), '{"amount":"12.50","currency_code":"EUR"}');
  assert.equal(ok("rating", "4"), '{"value":"4","scale_min":"0","scale_max":"5"}');
  malo("rating", "6");
});

test("listas", () => {
  assert.equal(ok("list.single_line_text_field", '["S","M"]'), '["S","M"]');
  assert.equal(ok("list.number_integer", '["1","2"]'), "[1,2]");
  malo("list.number_integer", '["1","x"]');
  malo("list.single_line_text_field", '["a","b","c"]', { list_max: "2" });
  assert.equal(ok("list.url", "[]"), "");
  malo("list.boolean", '["true"]');
});

test("referencias: solo ids válidos", () => {
  ok("product_reference", "5f2b1c9e-8a3d-4b6e-9f1a-2c3d4e5f6a7b");
  malo("product_reference", "camiseta");
});

test("vacío es válido (se borra el valor)", () => {
  assert.deepEqual(validarValor("number_integer", "  "), { ok: true, valor: "" });
});

test("interpretarValor devuelve tipos de verdad para la API", () => {
  assert.equal(interpretarValor("number_integer", "42"), 42);
  assert.equal(interpretarValor("boolean", "false"), false);
  assert.deepEqual(interpretarValor("list.single_line_text_field", '["S","M"]'), ["S", "M"]);
  assert.deepEqual(interpretarValor("money", '{"amount":"12.50","currency_code":"EUR"}'), { amount: "12.50", currency_code: "EUR" });
  assert.equal(interpretarValor("single_line_text_field", "hola"), "hola");
});

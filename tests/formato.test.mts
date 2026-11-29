import assert from "node:assert/strict";
import { test } from "node:test";
import { aCentimos, aHandle, centimosATexto, combinaciones, htmlATexto, textoAHtml } from "../src/lib/catalogo/formato.ts";

test("aCentimos entiende el formato español y rechaza basura", () => {
  assert.equal(aCentimos("12,50"), 1250);
  assert.equal(aCentimos("12.50"), 1250);
  assert.equal(aCentimos("12"), 1200);
  assert.equal(aCentimos("1.234,5"), 123450);
  assert.equal(aCentimos("19,99 €"), 1999);
  assert.equal(aCentimos("0,05"), 5);
  assert.equal(aCentimos(""), null);
  assert.equal(aCentimos("-3"), null);
  assert.equal(aCentimos("12,345"), null);
  assert.equal(aCentimos("1.234"), 123400);
  assert.equal(aCentimos("1,2,3"), null);
  assert.equal(aCentimos("doce"), null);
});

test("centimosATexto es la inversa", () => {
  for (const c of [0, 5, 1250, 123450, 1999]) assert.equal(aCentimos(centimosATexto(c)), c);
  assert.equal(centimosATexto(null), "");
});

test("aHandle", () => {
  assert.equal(aHandle("Camiseta de Algodón Ñandú"), "camiseta-de-algodon-nandu");
  assert.equal(aHandle("  --Hola!!  "), "hola");
});

test("descripción: texto → HTML seguro → texto", () => {
  const texto = "Primer párrafo con <script>.\n\nSegundo & «último»\ncon salto.";
  const html = textoAHtml(texto);
  assert.equal(html, "<p>Primer párrafo con &lt;script&gt;.</p><p>Segundo &amp; «último»<br>con salto.</p>");
  assert.equal(htmlATexto(html), texto);
});

test("combinaciones de opciones", () => {
  assert.deepEqual(combinaciones([["S", "M"], ["Rojo", "Azul"]]), [
    ["S", "Rojo"],
    ["S", "Azul"],
    ["M", "Rojo"],
    ["M", "Azul"],
  ]);
  assert.deepEqual(combinaciones([]), [[]]);
});

import { normalizarTelefono } from "../src/lib/clientes/esquemas.ts";

test("normalizarTelefono", () => {
  assert.equal(normalizarTelefono("+34", "612 34 56 78"), "+34612345678");
  assert.equal(normalizarTelefono("+34", "+57 300 123 4567"), "+573001234567");
  assert.equal(normalizarTelefono("+34", "0612345678"), "+34612345678");
  assert.equal(normalizarTelefono("+34", "  "), null);
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { aCsv, celdaCsv, importeCsv } from "../src/lib/csv.ts";

test("celdas: comillas, separador y saltos de línea", () => {
  assert.equal(celdaCsv('Taza "grande"'), '"Taza ""grande"""');
  assert.equal(celdaCsv("a;b"), '"a;b"');
  assert.equal(celdaCsv("línea 1\nlínea 2"), '"línea 1\nlínea 2"');
  assert.equal(celdaCsv(null), "");
  assert.equal(celdaCsv(["verano", "algodón"]), "verano, algodón");
});

test("no deja pasar fórmulas a la hoja de cálculo", () => {
  for (const f of ["=HYPERLINK(\"http://x\")", "+1+1", "-2+3", "@SUM(A1)", "\tcmd"]) {
    assert.ok(celdaCsv(f).replace(/^"/, "").startsWith("'"), f);
  }
});

test("importes con coma decimal y archivo con BOM y CRLF", () => {
  assert.equal(importeCsv(4495), "44,95");
  assert.equal(importeCsv("5"), "0,05");
  assert.equal(importeCsv(null), "");
  const csv = aCsv(["A", "B"], [[1, "x"]]);
  assert.ok(csv.startsWith("﻿A;B\r\n1;x"));
});

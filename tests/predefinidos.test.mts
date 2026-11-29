import assert from "node:assert/strict";
import { test } from "node:test";
import { esquemaConsulta } from "../src/lib/informes/motor.ts";
import { CATEGORIAS, PREDEFINIDOS } from "../src/lib/informes/predefinidos.ts";
import { consultaDe } from "../src/lib/informes/vista.ts";

test("los informes predefinidos: unos 70, ids únicos y válidos, en todas las categorías", () => {
  assert.ok(PREDEFINIDOS.length >= 70, `hay ${PREDEFINIDOS.length}`);
  const ids = PREDEFINIDOS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length, "ids repetidos");
  assert.equal(new Set(PREDEFINIDOS.map((p) => p.nombre)).size, ids.length, "nombres repetidos");
  for (const c of Object.keys(CATEGORIAS)) assert.ok(PREDEFINIDOS.some((p) => p.categoria === c), `categoría vacía: ${c}`);
  for (const p of PREDEFINIDOS) {
    assert.match(p.id, /^[a-z0-9-]{1,80}$/, p.id); // la clave cabe en report_preferences
    assert.ok(p.descripcion.length > 5, p.id);
    const r = esquemaConsulta.safeParse(consultaDe(p.estado, "2026-11-29"));
    assert.ok(r.success, `${p.id}: ${r.success ? "" : r.error.issues[0].message}`);
  }
});

test("los predefinidos con visualización avanzada cumplen lo que esa visualización necesita", async () => {
  const { requisitoVista, esAvanzada } = await import("../src/lib/informes/avanzadas.ts");
  const { catalogo } = await import("../src/lib/informes/registro.ts");
  const cat = catalogo();
  const avanzados = PREDEFINIDOS.filter((p) => esAvanzada(p.estado.vista.tipo));
  assert.ok(avanzados.length >= 10, `hay ${avanzados.length}`);
  for (const t of ["calendario", "arbol", "dispersion", "cascada", "embudo", "rfm"]) assert.ok(avanzados.some((p) => p.estado.vista.tipo === t), `ninguno usa ${t}`);
  for (const p of avanzados) assert.equal(requisitoVista(p.estado, cat[p.estado.conjunto]), null, p.id);
});

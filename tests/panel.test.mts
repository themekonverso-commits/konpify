import assert from "node:assert/strict";
import { test } from "node:test";
import { esquemaConsulta } from "../src/lib/informes/motor.ts";
import { TARJETAS, leerPeriodo } from "../src/lib/informes/panel-tarjetas.ts";
import { predefinido } from "../src/lib/informes/predefinidos.ts";
import { consultaDe, esquemaEstado } from "../src/lib/informes/vista.ts";

test("las 19 tarjetas del panel son consultas válidas y enlazan a informes que existen", () => {
  assert.equal(TARJETAS.length, 19);
  assert.equal(new Set(TARJETAS.map((t) => t.id)).size, 19);
  for (const t of TARJETAS) {
    if (t.informe) assert.ok(predefinido(t.informe), `${t.id}: informe «${t.informe}» no existe`);
    if (t.forma === "cohortes") continue;
    const estado = esquemaEstado.parse({ conjunto: t.conjunto, metricas: t.metricas, dimensiones: t.dimensiones ?? [], filtros: t.filtros ?? [], orden: t.orden });
    const r = esquemaConsulta.safeParse({ ...consultaDe(estado, "2026-11-29"), ...(t.limite ? { limite: t.limite } : {}) });
    assert.ok(r.success, `${t.id}: ${r.success ? "" : r.error.issues[0].message}`);
  }
});

test("el periodo del panel en la URL", () => {
  assert.deepEqual(leerPeriodo(undefined, undefined), { rango: { atajo: "ult30" }, comparar: "periodo_anterior" });
  assert.deepEqual(leerPeriodo("ult7", "ano_anterior"), { rango: { atajo: "ult7" }, comparar: "ano_anterior" });
  assert.deepEqual(leerPeriodo("2026-11-30_2026-11-01", "no"), { rango: { desde: "2026-11-01", hasta: "2026-11-30" }, comparar: "no" });
  assert.deepEqual(leerPeriodo("ult7", "2026-10-01_2026-10-07").comparar, { desde: "2026-10-01", hasta: "2026-10-07" });
  // Algo raro vuelve al valor por defecto en lugar de romper la página.
  assert.deepEqual(leerPeriodo("drop table", "x"), { rango: { atajo: "ult30" }, comparar: "periodo_anterior" });
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { CONJUNTOS } from "../src/lib/informes/registro.ts";
import { compilar, cubetas, esCociente, esquemaConsulta, etiquetaValor, periodoComparacion } from "../src/lib/informes/motor.ts";

const base = { conjunto: "ventas", metricas: ["ventas_totales"], desde: "2026-11-01", hasta: "2026-11-30" } as const;
const error = (entrada: object) => {
  const r = esquemaConsulta.safeParse(entrada);
  assert.equal(r.success, false);
  return r.error!.issues.map((i) => i.message).join(" | ");
};

test("el registro está completo: cada métrica tiene nombre, explicación, fórmula y formato", () => {
  let n = 0;
  for (const [id, c] of Object.entries(CONJUNTOS)) {
    assert.ok(c.base.includes("$1"), `${id} filtra por tienda`);
    assert.ok(/as fecha/.test(c.base), `${id} expone fecha`);
    for (const [mid, m] of Object.entries(c.metricas)) {
      n++;
      assert.ok(m.nombre && m.descripcion && m.formula && m.formato && m.sql, `${id}.${mid}`);
      // Ningún SQL del registro tiene parámetros más allá de los 4 fijos.
      assert.ok(!/\$[5-9]/.test(m.sql), `${id}.${mid}`);
    }
    for (const [did, d] of Object.entries(c.dimensiones)) assert.ok(d.nombre && d.sql, `${id}.${did}`);
  }
  assert.ok(n >= 40, `hay ${n} métricas`);
});

test("validación: identificadores del registro, límites y rangos", () => {
  assert.ok(esquemaConsulta.safeParse(base).success);
  assert.match(error({ ...base, metricas: ["ventas_totales; drop table orders"] }), /no existe en Ventas/);
  assert.match(error({ ...base, dimensiones: ["producto", "producto"] }), /repetidas/);
  assert.match(error({ ...base, dimensiones: ["dia", "mes"] }), /Solo una dimensión de tiempo/);
  assert.match(error({ ...base, dimensiones: ["pagina_destino"] }), /no existe en Ventas/);
  assert.match(error({ ...base, desde: "2026-12-01" }), /anterior a la inicial/);
  assert.match(error({ ...base, desde: "2023-01-01" }), /2 años/);
  assert.match(error({ ...base, desde: "2026-10-01", dimensiones: ["hora"] }), /31 días/);
  assert.match(error({ ...base, filtros: [{ dimension: "producto", operador: "es", valores: [] }] }), /al menos un valor/);
  assert.match(error({ ...base, orden: { campo: "pedidos", dir: "desc" } }), /Solo se puede ordenar/);
  assert.match(error({ ...base, conjunto: "pg_catalog" }), /Conjunto de datos no válido/);
  assert.match(error({ ...base, desde: "2026-02-30" }), /Fecha no válida/);
});

test("los valores de los filtros solo viajan como parámetros", () => {
  const c = esquemaConsulta.parse({
    ...base,
    dimensiones: ["producto"],
    filtros: [
      { dimension: "producto", operador: "contiene", valores: ["x' or 1=1 --", "50%_"] },
      { dimension: "canal", operador: "es", valores: ["admin"] },
    ],
  });
  const q = compilar(c, { desde: c.desde, hasta: c.hasta }, "tienda", "Europe/Madrid", { limite: 10 });
  assert.ok(!q.sql.includes("or 1=1"));
  assert.ok(!q.sql.includes("admin'"));
  assert.deepEqual(q.parametros.slice(0, 4), ["tienda", "2026-11-01", "2026-11-30", "Europe/Madrid"]);
  // Los comodines del usuario se escapan: busca «50%_» literal.
  assert.equal(q.parametros[4], JSON.stringify(["%x' or 1=1 --%", "%50\\%\\_%"]));
  assert.equal(q.parametros[5], JSON.stringify(["admin"]));
  assert.equal(q.parametros[6], 10);
});

test("periodos de comparación", () => {
  assert.deepEqual(periodoComparacion({ desde: "2026-11-01", hasta: "2026-11-30", comparar: "periodo_anterior" }), { desde: "2026-10-02", hasta: "2026-10-31" });
  assert.deepEqual(periodoComparacion({ desde: "2026-11-29", hasta: "2026-11-29", comparar: "periodo_anterior" }), { desde: "2026-11-28", hasta: "2026-11-28" });
  assert.deepEqual(periodoComparacion({ desde: "2028-02-29", hasta: "2028-03-01", comparar: "ano_anterior" }), { desde: "2027-02-28", hasta: "2027-03-01" });
  assert.equal(periodoComparacion({ desde: "2026-11-01", hasta: "2026-11-30", comparar: "no" }), null);
});

test("cubetas de tiempo iguales a las del SQL", () => {
  assert.equal(cubetas("dia", "2026-11-01", "2026-11-30").length, 30);
  assert.deepEqual(cubetas("semana", "2026-11-04", "2026-11-17"), ["2026-11-02", "2026-11-09", "2026-11-16"]);
  assert.deepEqual(cubetas("mes", "2026-11-20", "2027-01-05"), ["2026-11", "2026-12", "2027-01"]);
  assert.deepEqual(cubetas("trimestre", "2026-08-01", "2027-01-01"), ["2026-T3", "2026-T4", "2027-T1"]);
  assert.deepEqual(cubetas("ano", "2025-06-01", "2026-01-01"), ["2025", "2026"]);
  assert.equal(cubetas("hora", "2026-11-01", "2026-11-02").length, 48);
  assert.equal(cubetas("hora", "2026-11-01", "2026-11-01")[13], "2026-11-01T13:00");
  assert.equal(cubetas("hora_del_dia", "2026-11-01", "2026-11-30").length, 24);
});

test("etiquetas y valores vacíos", () => {
  const v = CONJUNTOS.ventas.dimensiones;
  assert.equal(etiquetaValor(v.estado_pago, "paid"), "Pagado");
  assert.equal(etiquetaValor(v.producto, null), "Envío, impuestos y devoluciones");
  assert.equal(etiquetaValor(v.dia, "2026-11-29"), "29 nov 2026");
  assert.equal(etiquetaValor(v.mes, "2026-11"), "noviembre de 2026");
  assert.equal(etiquetaValor(v.dia_de_la_semana, "1"), "lunes");
  assert.equal(etiquetaValor(v.pais_envio, "ES"), "España");
  assert.equal(etiquetaValor(v.pais_envio, null), "Sin envío");
  assert.equal(esCociente(CONJUNTOS.ventas.metricas.valor_medio_pedido.sql), true);
  assert.equal(esCociente(CONJUNTOS.ventas.metricas.ventas_brutas.sql), false);
  assert.equal(esCociente(CONJUNTOS.pedidos.metricas.horas_hasta_preparar.sql), true);
});

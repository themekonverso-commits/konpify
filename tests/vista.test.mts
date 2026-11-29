import assert from "node:assert/strict";
import { test } from "node:test";
import type { Resultado } from "../src/lib/informes/motor.ts";
import { esquemaConsulta } from "../src/lib/informes/motor.ts";
import { CONJUNTOS } from "../src/lib/informes/registro.ts";
import { IDS_CONJUNTO, codificar, csvDeResultado, consultaDe, decodificar, escala, estadoInicial, formatear, resolverRango, seriesDe, variacion } from "../src/lib/informes/vista.ts";

test("atajos de fecha relativos a «hoy» de la tienda", () => {
  const hoy = "2026-11-29"; // domingo
  assert.deepEqual(resolverRango({ atajo: "hoy" }, hoy), { desde: hoy, hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "ayer" }, hoy), { desde: "2026-11-28", hasta: "2026-11-28" });
  assert.deepEqual(resolverRango({ atajo: "ult7" }, hoy), { desde: "2026-11-23", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "ult30" }, hoy), { desde: "2026-10-31", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "semana" }, hoy), { desde: "2026-11-23", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "mes" }, hoy), { desde: "2026-11-01", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "trimestre" }, hoy), { desde: "2026-10-01", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "ano" }, hoy), { desde: "2026-01-01", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "mes_pasado" }, hoy), { desde: "2026-10-01", hasta: "2026-10-31" });
  assert.deepEqual(resolverRango({ atajo: "mes_pasado" }, "2027-01-15"), { desde: "2026-12-01", hasta: "2026-12-31" });
  assert.deepEqual(resolverRango({ atajo: "mes_pasado" }, "2028-03-02"), { desde: "2028-02-01", hasta: "2028-02-29" });
  assert.deepEqual(resolverRango({ atajo: "ult12meses" }, hoy), { desde: "2025-12-01", hasta: hoy });
  assert.deepEqual(resolverRango({ atajo: "ano_pasado" }, hoy), { desde: "2025-01-01", hasta: "2025-12-31" });
  assert.deepEqual(resolverRango({ desde: "2026-01-01", hasta: "2026-01-31" }, hoy), { desde: "2026-01-01", hasta: "2026-01-31" });
});

test("el estado viaja en la URL y uno roto vuelve al de por defecto", () => {
  const e = { ...estadoInicial("sesiones"), filtros: [{ dimension: "ciudad", operador: "es", valores: ["Bogotá", "Ciudad de México"] }] };
  const t = codificar(e);
  assert.match(t, /^[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodificar(t), e);
  assert.deepEqual(decodificar("no-es-json"), estadoInicial());
  assert.deepEqual(decodificar(codificar({ ...e, conjunto: "pg_catalog" })), estadoInicial());
  assert.deepEqual(decodificar(null, "pedidos"), estadoInicial("pedidos"));
});

test("cada informe inicial es una consulta válida para el motor", () => {
  assert.deepEqual([...IDS_CONJUNTO].sort(), Object.keys(CONJUNTOS).sort());
  for (const c of ["ventas", "pedidos", "sesiones", "clientes", "inventario"] as const) {
    const r = esquemaConsulta.safeParse(consultaDe(estadoInicial(c), "2026-11-29"));
    assert.ok(r.success, `${c}: ${r.success ? "" : r.error.issues[0].message}`);
  }
});

test("formato y variación", () => {
  assert.equal(formatear(123456, "dinero", "EUR", "es-ES").replace(/\s/g, " "), "1234,56 €");
  assert.equal(formatear(0.256, "porcentaje", "EUR", "es-ES"), "25,6 %");
  assert.equal(formatear(null, "dinero", "EUR", "es-ES"), "—");
  assert.deepEqual(variacion(120, 100), { texto: "↑20 %", sube: true });
  assert.deepEqual(variacion(-50, 100), { texto: "↓150 %", sube: false });
  assert.equal(variacion(5, 0), null);
});

test("escala con el cero dentro, también con negativos", () => {
  assert.deepEqual(escala(0, 95).marcas, [0, 25, 50, 75, 100]);
  const n = escala(-1500, 4500);
  assert.ok(n.min <= -1500 && n.max >= 4500 && n.marcas.includes(0));
  assert.deepEqual(escala(0, 0), { min: 0, max: 1, marcas: [0, 1] });
});

const fila = (dims: [string, string][], valores: number[], comp: (number | null)[] | null = null) => ({
  dimensiones: dims.map(([valor, etiqueta]) => ({ valor, etiqueta })),
  valores,
  comparacion: comp,
  dimensionesComparacion: null,
});

test("series: una dimensión, métricas de la misma unidad y nunca dos ejes", () => {
  const r: Resultado = {
    columnas: [
      { id: "dia", nombre: "Día", tipo: "dimension" },
      { id: "ventas_totales", nombre: "Ventas totales", tipo: "metrica", formato: "dinero" },
      { id: "pedidos", nombre: "Pedidos", tipo: "metrica", formato: "numero" },
      { id: "envio", nombre: "Envío", tipo: "metrica", formato: "dinero" },
    ],
    filas: [fila([["2026-11-01", "1 nov"]], [100, 1, 5]), fila([["2026-11-02", "2 nov"]], [200, 2, 0])],
    totales: [300, 3, 5],
    totalesComparacion: null,
    periodo: { desde: "2026-11-01", hasta: "2026-11-02" },
    comparacion: null,
    truncado: false,
    ejeTiempo: null,
  };
  const d = seriesDe(r, () => true)!;
  assert.deepEqual(d.series.map((s) => s.id), ["ventas_totales", "envio"]);
  assert.deepEqual(d.fueraDeGrafica, ["Pedidos"]);
  assert.equal(d.series[0].color, "#de2a2a");
  assert.equal(d.series[0].comparacion, null); // dos series: sin comparación en la gráfica
});

test("series: dos dimensiones, las 6 mayores y el resto en «Otros»", () => {
  const ciudades = ["A", "B", "C", "D", "E", "F", "G", "H"];
  const filas = ciudades.flatMap((c, i) => [fila([["d1", "Día 1"], [c, c]], [100 - i]), fila([["d2", "Día 2"], [c, c]], [10])]);
  const r: Resultado = {
    columnas: [
      { id: "dia", nombre: "Día", tipo: "dimension" },
      { id: "ciudad", nombre: "Ciudad", tipo: "dimension" },
      { id: "sesiones", nombre: "Sesiones", tipo: "metrica", formato: "numero" },
    ],
    filas,
    totales: [0],
    totalesComparacion: null,
    periodo: { desde: "2026-11-01", hasta: "2026-11-02" },
    comparacion: null,
    truncado: false,
    ejeTiempo: null,
  };
  const d = seriesDe(r, () => true)!;
  assert.deepEqual(d.series.map((s) => s.nombre), ["A", "B", "C", "D", "E", "F", "Otros"]);
  assert.deepEqual(d.series[6].valores, [94 + 93, 20]);
  assert.equal(d.agrupadoEnOtros, 2);
  // Una tasa no se suma: sin «Otros», solo las 7 mayores.
  assert.deepEqual(seriesDe(r, () => false)!.series.length, 7);
});

test("series: una media no comparte eje con un total y el eje de tiempo sale completo", () => {
  const r: Resultado = {
    columnas: [
      { id: "hora_del_dia", nombre: "Hora", tipo: "dimension" },
      { id: "fuente", nombre: "Fuente", tipo: "dimension" },
      { id: "sesiones", nombre: "Sesiones", tipo: "metrica", formato: "numero" },
    ],
    filas: [fila([["17", "17:00"], ["social", "Redes"]], [5])],
    totales: [5],
    totalesComparacion: null,
    periodo: { desde: "2026-11-01", hasta: "2026-11-01" },
    comparacion: null,
    truncado: false,
    ejeTiempo: Array.from({ length: 24 }, (_, h) => ({ valor: String(h).padStart(2, "0"), etiqueta: `${h}:00` })),
  };
  const d = seriesDe(r, () => true)!;
  assert.equal(d.categorias.length, 24);
  assert.equal(d.series[0].valores[17], 5);
  assert.equal(d.series[0].valores[3], 0);
  const r2: Resultado = {
    ...r,
    columnas: [r.columnas[0], { id: "ventas", nombre: "Ventas", tipo: "metrica", formato: "dinero" }, { id: "medio", nombre: "Medio", tipo: "metrica", formato: "dinero" }],
    filas: [fila([["17", "17:00"]], [100, 50])],
    totales: [100, 50],
    ejeTiempo: null,
  };
  const d2 = seriesDe(r2, (id) => id !== "medio")!;
  assert.deepEqual(d2.series.map((x) => x.id), ["ventas"]);
  assert.deepEqual(d2.fueraDeGrafica, ["Medio"]);
});

test("CSV del informe: resumen primero, coma decimal, comparación y fórmulas neutralizadas", () => {
  const r: Resultado = {
    columnas: [
      { id: "producto", nombre: "Producto", tipo: "dimension" },
      { id: "ventas", nombre: "Ventas", tipo: "metrica", formato: "dinero" },
      { id: "tasa", nombre: "Tasa", tipo: "metrica", formato: "porcentaje" },
    ],
    filas: [fila([["x", "=HYPERLINK(\"mal\")"]], [123456, 0.256], [100000, null])],
    totales: [123456, 0.256],
    totalesComparacion: [100000, null],
    periodo: { desde: "2026-11-01", hasta: "2026-11-30" },
    comparacion: { desde: "2026-10-02", hasta: "2026-10-31" },
    truncado: false,
    ejeTiempo: null,
  };
  const lineas = csvDeResultado(r, "EUR").replace(/^\uFEFF/, "").trim().split("\r\n");
  assert.equal(lineas[0], "Producto;Ventas (EUR);Ventas (EUR) · comparación;Tasa (%);Tasa (%) · comparación");
  assert.equal(lineas[1], "Resumen;1234,56;1000;25,6;");
  assert.equal(lineas[2], `"'=HYPERLINK(""mal"")";1234,56;1000;25,6;`);
});

test("minúscula solo en la inicial de una palabra normal", async () => {
  const { enMinuscula } = await import("../src/lib/informes/vista.ts");
  assert.equal(enMinuscula("Recencia (R)"), "recencia (R)");
  assert.equal(enMinuscula("SKU"), "SKU");
  assert.equal(enMinuscula("Día"), "día");
});

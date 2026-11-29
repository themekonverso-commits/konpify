import assert from "node:assert/strict";
import { test } from "node:test";
import { conOtros, cuadricular, escalon, pasosCascada, requisitoVista, segmentoRfm, semanasCalendario } from "../src/lib/informes/avanzadas.ts";
import { catalogo } from "../src/lib/informes/registro.ts";
import { esquemaEstado } from "../src/lib/informes/vista.ts";

const cat = catalogo();
const estado = (o: object) => esquemaEstado.parse(o);

test("calendario: semanas de lunes a domingo, sin inventar días fuera del periodo", () => {
  // 1-nov-2026 es domingo; 30-nov, lunes.
  const { semanas, meses } = semanasCalendario("2026-11-01", "2026-11-30");
  assert.equal(semanas.length, 6);
  assert.equal(semanas[0].inicio, "2026-10-26");
  assert.deepEqual(semanas[0].dias, [null, null, null, null, null, null, "2026-11-01"]);
  assert.deepEqual(semanas[5].dias, ["2026-11-30", null, null, null, null, null, null]);
  assert.equal(semanas.flatMap((s) => s.dias).filter(Boolean).length, 30);
  assert.deepEqual(meses, [{ semana: 0, mes: "2026-11" }]);
  // Varios meses: una etiqueta por mes, en la semana de su día 1.
  const largo = semanasCalendario("2026-09-01", "2026-11-30");
  assert.deepEqual(
    largo.meses.map((m) => m.mes),
    ["2026-09", "2026-10", "2026-11"],
  );
  assert.ok(largo.semanas[largo.meses[1].semana].dias.includes("2026-10-01"));
  // Un primer mes de 2 semanas no lleva etiqueta: pisaría la del mes siguiente.
  assert.deepEqual(
    semanasCalendario("2026-09-15", "2026-11-30").meses.map((m) => m.mes),
    ["2026-10", "2026-11"],
  );
});

test("escalones de la rampa: cero aparte y el máximo en el último", () => {
  assert.equal(escalon(0, 100), -1);
  assert.equal(escalon(null, 100), -1);
  assert.equal(escalon(-5, 100), -1);
  assert.equal(escalon(1, 100), 0);
  assert.equal(escalon(20, 100), 0);
  assert.equal(escalon(21, 100), 1);
  assert.equal(escalon(100, 100), 4);
});

test("cascada: subtotales desde cero y el resto apilado; nunca se maquilla un subtotal", () => {
  const ids = ["ventas_brutas", "descuentos", "devoluciones", "ventas_netas", "envio", "impuestos_anadidos", "ventas_totales"];
  const p = pasosCascada(ids, [10000, 500, -1500, 8000, 700, 210, 8910]);
  assert.deepEqual(
    p.map((x) => [x.tipo, x.de, x.a]),
    [
      ["total", 0, 10000],
      ["resta", 10000, 9500], // descuentos: positivos pero restan
      ["resta", 9500, 8000],
      ["total", 0, 8000],
      ["suma", 8000, 8700],
      ["suma", 8700, 8910],
      ["total", 0, 8910],
    ],
  );
  // Un subtotal que no cuadra se dibuja con su valor y la cuenta sigue desde él.
  const raro = pasosCascada(["ventas_brutas", "envio", "ventas_totales", "impuestos"], [100, 10, 50, 5]);
  assert.deepEqual(raro.at(-1), { id: "impuestos", tipo: "suma", de: 50, a: 55, valor: 5 });
});

test("mapa de árbol: áreas proporcionales que llenan el rectángulo sin solaparse", () => {
  const items = [6, 6, 4, 3, 2, 2, 1].map((v, i) => ({ item: `c${i}`, valor: v }));
  const c = cuadricular(items, 600, 400);
  assert.equal(c.length, 7);
  const area = c.reduce((s, x) => s + x.ancho * x.alto, 0);
  assert.ok(Math.abs(area - 600 * 400) < 1e-6);
  for (const x of c) {
    const esperado = (items.find((i) => i.item === x.item)!.valor / 24) * 600 * 400;
    assert.ok(Math.abs(x.ancho * x.alto - esperado) < 1e-6, x.item);
    assert.ok(x.x >= -1e-9 && x.y >= -1e-9 && x.x + x.ancho <= 600 + 1e-6 && x.y + x.alto <= 400 + 1e-6);
  }
  for (let i = 0; i < c.length; i++)
    for (let j = i + 1; j < c.length; j++) {
      const a = c[i],
        b = c[j];
      const solapa = a.x + 1e-6 < b.x + b.ancho && b.x + 1e-6 < a.x + a.ancho && a.y + 1e-6 < b.y + b.alto && b.y + 1e-6 < a.y + a.alto;
      assert.ok(!solapa, `${a.item} y ${b.item}`);
    }
  // Valores cero o negativos fuera; nada que repartir, nada que dibujar.
  assert.equal(
    cuadricular(
      [
        { item: "x", valor: -3 },
        { item: "y", valor: 0 },
      ],
      100,
      100,
    ).length,
    0,
  );
  const agrupado = conOtros(
    [5, 4, 3, 2, 1].map((v) => ({ etiqueta: String(v), valor: v })),
    3,
    (resto) => ({ etiqueta: "Otros", valor: resto.reduce((s, r) => s + r.valor, 0) }),
  );
  assert.deepEqual(
    agrupado.map((a) => [a.etiqueta, a.valor]),
    [
      ["5", 5],
      ["4", 4],
      ["Otros", 6],
    ],
  );
});

test("cuadrícula RFM: los 25 cruces caen en un segmento", () => {
  const vistos = new Set<string>();
  for (let r = 1; r <= 5; r++) for (let fm = 1; fm <= 5; fm++) vistos.add(segmentoRfm(r, fm));
  assert.equal(vistos.size, 8);
  assert.equal(segmentoRfm(5, 5), "campeones");
  assert.equal(segmentoRfm(1, 5), "en_riesgo");
  assert.equal(segmentoRfm(1, 1), "perdidos");
});

test("cada visualización avanzada dice qué le falta y cómo arreglarlo", () => {
  const ventas = cat.ventas;
  const cal = requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales"], dimensiones: ["producto"], vista: { tipo: "calendario" } }), ventas);
  assert.deepEqual(cal?.arreglo?.cambios, { dimensiones: ["dia"] });
  assert.equal(requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales"], dimensiones: ["dia"], vista: { tipo: "calendario" } }), ventas), null);

  const casc = requisitoVista(
    estado({ conjunto: "ventas", metricas: ["ventas_brutas", "ventas_netas"], dimensiones: ["dia"], vista: { tipo: "cascada" } }),
    ventas,
  );
  assert.deepEqual(casc?.arreglo?.cambios.dimensiones, []);
  assert.match(
    requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales", "pedidos"], vista: { tipo: "cascada" } }), ventas)!.mensaje,
    /misma unidad/,
  );

  const arbol = requisitoVista(
    estado({ conjunto: "ventas", metricas: ["ventas_totales"], dimensiones: ["dia", "producto"], vista: { tipo: "arbol" } }),
    ventas,
  );
  assert.deepEqual(arbol?.arreglo?.cambios, { dimensiones: ["producto"] });
  assert.match(
    requisitoVista(estado({ conjunto: "ventas", metricas: ["valor_medio_pedido"], dimensiones: ["producto"], vista: { tipo: "arbol" } }), ventas)!.mensaje,
    /suma/,
  );

  assert.match(
    requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales"], dimensiones: ["producto"], vista: { tipo: "dispersion" } }), ventas)!.mensaje,
    /dos métricas/,
  );
  assert.equal(
    requisitoVista(
      estado({ conjunto: "ventas", metricas: ["articulos_vendidos", "ventas_netas"], dimensiones: ["producto"], vista: { tipo: "dispersion" } }),
      ventas,
    ),
    null,
  );

  const rfm = requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales"], vista: { tipo: "rfm" } }), ventas);
  assert.equal(rfm?.arreglo?.cambios.conjunto, "rfm");
  assert.equal(requisitoVista(estado({ conjunto: "rfm", metricas: ["clientes"], dimensiones: ["fm", "r"], vista: { tipo: "rfm" } }), cat.rfm), null);
  // Las visualizaciones de siempre no piden nada.
  assert.equal(requisitoVista(estado({ conjunto: "ventas", metricas: ["ventas_totales"], vista: { tipo: "linea" } }), ventas), null);
});

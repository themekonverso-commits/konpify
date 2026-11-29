import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const mapa = JSON.parse(readFileSync(new URL("../src/lib/analitica/mapa-mundo.json", import.meta.url), "utf8")) as {
  ancho: number;
  alto: number;
  transformacion: { x: [number, number]; y: [number, number] };
  puntos: [number, number][];
};
const xy = (lat: number, lon: number) => [lon * mapa.transformacion.x[0] + mapa.transformacion.x[1], lat * mapa.transformacion.y[0] + mapa.transformacion.y[1]];
const distanciaATierra = (lat: number, lon: number) => {
  const [x, y] = xy(lat, lon);
  return Math.min(...mapa.puntos.map(([px, py]) => Math.hypot(px - x, py - y)));
};

test("mapa plano: los marcadores caen sobre la rejilla de tierra", () => {
  assert.ok(mapa.puntos.length > 3000);
  for (const [nombre, lat, lon] of [["Madrid", 40.42, -3.7], ["Bogotá", 4.71, -74.07], ["Sídney", -33.87, 151.21], ["Nueva York", 40.71, -74.0], ["Ciudad de México", 19.43, -99.13]] as const) {
    assert.ok(distanciaATierra(lat, lon) <= 1.5, `${nombre} cae fuera de tierra (${distanciaATierra(lat, lon).toFixed(2)})`);
  }
  // En mitad del Atlántico no hay tierra.
  assert.ok(distanciaATierra(30, -40) > 3);
  const [x, y] = xy(0, 0);
  assert.ok(x > 0 && x < mapa.ancho && y > 0 && y < mapa.alto);
});

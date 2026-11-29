/**
 * Genera la rejilla de puntos del mapa plano (vista en tiempo real) con dotted-map, una sola vez.
 * Salida: src/lib/analitica/mapa-mundo.json con la proyección equirectangular, que es lineal:
 *   x = (lng − lngMin) / (lngMax − lngMin) · ancho      y = (latMax − lat) / (latMax − latMin) · alto
 * Así el navegador coloca los marcadores sin cargar la librería ni los contornos de los países.
 *
 *   node scripts/analitica/generar-mapa.mts
 */
import { writeFileSync } from "node:fs";
import DottedMap from "dotted-map";

const REGION = { lat: { min: -56, max: 80 }, lng: { min: -170, max: 190 } };
const mapa = new DottedMap({ height: 68, grid: "vertical", region: REGION, projection: { name: "equirectangular" } });
const puntos = mapa.getPoints() as { x: number; y: number }[];
const xs = puntos.map((p) => p.x);
const ys = puntos.map((p) => p.y);

// La transformación lineal se AJUSTA con pins de la propia librería repartidos por el mundo
// (mínimos cuadrados), en lugar de suponerla: así los marcadores caen sobre la rejilla.
const { width, height } = (mapa as unknown as { image: { width: number; height: number } }).image;
const muestras: [number, number][] = [];
for (let lat = -50; lat <= 70; lat += 24) for (let lng = -160; lng <= 170; lng += 66) muestras.push([lat, lng]);
const pins = muestras.map(([lat, lng], i) => {
  const m = new DottedMap({ height: 68, grid: "vertical", region: REGION, projection: { name: "equirectangular" } });
  m.addPin({ lat, lng, data: String(i) });
  const p = (m.getPoints() as { x: number; y: number; data?: string }[]).find((q) => q.data === String(i))!;
  return { lat, lng, x: p.x, y: p.y };
});
const ajustar = (xs: number[], ys: number[]) => {
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b) / n;
  const my = ys.reduce((a, b) => a + b) / n;
  const a = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0) / xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  return { a, b: my - a * mx };
};
const ax = ajustar(pins.map((p) => p.lng), pins.map((p) => p.x));
const ay = ajustar(pins.map((p) => p.lat), pins.map((p) => p.y));
const errores = pins.map((p) => Math.hypot(ax.a * p.lng + ax.b - p.x, ay.a * p.lat + ay.b - p.y));
console.log(`ajuste x = ${ax.a.toFixed(5)}·lng + ${ax.b.toFixed(3)}; y = ${ay.a.toFixed(5)}·lat + ${ay.b.toFixed(3)}; error máx ${Math.max(...errores).toFixed(2)} (los pins se ajustan a la rejilla: ≤ 0,5–1 es redondeo)`);

writeFileSync(
  new URL("../../src/lib/analitica/mapa-mundo.json", import.meta.url),
  JSON.stringify({
    fuente: "dotted-map 3.1.0 (MIT), proyección equirectangular",
    region: REGION,
    ancho: width,
    alto: height,
    // x = lng · x[0] + x[1]; y = lat · y[0] + y[1]
    transformacion: { x: [ax.a, ax.b], y: [ay.a, ay.b] },
    puntos: puntos.map((p) => [Math.round(p.x * 100) / 100, Math.round(p.y * 100) / 100]),
  }),
);
console.log(`${puntos.length} puntos · ${width.toFixed(1)} × ${height.toFixed(1)} · x ${Math.min(...xs).toFixed(1)}–${Math.max(...xs).toFixed(1)} · y ${Math.min(...ys).toFixed(1)}–${Math.max(...ys).toFixed(1)}`);

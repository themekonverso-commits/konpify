/**
 * Simulador de tráfico para ver la vista en tiempo real en local (solo desarrollo).
 *
 *   pnpm simular                 # 10 minutos, una visita nueva cada 2-6 s
 *   pnpm simular --minutos 3
 *
 * Manda eventos reales a POST /api/storefront/v1/events con la clave de lectura (variable
 * KONPIFY_CLAVE_LECTURA, o la de la tienda de ejemplo en ../konpify-tienda-ejemplo/.env.local;
 * no se imprime). La ubicación va en la cabecera x-konpify-geo, que Konpify solo acepta fuera
 * de producción. Las ciudades y fuentes son inventadas; los productos, los del catálogo real.
 */
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";

const BASE = process.env.KONPIFY_URL ?? "http://localhost:3080/api/storefront/v1";
const minutos = Number(process.argv[process.argv.indexOf("--minutos") + 1]) || 10;

function clave(): string {
  if (process.env.KONPIFY_CLAVE_LECTURA) return process.env.KONPIFY_CLAVE_LECTURA;
  try {
    const env = readFileSync(new URL("../../konpify-tienda-ejemplo/.env.local", import.meta.url), "utf8");
    const m = env.match(/^KONPIFY_CLAVE_LECTURA=(.+)$/m);
    if (m) return m[1].trim();
  } catch {
    // Sin archivo: error abajo.
  }
  throw new Error("Falta KONPIFY_CLAVE_LECTURA (clave de lectura de Configuración › Claves de API).");
}
const CLAVE = clave();

const CIUDADES = [
  { pais: "ES", region: "MD", ciudad: "Madrid", lat: 40.42, lon: -3.7, peso: 8 },
  { pais: "ES", region: "CT", ciudad: "Barcelona", lat: 41.39, lon: 2.17, peso: 6 },
  { pais: "ES", region: "AN", ciudad: "Sevilla", lat: 37.39, lon: -5.98, peso: 4 },
  { pais: "ES", region: "VC", ciudad: "Valencia", lat: 39.47, lon: -0.38, peso: 3 },
  { pais: "ES", region: "CL", ciudad: "Segovia", lat: 40.94, lon: -4.11, peso: 2 },
  { pais: "ES", region: "PV", ciudad: "Bilbao", lat: 43.26, lon: -2.93, peso: 2 },
  { pais: "CO", region: "DC", ciudad: "Bogotá", lat: 4.71, lon: -74.07, peso: 5 },
  { pais: "CO", region: "ANT", ciudad: "Medellín", lat: 6.24, lon: -75.58, peso: 3 },
  { pais: "MX", region: "CMX", ciudad: "Ciudad de México", lat: 19.43, lon: -99.13, peso: 5 },
  { pais: "MX", region: "JAL", ciudad: "Guadalajara", lat: 20.66, lon: -103.35, peso: 2 },
  { pais: "AR", region: "C", ciudad: "Buenos Aires", lat: -34.6, lon: -58.38, peso: 3 },
  { pais: "CL", region: "RM", ciudad: "Santiago", lat: -33.45, lon: -70.67, peso: 2 },
  { pais: "PE", region: "LIM", ciudad: "Lima", lat: -12.05, lon: -77.04, peso: 2 },
];

const FUENTES: { referrer?: string; utm?: Record<string, string>; peso: number }[] = [
  { peso: 5 },
  { referrer: "https://www.google.es/", peso: 6 },
  { referrer: "https://l.instagram.com/", peso: 5 },
  { referrer: "https://www.tiktok.com/", peso: 3 },
  { utm: { source: "facebook", medium: "cpc", campaign: "rebajas" }, peso: 2 },
  { utm: { source: "klaviyo", medium: "email", campaign: "novedades" }, peso: 2 },
  { referrer: "https://blog.ejemplo-moda.es/", peso: 1 },
];

function alAzar<T extends { peso: number }>(lista: T[]): T {
  let r = Math.random() * lista.reduce((a, x) => a + x.peso, 0);
  for (const x of lista) if ((r -= x.peso) <= 0) return x;
  return lista[0];
}
const entre = (a: number, b: number) => a + Math.random() * (b - a);
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function productos(): Promise<string[]> {
  const r = await fetch(`${BASE}/products?limit=50`, { headers: { Authorization: `Bearer ${CLAVE}` } });
  if (!r.ok) throw new Error(`No se pudo leer el catálogo (${r.status}). ¿Está «pnpm dev» encendido?`);
  const j = (await r.json()) as { products?: { handle: string }[]; data?: { handle: string }[] };
  return (j.products ?? j.data ?? []).map((p) => p.handle);
}

let enviados = 0;
let errores = 0;
async function evento(sesion: string, geo: (typeof CIUDADES)[number], fuente: (typeof FUENTES)[number], dispositivo: string, type: string, path: string, extra: object = {}) {
  const r = await fetch(`${BASE}/events`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      Authorization: `Bearer ${CLAVE}`,
      "x-konpify-geo": JSON.stringify({ pais: geo.pais, region: geo.region, ciudad: geo.ciudad, lat: geo.lat + entre(-0.15, 0.15), lon: geo.lon + entre(-0.15, 0.15) }),
    },
    body: JSON.stringify({ consent: true, session_id: sesion, type, path, referrer: fuente.referrer, utm: fuente.utm, device: dispositivo, ...extra }),
  });
  if (r.ok) enviados++;
  else {
    errores++;
    if (errores <= 3) console.error(`  ✗ ${type} ${r.status}: ${await r.text()}`);
  }
}

/** Una visita: entra, mira productos y a veces añade al carrito o llega al pago. */
async function visita(handles: string[]) {
  const sesion = randomUUID();
  const geo = alAzar(CIUDADES);
  const fuente = alAzar(FUENTES);
  const dispositivo = Math.random() < 0.7 ? "mobile" : Math.random() < 0.8 ? "desktop" : "tablet";
  const producto = () => `/productos/${handles[Math.floor(Math.random() * handles.length)]}`;

  const entrada = handles.length && Math.random() < 0.55 ? producto() : "/";
  await evento(sesion, geo, fuente, dispositivo, entrada.startsWith("/productos/") ? "product_viewed" : "page_view", entrada);
  const paginas = Math.floor(entre(0, 5));
  for (let i = 0; i < paginas && handles.length; i++) {
    await esperar(entre(3_000, 12_000));
    await evento(sesion, geo, fuente, dispositivo, "product_viewed", producto());
  }
  if (Math.random() < 0.4) {
    await esperar(entre(3_000, 10_000));
    const articulos = Math.ceil(entre(0, 3));
    await evento(sesion, geo, fuente, dispositivo, "cart_updated", "/carrito", { cart_items: articulos });
    if (Math.random() < 0.45) {
      await esperar(entre(5_000, 20_000));
      await evento(sesion, geo, fuente, dispositivo, "checkout_started", "/carrito");
    }
  }
}

const handles = await productos();
console.log(`▲ Simulando tráfico durante ${minutos} min contra ${BASE} (${handles.length} productos). Ctrl+C para parar.`);
const fin = Date.now() + minutos * 60_000;
const enCurso = new Set<Promise<void>>();
const informe = setInterval(() => console.log(`  ${enviados} eventos · ${enCurso.size} visitas en curso${errores ? ` · ${errores} errores` : ""}`), 15_000);
while (Date.now() < fin) {
  const p = visita(handles).catch((e) => {
    errores++;
    console.error(`  ✗ ${(e as Error).message}`);
  });
  enCurso.add(p);
  void p.finally(() => enCurso.delete(p));
  await esperar(entre(2_000, 6_000));
}
await Promise.all(enCurso);
clearInterval(informe);
console.log(`✓ Listo: ${enviados} eventos${errores ? `, ${errores} errores` : ""}.`);

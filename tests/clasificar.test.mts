import assert from "node:assert/strict";
import { test } from "node:test";
import { clasificarFuente, clasificarPagina, ubicacionDesdeCabeceras } from "../src/lib/analitica/clasificar.ts";

const cab = (o: Record<string, string>) => new Headers(o);

test("fuente: buscadores, redes, email, referente y directo", () => {
  assert.deepEqual(clasificarFuente("www.google.es", undefined), { tipo: "search", nombre: "Google" });
  assert.deepEqual(clasificarFuente("www.google.com.mx", undefined), { tipo: "search", nombre: "Google" });
  assert.deepEqual(clasificarFuente("duckduckgo.com", undefined), { tipo: "search", nombre: "DuckDuckGo" });
  assert.deepEqual(clasificarFuente("l.instagram.com", undefined), { tipo: "social", nombre: "Instagram" });
  assert.deepEqual(clasificarFuente("m.facebook.com", undefined), { tipo: "social", nombre: "Facebook" });
  assert.deepEqual(clasificarFuente("t.co", undefined), { tipo: "social", nombre: "X" });
  assert.deepEqual(clasificarFuente("mail.google.com", undefined), { tipo: "email", nombre: "Gmail" });
  assert.deepEqual(clasificarFuente("blog.ejemplo.es", undefined), { tipo: "referral", nombre: "blog.ejemplo.es" });
  assert.deepEqual(clasificarFuente(null, undefined), { tipo: "direct", nombre: null });
  // Navegar dentro de la propia tienda no es un referente.
  assert.deepEqual(clasificarFuente("www.mitienda.es", undefined, ["mitienda.es"]), { tipo: "direct", nombre: null });
});

test("fuente: las UTM mandan sobre el referente", () => {
  assert.deepEqual(clasificarFuente("www.google.es", { source: "google", medium: "cpc" }), { tipo: "paid", nombre: "Google" });
  assert.deepEqual(clasificarFuente("l.instagram.com", { source: "ig", medium: "paid_social" }), { tipo: "paid", nombre: "Instagram" });
  assert.deepEqual(clasificarFuente(null, { source: "klaviyo", medium: "email" }), { tipo: "email", nombre: "Klaviyo" });
  assert.deepEqual(clasificarFuente(null, { source: "tiktok" }), { tipo: "social", nombre: "TikTok" });
  assert.deepEqual(clasificarFuente(null, { source: "ig", medium: "social" }), { tipo: "social", nombre: "Instagram" });
  assert.deepEqual(clasificarFuente(null, { source: "podcast" }), { tipo: "referral", nombre: "Podcast" });
});

test("página de destino", () => {
  assert.equal(clasificarPagina("/"), "home");
  assert.equal(clasificarPagina("/es"), "home");
  assert.equal(clasificarPagina("/productos/camiseta-negra"), "product");
  assert.equal(clasificarPagina("/products/tee?variant=1"), "product");
  assert.equal(clasificarPagina("/colecciones/verano"), "collection");
  assert.equal(clasificarPagina("/collections"), "collection");
  assert.equal(clasificarPagina("/buscar"), "search");
  assert.equal(clasificarPagina("/carrito/"), "cart");
  assert.equal(clasificarPagina("/preguntas"), "page");
  // «/productos» a secas es la lista, no una ficha.
  assert.equal(clasificarPagina("/productos"), "page");
});

test("ubicación: cabeceras de Vercel, coordenadas a 1 decimal y sin IP", () => {
  const u = ubicacionDesdeCabeceras(
    cab({
      "x-vercel-ip-country": "es",
      "x-vercel-ip-country-region": "CL",
      "x-vercel-ip-city": "Segovia",
      "x-vercel-ip-latitude": "40.9429",
      "x-vercel-ip-longitude": "-4.1088",
      "x-forwarded-for": "203.0.113.7",
      "x-real-ip": "203.0.113.7",
    }),
  );
  assert.deepEqual(u, { pais: "ES", region: "CL", ciudad: "Segovia", lat: 40.9, lon: -4.1 });
  assert.ok(!JSON.stringify(u).includes("203.0.113.7"));
  // Las ciudades llegan codificadas.
  assert.equal(ubicacionDesdeCabeceras(cab({ "x-vercel-ip-country": "CO", "x-vercel-ip-city": "Bogot%C3%A1" }))?.ciudad, "Bogotá");
  // Sin país no hay ubicación; con una coordenada rota no se guarda ninguna.
  assert.equal(ubicacionDesdeCabeceras(cab({ "x-vercel-ip-city": "Madrid" })), null);
  assert.deepEqual(ubicacionDesdeCabeceras(cab({ "x-vercel-ip-country": "MX", "x-vercel-ip-latitude": "19.4", "x-vercel-ip-longitude": "abc" })), {
    pais: "MX",
    region: null,
    ciudad: null,
    lat: null,
    lon: null,
  });
});

test("ubicación simulada: solo si se permite (fuera de producción)", () => {
  const h = cab({ "x-konpify-geo": JSON.stringify({ pais: "ar", ciudad: "Buenos Aires", lat: -34.6037, lon: -58.3816 }) });
  assert.equal(ubicacionDesdeCabeceras(h), null);
  assert.deepEqual(ubicacionDesdeCabeceras(h, { simulada: true }), { pais: "AR", region: null, ciudad: "Buenos Aires", lat: -34.6, lon: -58.4 });
  assert.equal(ubicacionDesdeCabeceras(cab({ "x-konpify-geo": "{roto" }), { simulada: true }), null);
});

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { leerCsv, leerShopify } from "../src/lib/catalogo/importar-shopify.ts";

const plantilla = readFileSync(new URL("./fixtures/shopify-plantilla.csv", import.meta.url), "utf8");

test("CSV: comillas, comas dentro, saltos de línea y BOM", () => {
  const filas = leerCsv('﻿a,b,c\r\n1,"dos, tres","con ""comillas""\ny salto"\n\n');
  assert.deepEqual(filas, [
    ["a", "b", "c"],
    ["1", "dos, tres", 'con "comillas"\ny salto'],
  ]);
  assert.deepEqual(leerCsv("a;b\n1;2"), [
    ["a", "b"],
    ["1", "2"],
  ]);
});

test("plantilla de Shopify: tres productos, variantes, imágenes y estados", () => {
  const r = leerShopify(plantilla);
  assert.deepEqual(r.errores, []);
  assert.equal(r.productos.length, 3);
  const [camiseta, libro, perfume] = r.productos.map((p) => p.producto);

  assert.equal(camiseta.handle, "physical-product-the-band-t-shirt");
  assert.deepEqual(camiseta.opciones, [
    { nombre: "Size", valores: ["Small", "Medium", "Large", "XL"] },
    { nombre: "Color", valores: ["green", "gray", "red"] },
  ]);
  assert.equal(camiseta.variantes.length, 12);
  const primera = camiseta.variantes[0];
  assert.deepEqual(
    [primera.valores, primera.precio, primera.comparacion, primera.coste, primera.sku, primera.codigoBarras, primera.cantidad, primera.pesoGramos],
    [["Small", "green"], "19.99", "24.99", "11.00", "TheBandTShirt-SG", "4006381333931", "47", "150"],
  );
  assert.equal(primera.venderSinExistencias, false);
  assert.equal(camiseta.seguirInventario, true);
  assert.equal(camiseta.medios.length, 1);
  assert.equal(camiseta.medios[0].alt, "Green t-shirt with The Band graphic");
  assert.deepEqual(camiseta.etiquetas, ["Unisex", "Clothing", "Men", "Women", "Casual", "Vintage"]);
  assert.equal(camiseta.estado, "active");

  // Producto digital: sin seguimiento de inventario, sin envío y se vende sin existencias.
  assert.deepEqual(libro.opciones, [{ nombre: "Format", valores: ["PDF", "Audio", "Kindle"] }]);
  assert.equal(libro.seguirInventario, false);
  assert.equal(libro.variantes[2].cantidad, "");
  assert.equal(libro.variantes[0].requiereEnvio, false);
  assert.equal(libro.variantes[0].venderSinExistencias, true);
  assert.equal(libro.variantes[0].codigoBarras, "978-1-4028-9462-6");

  // «Published on online store» FALSE → borrador, con aviso.
  assert.equal(perfume.estado, "draft");
  assert.ok(r.avisos.some((a) => a.includes("Example Perfume") && a.includes("borrador")));
  assert.ok(r.ignoradas.includes("Product category"));
  assert.ok(r.ignoradas.some((c) => c.includes("Google Shopping")));
});

test("formato antiguo de Shopify (Handle, Variant Price, Image Src) y Default Title", () => {
  const csv = [
    "Handle,Title,Body (HTML),Vendor,Type,Tags,Published,Option1 Name,Option1 Value,Variant SKU,Variant Grams,Variant Inventory Tracker,Variant Inventory Qty,Variant Inventory Policy,Variant Price,Variant Compare At Price,Variant Requires Shipping,Variant Taxable,Image Src,Image Position,Image Alt Text,Status",
    'taza,Taza,"<p>Taza de cerámica.</p><p>Apta para lavavajillas &amp; microondas.</p>",Casa,Menaje,"cocina, regalo",TRUE,Title,Default Title,TZ-1,350.0,shopify,12,deny,9.95,,TRUE,TRUE,https://ejemplo.test/taza.jpg,1,Taza blanca,active',
    "taza,,,,,,,,,,,,,,,,,,https://ejemplo.test/taza-2.jpg,2,,",
  ].join("\n");
  const r = leerShopify(csv);
  assert.deepEqual(r.errores, []);
  const p = r.productos[0].producto;
  assert.deepEqual(p.opciones, []);
  assert.deepEqual(p.variantes[0].valores, []);
  assert.equal(p.variantes[0].pesoGramos, "350");
  assert.equal(p.descripcion, "Taza de cerámica.\n\nApta para lavavajillas & microondas.");
  assert.deepEqual(
    p.medios.map((m) => m.url),
    ["https://ejemplo.test/taza.jpg", "https://ejemplo.test/taza-2.jpg"],
  );
});

test("combinaciones sueltas se aceptan; los errores señalan producto y fila", () => {
  const csv = [
    "URL handle,Title,Option1 name,Option1 value,Option2 name,Option2 value,Price",
    "sudadera,Sudadera,Talla,M,Color,Negro,30",
    "sudadera,,,L,,Negro,30",
    "sudadera,,,M,,Blanco,30",
    "gorra,Gorra,Talla,Única,,,",
    "calcetines,Calcetines,Talla,S,,,5",
    "calcetines,,,S,,,5",
  ].join("\n");
  const r = leerShopify(csv);
  assert.equal(r.productos.length, 1);
  assert.equal(r.productos[0].producto.variantes.length, 3);
  assert.deepEqual(
    r.errores.map((e) => [e.fila, e.producto]),
    [
      [5, "Gorra"],
      [6, "Calcetines"],
    ],
  );
  assert.match(r.errores[0].mensaje, /precio/);
  assert.match(r.errores[1].mensaje, /misma combinación/);
});

test("un archivo que no es de productos se rechaza con un mensaje claro", () => {
  const r = leerShopify("Nombre,Email\nAna,ana@x.test");
  assert.equal(r.productos.length, 0);
  assert.match(r.errores[0].mensaje, /No parece un CSV de productos/);
});

test("imagen por variante: «Variant image URL» se enlaza a una imagen del producto; la misma URL se comparte", () => {
  const csv = [
    "URL handle,Title,Option1 name,Option1 value,Price,Product image URL,Image position,Variant image URL",
    "helado,Helado,Sabor,Vainilla,1.90,https://ejemplo.test/helado.jpg,1,https://ejemplo.test/vainilla.jpg",
    "helado,,,Chocolate,1.90,https://ejemplo.test/choco-galeria.jpg,2,https://ejemplo.test/chocolate.jpg",
    "helado,,,Fresa,1.90,,,https://ejemplo.test/vainilla.jpg",
    "helado,,,Pistacho,1.90,,,",
    "helado,,,Mora,1.90,,,no-es-una-url",
  ].join("\n");
  const r = leerShopify(csv);
  assert.deepEqual(r.errores, []);
  const p = r.productos[0].producto;
  assert.deepEqual(
    p.variantes.map((v) => [v.valores[0], v.imagen]),
    [
      ["Vainilla", "https://ejemplo.test/vainilla.jpg"],
      ["Chocolate", "https://ejemplo.test/chocolate.jpg"],
      ["Fresa", "https://ejemplo.test/vainilla.jpg"],
      ["Pistacho", ""],
      ["Mora", ""],
    ],
  );
  // Cada URL aparece una sola vez en la galería (Fresa comparte la de Vainilla) y todas las de variante están dentro.
  const urls = p.medios.map((m) => m.url);
  assert.equal(new Set(urls).size, urls.length);
  assert.ok(urls.includes("https://ejemplo.test/vainilla.jpg") && urls.includes("https://ejemplo.test/chocolate.jpg"));
  assert.ok(r.avisos.some((a) => a.includes("no-es-una-url")));
});

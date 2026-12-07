import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { medidasImagen, tipoImagen } from "../src/lib/archivos/imagen.ts";

const leer = (nombre: string) => new Uint8Array(readFileSync(new URL(`./fixtures/${nombre}`, import.meta.url)));

test("reconoce png, jpg y webp por la cabecera y saca sus medidas", () => {
  const casos: [string, string][] = [
    ["imagen-37x21.png", "image/png"],
    ["imagen-37x21.jpg", "image/jpeg"],
    ["imagen-37x21.webp", "image/webp"],
    ["imagen-37x21-sinperdida.webp", "image/webp"],
  ];
  for (const [archivo, tipo] of casos) {
    const b = leer(archivo);
    assert.equal(tipoImagen(b), tipo, archivo);
    assert.deepEqual(medidasImagen(b), { ancho: 37, alto: 21 }, archivo);
  }
});

test("rechaza lo que no es una imagen admitida", () => {
  assert.equal(tipoImagen(new TextEncoder().encode("<svg xmlns='http://www.w3.org/2000/svg'/>")), null);
  assert.equal(tipoImagen(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61])), null);
  assert.equal(medidasImagen(new Uint8Array([1, 2, 3])), null);
});

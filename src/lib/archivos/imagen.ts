/** Imágenes subidas: tipo por la cabecera y medidas, sin dependencias (lo usan también las pruebas). */

export type TipoImagen = "image/webp" | "image/png" | "image/jpeg";

export const MAX_BYTES_IMAGEN = 2 * 1024 * 1024;

export const EXTENSION: Record<TipoImagen, string> = { "image/webp": "webp", "image/png": "png", "image/jpeg": "jpg" };

/** Tipo real del archivo por sus primeros bytes (no por la extensión). */
export function tipoImagen(b: Uint8Array): TipoImagen | null {
  const empieza = (bytes: number[], desde = 0) => bytes.every((x, i) => b[desde + i] === x);
  if (empieza([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "image/png";
  if (empieza([0xff, 0xd8, 0xff])) return "image/jpeg";
  if (empieza([0x52, 0x49, 0x46, 0x46]) && empieza([0x57, 0x45, 0x42, 0x50], 8)) return "image/webp";
  return null;
}

/** Ancho y alto en píxeles (png, jpg y webp con VP8, VP8L o VP8X). Null si no se entiende. */
export function medidasImagen(b: Uint8Array): { ancho: number; alto: number } | null {
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const tipo = tipoImagen(b);
  try {
    if (tipo === "image/png") return { ancho: v.getUint32(16), alto: v.getUint32(20) };
    if (tipo === "image/jpeg") {
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) return null;
        const marca = b[i + 1];
        if (marca >= 0xc0 && marca <= 0xcf && marca !== 0xc4 && marca !== 0xc8 && marca !== 0xcc) {
          return { alto: v.getUint16(i + 5), ancho: v.getUint16(i + 7) };
        }
        i += 2 + v.getUint16(i + 2);
      }
      return null;
    }
    if (tipo === "image/webp") {
      const trozo = String.fromCharCode(b[12], b[13], b[14], b[15]);
      if (trozo === "VP8 ") return { ancho: v.getUint16(26, true) & 0x3fff, alto: v.getUint16(28, true) & 0x3fff };
      if (trozo === "VP8L") {
        const [b0, b1, b2, b3] = [b[21], b[22], b[23], b[24]];
        return { ancho: 1 + (((b1 & 0x3f) << 8) | b0), alto: 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6)) };
      }
      if (trozo === "VP8X") {
        const u24 = (o: number) => b[o] | (b[o + 1] << 8) | (b[o + 2] << 16);
        return { ancho: 1 + u24(24), alto: 1 + u24(27) };
      }
    }
  } catch {
    return null;
  }
  return null;
}

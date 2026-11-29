/** Recursos que admiten metacampos, con su slug de URL. Sin dependencias de servidor. */

export const DUENOS = {
  productos: { tipo: "PRODUCT", nombre: "Productos", singular: "producto" },
  variantes: { tipo: "PRODUCTVARIANT", nombre: "Variantes", singular: "variante" },
  colecciones: { tipo: "COLLECTION", nombre: "Colecciones", singular: "colección" },
  clientes: { tipo: "CUSTOMER", nombre: "Clientes", singular: "cliente" },
  pedidos: { tipo: "ORDER", nombre: "Pedidos", singular: "pedido" },
} as const;

export type SlugDueno = keyof typeof DUENOS;
export type TipoDueno = (typeof DUENOS)[SlugDueno]["tipo"];

export const esSlugDueno = (s: string): s is SlugDueno => s in DUENOS;

/** «Material del tejido» → «material_del_tejido» */
export function aClave(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 64);
}

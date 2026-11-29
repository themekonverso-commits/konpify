import "server-only";

import type { Tx } from "@/lib/db/sesion";
import { esLista, interpretarValor, tipoBase } from "@/lib/metacampos/tipos";
import { metacamposDe } from "./catalogo";

/**
 * Entradas activas de un metaobjeto, con cada campo tipado: { key: { type, name, value } }.
 * Las referencias se resuelven reutilizando la resolución de metacampos.
 */
export async function entradasMetaobjeto(tx: Tx, tipo: string, handle?: string) {
  const [def] = await tx<{ id: string; type: string; name: string }[]>`
    select id, type, name from public.metaobject_definitions where type = ${tipo.slice(0, 64)}`;
  if (!def) return null;
  const campos = await tx<{ key: string; name: string; type: string }[]>`
    select key, name, type from public.metaobject_field_definitions where definition_id = ${def.id} order by position`;
  const entradas = await tx<{ id: string; handle: string; display_name: string; values: Record<string, string>; updated_at: Date }[]>`
    select id, handle, display_name, "values", updated_at from public.metaobjects
    where definition_id = ${def.id} ${handle ? tx`and handle = ${handle.slice(0, 255)}` : tx``}
    order by display_name, handle limit 250`;

  // Las referencias de los campos se resuelven con la misma lógica que los metacampos:
  // se construye un lote temporal en memoria y se reutiliza la resolución por tipo.
  const referencias = await resolverReferenciasCampos(tx, campos, entradas);

  return {
    type: def.type,
    name: def.name,
    entries: entradas.map((e) => ({
      handle: e.handle,
      display_name: e.display_name,
      updated_at: e.updated_at,
      fields: Object.fromEntries(
        campos
          .filter((c) => e.values[c.key] !== undefined)
          .map((c) => [c.key, { type: c.type, name: c.name, value: referencias(c.type, interpretarValor(c.type, e.values[c.key])) }]),
      ),
    })),
  };
}

async function resolverReferenciasCampos(
  tx: Tx,
  campos: { key: string; type: string }[],
  entradas: { values: Record<string, string> }[],
) {
  const conReferencia = campos.filter((c) => tipoBase(c.type).endsWith("_reference") && tipoBase(c.type) !== "file_reference");
  if (conReferencia.length === 0) return (_tipo: string, valor: unknown) => valor;

  const ids = { product: new Set<string>(), collection: new Set<string>(), metaobject: new Set<string>(), variant: new Set<string>() };
  for (const e of entradas) {
    for (const c of conReferencia) {
      const v = e.values[c.key];
      if (v === undefined) continue;
      const clave = tipoBase(c.type).replace("_reference", "") as keyof typeof ids;
      const lista = esLista(c.type) ? (interpretarValor(c.type, v) as string[]) : [v];
      for (const id of lista ?? []) ids[clave]?.add(id);
    }
  }
  // Productos y colecciones: título y handle (solo los publicados; RLS filtra el resto).
  const [productos, colecciones, metaobjetos, variantes] = await Promise.all([
    ids.product.size
      ? tx<{ id: string; handle: string; title: string }[]>`select id, handle, title from public.products where id = any(${[...ids.product]}::uuid[])`
      : [],
    ids.collection.size
      ? tx<{ id: string; handle: string; title: string }[]>`select id, handle, title from public.collections where id = any(${[...ids.collection]}::uuid[])`
      : [],
    ids.metaobject.size
      ? tx<{ id: string; handle: string; display_name: string }[]>`select id, handle, display_name from public.metaobjects where id = any(${[...ids.metaobject]}::uuid[])`
      : [],
    ids.variant.size
      ? tx<{ id: string; title: string }[]>`select id, title from public.product_variants where id = any(${[...ids.variant]}::uuid[])`
      : [],
  ]);
  const mapas: Record<string, Map<string, unknown>> = {
    product: new Map(productos.map((p) => [p.id, { handle: p.handle, title: p.title }])),
    collection: new Map(colecciones.map((c) => [c.id, { handle: c.handle, title: c.title }])),
    metaobject: new Map(metaobjetos.map((m) => [m.id, { handle: m.handle, display_name: m.display_name }])),
    variant: new Map(variantes.map((v) => [v.id, { id: v.id, title: v.title }])),
  };
  return (tipo: string, valor: unknown) => {
    const base = tipoBase(tipo);
    if (!base.endsWith("_reference") || base === "file_reference") return valor;
    const mapa = mapas[base.replace("_reference", "")];
    if (esLista(tipo)) return (valor as string[]).map((id) => mapa.get(id) ?? null).filter(Boolean);
    return mapa.get(valor as string) ?? null;
  };
}

// Reexporta para quien quiera los metacampos de colecciones u otros recursos.
export { metacamposDe };

import "server-only";

import { comoUsuario, type Tx } from "@/lib/db/sesion";
import type { TipoDueno } from "./duenos";
import { esReferencia, tipoBase, validarValor, type Validaciones } from "./tipos";

export type Definicion = {
  id: string;
  owner_type: TipoDueno;
  namespace: string;
  key: string;
  name: string;
  description: string;
  type: string;
  validations: Validaciones;
  use_as_collection_condition: boolean;
  storefront_access: boolean;
  admin_filterable: boolean;
  valores: number;
};

export type DefinicionMetaobjeto = {
  id: string;
  type: string;
  name: string;
  description: string;
  display_name_key: string | null;
  storefront_access: boolean;
  publishable: boolean;
  entradas: number;
};

export type CampoMetaobjeto = {
  key: string;
  name: string;
  description: string;
  type: string;
  required: boolean;
  validations: Validaciones;
};

export async function resumenDatosPersonalizados(tienda: string) {
  return comoUsuario(async (tx) => {
    const conteos = await tx<{ owner_type: TipoDueno; n: number }[]>`
      select owner_type, count(*)::int as n from public.metafield_definitions where store_id = ${tienda} group by owner_type`;
    const metaobjetos = await tx<DefinicionMetaobjeto[]>`
      select d.id, d.type, d.name, d.description, d.display_name_key, d.storefront_access, d.publishable,
        (select count(*)::int from public.metaobjects m where m.definition_id = d.id) as entradas
      from public.metaobject_definitions d where d.store_id = ${tienda} order by d.name`;
    return { conteos: Object.fromEntries(conteos.map((c) => [c.owner_type, c.n])) as Partial<Record<TipoDueno, number>>, metaobjetos };
  });
}

export async function definicionesDe(tienda: string, dueno: TipoDueno): Promise<Definicion[]> {
  return comoUsuario(
    (tx) => tx<Definicion[]>`
      select d.id, d.owner_type, d.namespace, d.key, d.name, d.description, d.type, d.validations,
        d.use_as_collection_condition, d.storefront_access, d.admin_filterable,
        (select count(*)::int from public.metafields m where m.definition_id = d.id) as valores
      from public.metafield_definitions d
      where d.store_id = ${tienda} and d.owner_type = ${dueno}
      order by d.pinned_position nulls last, d.name`,
  );
}

export async function definicionPorId(tienda: string, id: string): Promise<Definicion | null> {
  const [d] = await comoUsuario(
    (tx) => tx<Definicion[]>`
      select d.id, d.owner_type, d.namespace, d.key, d.name, d.description, d.type, d.validations,
        d.use_as_collection_condition, d.storefront_access, d.admin_filterable,
        (select count(*)::int from public.metafields m where m.definition_id = d.id) as valores
      from public.metafield_definitions d where d.id = ${id} and d.store_id = ${tienda}`,
  );
  return d ?? null;
}

export async function definicionMetaobjeto(tienda: string, filtro: { id?: string; tipo?: string }) {
  return comoUsuario(async (tx) => {
    const [d] = await tx<DefinicionMetaobjeto[]>`
      select d.id, d.type, d.name, d.description, d.display_name_key, d.storefront_access, d.publishable,
        (select count(*)::int from public.metaobjects m where m.definition_id = d.id) as entradas
      from public.metaobject_definitions d
      where d.store_id = ${tienda}
        and ${filtro.id ? tx`d.id = ${filtro.id}` : tx`d.type = ${filtro.tipo ?? ""}`}`;
    if (!d) return null;
    const campos = await tx<CampoMetaobjeto[]>`
      select key, name, description, type, required, validations
      from public.metaobject_field_definitions where definition_id = ${d.id} order by position`;
    return { ...d, campos };
  });
}

/** Valores de los metacampos de un recurso: { definitionId: valor }. */
export async function valoresDe(tx: Tx, dueno: TipoDueno, id: string): Promise<Record<string, string>> {
  const filas = await tx<{ definition_id: string; value: string }[]>`
    select definition_id, value from public.metafields where owner_type = ${dueno} and owner_id = ${id}`;
  return Object.fromEntries(filas.map((f) => [f.definition_id, f.value]));
}

/** Opciones para los campos de referencia del panel. */
export type OpcionesReferencia = {
  productos: { id: string; titulo: string }[];
  colecciones: { id: string; titulo: string }[];
  variantes: { id: string; titulo: string }[];
  metaobjetos: { id: string; titulo: string }[];
};

export async function opcionesReferencia(tienda: string): Promise<OpcionesReferencia> {
  type Opcion = { id: string; titulo: string };
  return comoUsuario(async (tx) => ({
    productos: [...(await tx<Opcion[]>`select id, title as titulo from public.products where store_id = ${tienda} order by title limit 500`)],
    colecciones: [...(await tx<Opcion[]>`select id, title as titulo from public.collections where store_id = ${tienda} order by title limit 500`)],
    variantes: [
      ...(await tx<Opcion[]>`
        select v.id, p.title || case when v.title = 'Default Title' then '' else ' · ' || v.title end as titulo
        from public.product_variants v join public.products p on p.id = v.product_id
        where v.store_id = ${tienda} order by p.title, v.position limit 1000`),
    ],
    metaobjetos: [
      ...(await tx<Opcion[]>`
        select m.id, d.name || ' · ' || coalesce(nullif(m.display_name, ''), m.handle) as titulo
        from public.metaobjects m join public.metaobject_definitions d on d.id = m.definition_id
        where m.store_id = ${tienda} order by d.name, m.display_name limit 1000`),
    ],
  }));
}

const TABLA_REFERENCIA: Record<string, string> = {
  product_reference: "public.products",
  collection_reference: "public.collections",
  variant_reference: "public.product_variants",
  metaobject_reference: "public.metaobjects",
};

/** Comprueba que todas las referencias de un valor ya validado existen en la tienda. */
export async function referenciasExisten(tx: Tx, tienda: string, tipo: string, valor: string): Promise<boolean> {
  if (!esReferencia(tipo) || valor === "") return true;
  const ids: string[] = tipo.startsWith("list.") ? JSON.parse(valor) : [valor];
  const tabla = TABLA_REFERENCIA[tipoBase(tipo)];
  const [{ n }] = await tx<{ n: number }[]>`
    select count(*)::int as n from ${tx(tabla)} where id = any(${ids}::uuid[]) and store_id = ${tienda}`;
  return n === new Set(ids).size;
}

/**
 * Guarda los metacampos de un recurso dentro de la transacción del llamador.
 * `entrada` = { definitionId: valor crudo del formulario }. Vacío = se borra.
 * Lanza un error con code P0001 y un mensaje para el usuario si algo no es válido.
 */
export async function guardarValores(
  tx: Tx,
  tienda: string,
  dueno: TipoDueno,
  duenoId: string,
  entrada: Record<string, string>,
) {
  const ids = Object.keys(entrada);
  if (ids.length === 0) return;
  const definiciones = await tx<{ id: string; name: string; type: string; validations: Validaciones }[]>`
    select id, name, type, validations from public.metafield_definitions
    where id = any(${ids}::uuid[]) and store_id = ${tienda} and owner_type = ${dueno}`;

  for (const d of definiciones) {
    const r = validarValor(d.type, entrada[d.id] ?? "", d.validations, d.name);
    if (!r.ok) throw Object.assign(new Error(r.error), { code: "P0001" });
    if (r.valor === "") {
      await tx`delete from public.metafields where definition_id = ${d.id} and owner_id = ${duenoId}`;
      continue;
    }
    if (!(await referenciasExisten(tx, tienda, d.type, r.valor))) {
      throw Object.assign(new Error(`${d.name}: la referencia ya no existe.`), { code: "P0001" });
    }
    await tx`
      insert into public.metafields (store_id, definition_id, owner_type, owner_id, namespace, key, type, value)
      values (${tienda}, ${d.id}, ${dueno}, ${duenoId}, '', '', '', ${r.valor})
      on conflict (owner_type, owner_id, namespace, key) do update set value = excluded.value`;
  }
}

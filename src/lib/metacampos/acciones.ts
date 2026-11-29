"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";
import { aHandle } from "@/lib/catalogo/formato";
import { comoUsuario, mensajeDeError } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { referenciasExisten } from "./consultas";
import { DUENOS, type SlugDueno } from "./duenos";
import { ADMITEN_LISTA, TIPOS_BASE, validarValor, type Validaciones } from "./tipos";

export type Estado = { error?: string; ok?: boolean };

function leerJson(form: FormData): unknown {
  try {
    return JSON.parse(String(form.get("datos") ?? ""));
  } catch {
    return null;
  }
}

const esquemaValidaciones = z
  .object({
    min: z.string().trim().regex(/^-?\d+([.,]\d+)?$/, { error: "El mínimo debe ser un número." }).optional().or(z.literal("")),
    max: z.string().trim().regex(/^-?\d+([.,]\d+)?$/, { error: "El máximo debe ser un número." }).optional().or(z.literal("")),
    choices: z.array(z.string().trim().min(1).max(255)).max(128).optional(),
    list_min: z.string().trim().regex(/^\d{1,3}$/).optional().or(z.literal("")),
    list_max: z.string().trim().regex(/^\d{1,3}$/).optional().or(z.literal("")),
    scale_max: z.string().trim().regex(/^\d{1,3}$/).optional().or(z.literal("")),
  })
  .transform((v) => Object.fromEntries(Object.entries(v).filter(([, x]) => x !== "" && x !== undefined && !(Array.isArray(x) && !x.length))) as Validaciones);

const claveValida = z.string().trim().regex(/^[a-z0-9_-]{2,64}$/, { error: "El identificador admite 2-64 letras minúsculas, números, _ o -." });

// Definiciones de metacampos ----------------------------------------------------

const esquemaDefinicion = z
  .object({
    id: z.uuid().optional(),
    dueno: z.enum(Object.keys(DUENOS) as [SlugDueno, ...SlugDueno[]]),
    nombre: z.string().trim().min(1, { error: "Ponle un nombre." }).max(120),
    namespace: claveValida,
    clave: claveValida,
    descripcion: z.string().trim().max(500),
    tipo: z.enum(TIPOS_BASE),
    lista: z.boolean(),
    validaciones: esquemaValidaciones,
    accesoTienda: z.boolean(),
    condicionColeccion: z.boolean(),
    filtrable: z.boolean(),
  })
  .superRefine((d, ctx) => {
    if (d.lista && !ADMITEN_LISTA.includes(d.tipo)) ctx.addIssue({ code: "custom", message: "Ese tipo no admite lista de valores." });
    if (d.condicionColeccion && !["productos", "variantes"].includes(d.dueno)) {
      ctx.addIssue({ code: "custom", message: "Solo los metacampos de productos y variantes pueden ser condición de colección." });
    }
  });

export async function guardarDefinicion(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const datos = esquemaDefinicion.safeParse(leerJson(form));
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const d = datos.data;
  const tipo = d.lista ? `list.${d.tipo}` : d.tipo;

  try {
    await comoUsuario(async (tx) => {
      const comunes = {
        name: d.nombre,
        description: d.descripcion,
        validations: d.validaciones,
        storefront_access: d.accesoTienda,
        use_as_collection_condition: d.condicionColeccion,
        admin_filterable: d.filtrable,
      };
      if (d.id) {
        const r = await tx`update public.metafield_definitions set ${tx(comunes)} where id = ${d.id} and store_id = ${tienda.id}`;
        if (r.count === 0) throw Object.assign(new Error("Definición no encontrada."), { code: "P0002" });
      } else {
        await tx`insert into public.metafield_definitions ${tx({
          ...comunes,
          store_id: tienda.id,
          owner_type: DUENOS[d.dueno].tipo,
          namespace: d.namespace,
          key: d.clave,
          type: tipo,
        })}`;
      }
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: `Ya existe un metacampo «${d.namespace}.${d.clave}» en ${DUENOS[d.dueno].nombre.toLowerCase()}.` };
    return { error: mensajeDeError(error, "No se pudo guardar la definición.") };
  }
  programarEntregaWebhooks();
  redirect(`/configuracion/datos-personalizados/${d.dueno}`);
}

export async function eliminarDefinicion(id: string, dueno: SlugDueno): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Definición no encontrada." };
  try {
    await comoUsuario(async (tx) => {
      await tx`delete from public.metafield_definitions where id = ${id} and store_id = ${tienda.id}`;
      await tx`select public.recalcular_colecciones(${tienda.id})`;
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar.") };
  }
  programarEntregaWebhooks();
  redirect(`/configuracion/datos-personalizados/${dueno}`);
}

// Definiciones de metaobjetos ------------------------------------------------------

const esquemaMetaobjeto = z
  .object({
    id: z.uuid().optional(),
    nombre: z.string().trim().min(1, { error: "Ponle un nombre." }).max(120),
    tipo: claveValida,
    descripcion: z.string().trim().max(500),
    campoNombre: z.string().trim(),
    accesoTienda: z.boolean(),
    publicable: z.boolean(),
    campos: z
      .array(
        z.object({
          clave: claveValida,
          nombre: z.string().trim().min(1, { error: "Cada campo necesita un nombre." }).max(120),
          descripcion: z.string().trim().max(500),
          tipo: z.enum(TIPOS_BASE),
          lista: z.boolean(),
          obligatorio: z.boolean(),
          validaciones: esquemaValidaciones,
        }),
      )
      .min(1, { error: "Añade al menos un campo." })
      .max(40, { error: "Máximo 40 campos." }),
  })
  .superRefine((m, ctx) => {
    const claves = m.campos.map((c) => c.clave);
    if (new Set(claves).size !== claves.length) ctx.addIssue({ code: "custom", message: "Dos campos tienen el mismo identificador." });
    for (const c of m.campos) {
      if (c.lista && !ADMITEN_LISTA.includes(c.tipo)) ctx.addIssue({ code: "custom", message: `El campo «${c.nombre}» no admite lista.` });
    }
    if (m.campoNombre && !claves.includes(m.campoNombre)) ctx.addIssue({ code: "custom", message: "El campo para el nombre no existe." });
  });

export async function guardarDefinicionMetaobjeto(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const datos = esquemaMetaobjeto.safeParse(leerJson(form));
  if (!datos.success) return { error: datos.error.issues[0]?.message ?? "Revisa los datos." };
  const m = datos.data;

  try {
    await comoUsuario(async (tx) => {
      const valores = {
        name: m.nombre,
        description: m.descripcion,
        display_name_key: m.campoNombre || m.campos.find((c) => c.tipo === "single_line_text_field")?.clave || null,
        storefront_access: m.accesoTienda,
        publishable: m.publicable,
      };
      let id = m.id;
      if (id) {
        const r = await tx`update public.metaobject_definitions set ${tx(valores)} where id = ${id} and store_id = ${tienda.id}`;
        if (r.count === 0) throw Object.assign(new Error("Definición no encontrada."), { code: "P0002" });
        // Un campo existente conserva su tipo (los valores guardados dependen de él).
        const previos = await tx<{ key: string; type: string }[]>`
          select key, type from public.metaobject_field_definitions where definition_id = ${id}`;
        for (const c of m.campos) {
          const antes = previos.find((p) => p.key === c.clave);
          const tipo = c.lista ? `list.${c.tipo}` : c.tipo;
          if (antes && antes.type !== tipo) {
            throw Object.assign(new Error(`El tipo del campo «${c.nombre}» no se puede cambiar.`), { code: "P0001" });
          }
        }
        await tx`delete from public.metaobject_field_definitions where definition_id = ${id}`;
      } else {
        [{ id }] = await tx<{ id: string }[]>`
          insert into public.metaobject_definitions ${tx({ ...valores, store_id: tienda.id, type: m.tipo })} returning id`;
      }
      for (const [i, c] of m.campos.entries()) {
        await tx`insert into public.metaobject_field_definitions ${tx({
          store_id: tienda.id,
          definition_id: id!,
          key: c.clave,
          name: c.nombre,
          description: c.descripcion,
          type: c.lista ? `list.${c.tipo}` : c.tipo,
          required: c.obligatorio,
          validations: c.validaciones,
          position: i,
        })}`;
      }
    });
  } catch (error) {
    if ((error as { code?: string }).code === "23505") return { error: `Ya existe un metaobjeto con el tipo «${m.tipo}».` };
    return { error: mensajeDeError(error, "No se pudo guardar el metaobjeto.") };
  }
  programarEntregaWebhooks();
  redirect("/configuracion/datos-personalizados");
}

export async function eliminarDefinicionMetaobjeto(id: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Metaobjeto no encontrado." };
  try {
    await comoUsuario((tx) => tx`delete from public.metaobject_definitions where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar.") };
  }
  programarEntregaWebhooks();
  redirect("/configuracion/datos-personalizados");
}

// Entradas de metaobjetos ----------------------------------------------------------

const esquemaEntrada = z.object({
  id: z.uuid().optional(),
  definicionId: z.uuid(),
  handle: z.string().trim().max(255),
  estado: z.enum(["active", "draft"]),
  valores: z.record(z.string(), z.string().max(65535)),
});

export async function guardarEntrada(_prev: Estado, form: FormData): Promise<Estado> {
  const tienda = await tiendaActiva();
  if (!tienda) return { error: "Primero crea una tienda." };
  const datos = esquemaEntrada.safeParse(leerJson(form));
  if (!datos.success) return { error: "Revisa los datos." };
  const e = datos.data;

  let tipoDefinicion = "";
  let entradaId = e.id;
  try {
    await comoUsuario(async (tx) => {
      const [def] = await tx<{ id: string; type: string; display_name_key: string | null; publishable: boolean }[]>`
        select id, type, display_name_key, publishable from public.metaobject_definitions
        where id = ${e.definicionId} and store_id = ${tienda.id}`;
      if (!def) throw Object.assign(new Error("Metaobjeto no encontrado."), { code: "P0002" });
      tipoDefinicion = def.type;
      const campos = await tx<{ key: string; name: string; type: string; required: boolean; validations: Validaciones }[]>`
        select key, name, type, required, validations from public.metaobject_field_definitions
        where definition_id = ${def.id} order by position`;

      const valores: Record<string, string> = {};
      for (const c of campos) {
        const r = validarValor(c.type, e.valores[c.key] ?? "", c.validations, c.name);
        if (!r.ok) throw Object.assign(new Error(r.error), { code: "P0001" });
        if (r.valor === "") {
          if (c.required) throw Object.assign(new Error(`${c.name}: es obligatorio.`), { code: "P0001" });
          continue;
        }
        if (!(await referenciasExisten(tx, tienda.id, c.type, r.valor))) {
          throw Object.assign(new Error(`${c.name}: la referencia ya no existe.`), { code: "P0001" });
        }
        valores[c.key] = r.valor;
      }

      const nombre = (def.display_name_key && valores[def.display_name_key]) || "";
      const raiz = aHandle(e.handle || nombre) || "entrada";
      const usados = new Set(
        (
          await tx<{ handle: string }[]>`select handle from public.metaobjects
            where definition_id = ${def.id} and (handle = ${raiz} or handle like ${raiz + "-%"})
              and id is distinct from ${e.id ?? null}::uuid`
        ).map((x) => x.handle),
      );
      let handle = raiz;
      for (let n = 2; usados.has(handle); n++) handle = `${raiz}-${n}`;

      const fila = {
        handle,
        status: def.publishable ? e.estado : "active",
        display_name: nombre.slice(0, 255),
        values: valores,
      };
      if (e.id) {
        const r = await tx`update public.metaobjects set ${tx(fila)} where id = ${e.id} and store_id = ${tienda.id}`;
        if (r.count === 0) throw Object.assign(new Error("Entrada no encontrada."), { code: "P0002" });
      } else {
        [{ id: entradaId }] = await tx<{ id: string }[]>`
          insert into public.metaobjects ${tx({ ...fila, store_id: tienda.id, definition_id: def.id })} returning id`;
      }
    });
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo guardar la entrada.") };
  }
  programarEntregaWebhooks();
  if (!e.id) redirect(`/contenido/metaobjetos/${tipoDefinicion}/${entradaId}`);
  refresh();
  return { ok: true };
}

export async function eliminarEntrada(id: string, tipo: string): Promise<{ error?: string }> {
  const tienda = await tiendaActiva();
  if (!tienda || !z.uuid().safeParse(id).success) return { error: "Entrada no encontrada." };
  try {
    await comoUsuario((tx) => tx`delete from public.metaobjects where id = ${id} and store_id = ${tienda.id}`);
  } catch (error) {
    return { error: mensajeDeError(error, "No se pudo eliminar.") };
  }
  programarEntregaWebhooks();
  redirect(`/contenido/metaobjetos/${encodeURIComponent(tipo)}`);
}

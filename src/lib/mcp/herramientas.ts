import "server-only";

import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { EXTENSION, MAX_BYTES_IMAGEN, medidasImagen, tipoImagen } from "@/lib/archivos/imagen";
import { formatoDinero } from "@/lib/catalogo/formato";
import { aplicarCsv, revisarCsv } from "@/lib/catalogo/importar";
import { mensajeDeError, type Tx } from "@/lib/db/sesion";
import { esquemaDescuento, resumenDescuento, TIPOS, type DescuentoEntrada, type Tipo } from "@/lib/descuentos/esquemas";
import { prepararDescuento } from "@/lib/descuentos/preparar";
import { programarEntregaWebhooks } from "@/lib/webhooks/entregar";
import { confirmacionValida, crearConfirmacion } from "./confirmacion";
import { comoClave, type ContextoMcp } from "./contexto";

type Resultado = { content: { type: "text"; text: string }[]; isError?: boolean };

const ok = (datos: unknown): Resultado => ({ content: [{ type: "text", text: JSON.stringify(datos, null, 2) }] });
const fallo = (mensaje: string): Resultado => ({ content: [{ type: "text", text: mensaje }], isError: true });

const LECTURA = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;
const ESCRITURA = { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false } as const;
const DELICADA = { readOnlyHint: false, destructiveHint: true, idempotentHint: false, openWorldHint: false } as const;

const limite = z.number().int().min(1).max(50).default(20).describe("Máximo de resultados (1-50).");
const confirmacion = z.string().max(80).optional().describe("Código que devolvió la primera llamada. Solo después de que el usuario diga que sí.");

/** Un pedido por id, por nombre («#1001») o por número («1001»). */
async function idPedido(tx: Tx, tienda: string, pedido: string): Promise<string | null> {
  const limpio = pedido.trim();
  if (z.uuid().safeParse(limpio).success) {
    const [o] = await tx<{ id: string }[]>`select id from public.orders where id = ${limpio} and store_id = ${tienda}`;
    return o?.id ?? null;
  }
  const numero = limpio.replace(/^#/, "").replace(/^[A-Za-z]+-?/, "");
  const [o] = await tx<{ id: string }[]>`
    select id from public.orders where store_id = ${tienda} and (name = ${limpio} or (${/^\d+$/.test(numero)} and number = ${/^\d+$/.test(numero) ? Number(numero) : 0}))
    limit 1`;
  return o?.id ?? null;
}

async function registrar(tx: Tx, ctx: ContextoMcp, accion: string, recurso: string, id: string, detalle: object) {
  await tx`select public.registrar_accion_mcp(${ctx.tienda}, ${accion}, ${recurso}, ${id}, ${JSON.stringify(detalle)}::text::jsonb)`;
}

/** Envuelve el cuerpo de una herramienta: errores de Postgres como mensajes claros. */
function seguro<A>(fn: (args: A) => Promise<Resultado>) {
  return async (args: A): Promise<Resultado> => {
    try {
      return await fn(args);
    } catch (error) {
      return fallo(mensajeDeError(error, "No se pudo completar la operación."));
    }
  };
}

export function registrarHerramientas(s: McpServer, ctx: ContextoMcp) {
  const dinero = (c: number | string | null) => (c == null ? null : formatoDinero(Number(c), ctx.moneda, ctx.idioma));
  const t = ctx.tienda;

  /** Acción delicada: sin un código válido, devuelve el resumen y el código; con él, ejecuta. */
  const pideConfirmacion = (herramienta: string, args: Record<string, unknown>, resumen: string): Resultado | null => {
    if (confirmacionValida(args.confirmacion, herramienta, ctx.clave, args)) return null;
    return ok({
      requiere_confirmacion: true,
      resumen,
      confirmacion: crearConfirmacion(herramienta, ctx.clave, args),
      instrucciones:
        "No se ha cambiado nada. Enséñale este resumen al usuario. Solo si responde que sí, vuelve a llamar a la herramienta con los mismos argumentos y `confirmacion`. El código caduca en 10 minutos.",
    });
  };

  // ---------------------------------------------------------------- Lectura

  s.registerTool(
    "tienda",
    { title: "Datos de la tienda", description: "Nombre, moneda, zona horaria, permisos de esta conexión y recuentos de productos, pedidos y clientes.", inputSchema: {}, annotations: LECTURA },
    seguro(async () =>
      comoClave(ctx, async (tx) => {
        const [c] = await tx<{ productos: number; pedidos: number; clientes: number; descuentos_activos: number }[]>`
          select (select count(*)::int from public.products where store_id = ${t} and status <> 'archived') as productos,
                 (select count(*)::int from public.orders where store_id = ${t}) as pedidos,
                 (select count(*)::int from public.customers where store_id = ${t}) as clientes,
                 (select count(*)::int from public.discounts where store_id = ${t} and privado.estado_descuento(starts_at, ends_at) = 'active') as descuentos_activos`;
        return ok({
          tienda: ctx.nombreTienda,
          moneda: ctx.moneda,
          idioma: ctx.idioma,
          zona_horaria: ctx.zona,
          conectado_como: ctx.email,
          puede_cambiar_cosas: ctx.alcances.includes("mcp:write"),
          ...c,
        });
      }),
    ),
  );

  s.registerTool(
    "buscar_productos",
    {
      title: "Buscar productos",
      description: "Productos con su rango de precio, número de variantes y existencias totales. Busca por título, handle o SKU.",
      inputSchema: {
        q: z.string().max(100).optional().describe("Texto a buscar (título, handle o SKU)."),
        estado: z.enum(["active", "draft", "unlisted", "archived"]).optional().describe("active = activo, draft = borrador, unlisted = oculto, archived = archivado."),
        limite,
      },
      annotations: LECTURA,
    },
    seguro(async ({ q, estado, limite: n }) =>
      comoClave(ctx, async (tx) => {
        const patron = q ? `%${q}%` : null;
        const filas = await tx`
          select p.id, p.title, p.handle, p.status, p.vendor, p.product_type,
            min(v.price_cents)::int as precio_min_cents, max(v.price_cents)::int as precio_max_cents, count(v.id)::int as variantes,
            case when p.tracks_inventory then coalesce(sum(il.disponible), 0)::int end as existencias
          from public.products p
          left join public.product_variants v on v.product_id = p.id
          left join lateral (select sum(available) as disponible from public.inventory_levels where variant_id = v.id) il on true
          where p.store_id = ${t}
            ${estado ? tx`and p.status = ${estado}` : tx``}
            ${patron ? tx`and (p.title ilike ${patron} or p.handle ilike ${patron} or exists (select 1 from public.product_variants x where x.product_id = p.id and x.sku ilike ${patron}))` : tx``}
          group by p.id order by p.updated_at desc limit ${n}`;
        return ok({ productos: filas });
      }),
    ),
  );

  s.registerTool(
    "ver_producto",
    {
      title: "Ver un producto",
      description: "Ficha de un producto con sus variantes: id, SKU, precio, precio de comparación y existencias.",
      inputSchema: { producto: z.string().min(1).max(255).describe("Id (UUID) o handle del producto.") },
      annotations: LECTURA,
    },
    seguro(async ({ producto }) =>
      comoClave(ctx, async (tx) => {
        const porId = z.uuid().safeParse(producto).success;
        const [p] = await tx`
          select id, title, handle, status, vendor, product_type, tags, tracks_inventory, seo_title, seo_description, created_at, updated_at
          from public.products where store_id = ${t} and ${porId ? tx`id = ${producto}` : tx`handle = ${producto}`}`;
        if (!p) return fallo("No hay ningún producto con ese id o handle.");
        const variantes = await tx`
          select v.id, v.title, v.sku, v.barcode, v.price_cents::int, v.compare_at_cents::int, v.inventory_policy,
            coalesce((select sum(available) from public.inventory_levels where variant_id = v.id), 0)::int as existencias
          from public.product_variants v where v.product_id = ${p.id} order by v.position`;
        return ok({ producto: p, variantes });
      }),
    ),
  );

  s.registerTool(
    "existencias_bajas",
    {
      title: "Existencias bajas",
      description: "Variantes de productos activos u ocultos que controlan inventario y tienen pocas existencias.",
      inputSchema: { umbral: z.number().int().min(0).max(100000).default(5).describe("Muestra las que tienen esta cantidad o menos."), limite },
      annotations: LECTURA,
    },
    seguro(async ({ umbral, limite: n }) =>
      comoClave(ctx, async (tx) =>
        ok({
          variantes: await tx`
            select p.title as producto, v.id as variante_id, nullif(v.title, 'Default Title') as variante, v.sku,
              coalesce((select sum(available) from public.inventory_levels where variant_id = v.id), 0)::int as existencias
            from public.product_variants v join public.products p on p.id = v.product_id
            where p.store_id = ${t} and p.status in ('active', 'unlisted') and p.tracks_inventory
              and coalesce((select sum(available) from public.inventory_levels where variant_id = v.id), 0) <= ${umbral}
            order by 5, 1 limit ${n}`,
        }),
      ),
    ),
  );

  s.registerTool(
    "buscar_pedidos",
    {
      title: "Buscar pedidos",
      description: "Pedidos más recientes primero, con cliente, total, descuento y estados de pago y preparación.",
      inputSchema: {
        q: z.string().max(100).optional().describe("Número (#1001), email o nombre del cliente."),
        pago: z.enum(["pending", "paid", "partially_paid", "partially_refunded", "refunded", "voided"]).optional(),
        preparacion: z.enum(["unfulfilled", "partially_fulfilled", "fulfilled", "restocked"]).optional(),
        desde: z.iso.date().optional().describe("Fecha inicial (AAAA-MM-DD, en la zona horaria de la tienda)."),
        hasta: z.iso.date().optional().describe("Fecha final incluida (AAAA-MM-DD)."),
        limite,
      },
      annotations: LECTURA,
    },
    seguro(async ({ q, pago, preparacion, desde, hasta, limite: n }) =>
      comoClave(ctx, async (tx) => {
        const patron = q ? `%${q.replace(/^#/, "")}%` : null;
        const filas = await tx`
          select o.id, o.name, o.processed_at, coalesce(nullif(btrim(c.first_name || ' ' || c.last_name), ''), o.email) as cliente,
            o.total_cents::int, o.discount_cents::int, o.financial_status as pago, o.fulfillment_status as preparacion,
            o.cancelled_at is not null as cancelado, o.source_name as canal
          from public.orders o left join public.customers c on c.id = o.customer_id
          where o.store_id = ${t}
            ${pago ? tx`and o.financial_status = ${pago}` : tx``}
            ${preparacion ? tx`and o.fulfillment_status = ${preparacion}` : tx``}
            ${desde ? tx`and o.processed_at >= (${desde}::date)::timestamp at time zone ${ctx.zona}` : tx``}
            ${hasta ? tx`and o.processed_at < ((${hasta}::date + 1)::timestamp at time zone ${ctx.zona})` : tx``}
            ${patron ? tx`and (o.name ilike ${patron} or o.email ilike ${patron} or (c.first_name || ' ' || c.last_name) ilike ${patron})` : tx``}
          order by o.processed_at desc limit ${n}`;
        return ok({ pedidos: filas });
      }),
    ),
  );

  s.registerTool(
    "ver_pedido",
    {
      title: "Ver un pedido",
      description: "Pedido completo: artículos, descuentos, envío, impuestos, totales, dirección, notas y estados.",
      inputSchema: { pedido: z.string().min(1).max(60).describe("Id, nombre (#1001) o número (1001).") },
      annotations: LECTURA,
    },
    seguro(async ({ pedido }) =>
      comoClave(ctx, async (tx) => {
        const id = await idPedido(tx, t, pedido);
        if (!id) return fallo("No hay ningún pedido con ese id o número.");
        const [o] = await tx`
          select id, name, processed_at, email, phone, customer_id, shipping_address, currency, subtotal_cents::int, discount_cents::int,
            shipping_cents::int, shipping_discount_cents::int, tax_cents::int, total_cents::int, total_received_cents::int,
            total_refunded_cents::int, taxes_included, financial_status as pago, fulfillment_status as preparacion,
            cancelled_at, cancel_reason, note, tags, discount_codes, source_name as canal
          from public.orders where id = ${id}`;
        const articulos = await tx`
          select title, nullif(variant_title, 'Default Title') as variante, sku, quantity, unit_price_cents::int,
            total_discount_cents::int, fulfilled_quantity
          from public.order_line_items where order_id = ${id} order by position`;
        const descuentos = await tx`
          select coalesce(code, title) as descuento, discount_class as clase, amount_cents::int
          from public.order_discount_applications where order_id = ${id} order by position`;
        return ok({ pedido: o, articulos, descuentos });
      }),
    ),
  );

  s.registerTool(
    "buscar_clientes",
    {
      title: "Buscar clientes",
      description: "Clientes con email, teléfono, número de pedidos, importe gastado y consentimiento de marketing por email.",
      inputSchema: { q: z.string().max(100).optional().describe("Nombre, email o teléfono."), limite },
      annotations: LECTURA,
    },
    seguro(async ({ q, limite: n }) =>
      comoClave(ctx, async (tx) => {
        const patron = q ? `%${q}%` : null;
        return ok({
          clientes: await tx`
            select id, nullif(btrim(first_name || ' ' || last_name), '') as nombre, email, phone, orders_count as pedidos,
              amount_spent_cents::int as gastado_cents, last_order_at as ultimo_pedido, email_marketing_state as marketing_email, tags
            from public.customers where store_id = ${t}
              ${patron ? tx`and ((first_name || ' ' || last_name) ilike ${patron} or email ilike ${patron} or phone ilike ${patron})` : tx``}
            order by updated_at desc limit ${n}`,
        });
      }),
    ),
  );

  s.registerTool(
    "ver_cliente",
    {
      title: "Ver un cliente",
      description: "Ficha de un cliente con sus 10 últimos pedidos.",
      inputSchema: { cliente: z.uuid().describe("Id del cliente (de buscar_clientes).") },
      annotations: LECTURA,
    },
    seguro(async ({ cliente }) =>
      comoClave(ctx, async (tx) => {
        const [c] = await tx`
          select id, first_name, last_name, email, phone, locale, note, tags, tax_exempt, email_marketing_state, sms_marketing_state,
            orders_count, amount_spent_cents::int, last_order_at, created_at
          from public.customers where id = ${cliente} and store_id = ${t}`;
        if (!c) return fallo("No hay ningún cliente con ese id.");
        const pedidos = await tx`
          select name, processed_at, total_cents::int, financial_status as pago, fulfillment_status as preparacion
          from public.orders where customer_id = ${cliente} order by processed_at desc limit 10`;
        return ok({ cliente: c, pedidos });
      }),
    ),
  );

  s.registerTool(
    "listar_descuentos",
    {
      title: "Listar descuentos",
      description: "Descuentos con su estado (activo, programado o caducado), códigos, usos y un resumen en español de lo que hacen.",
      inputSchema: {
        estado: z.enum(["active", "scheduled", "expired"]).optional(),
        q: z.string().max(100).optional().describe("Título o código."),
        limite,
      },
      annotations: LECTURA,
    },
    seguro(async ({ estado, q, limite: n }) =>
      comoClave(ctx, async (tx) => {
        const patron = q ? `%${q}%` : null;
        const filas = await tx<(Record<string, unknown> & { kind: Tipo })[]>`
          select * from (
            select d.*, privado.estado_descuento(d.starts_at, d.ends_at) as estado,
              array(select c.code from public.discount_codes c where c.discount_id = d.id order by c.created_at limit 20) as codigos,
              (select count(*)::int from public.discount_targets x where x.discount_id = d.id and x.side = 'gets') as n_targets,
              (select count(*)::int from public.discount_customers x where x.discount_id = d.id) as n_customers
            from public.discounts d where d.store_id = ${t}
              ${patron ? tx`and (d.title ilike ${patron} or exists (select 1 from public.discount_codes c where c.discount_id = d.id and c.code ilike ${patron}))` : tx``}
          ) x ${estado ? tx`where x.estado = ${estado}` : tx``}
          order by x.created_at desc limit ${n}`;
        return ok({
          descuentos: filas.map((d) => ({
            id: d.id,
            titulo: d.title,
            metodo: d.method === "code" ? "código" : "automático",
            tipo: TIPOS[d.kind].nombre,
            estado: d.estado,
            codigos: d.codigos,
            usos: d.usage_count,
            empieza: d.starts_at,
            termina: d.ends_at,
            resumen: resumenDescuento(
              Object.fromEntries(Object.entries(d).map(([k, v]) => [k, typeof v === "bigint" ? Number(v) : v])) as Parameters<typeof resumenDescuento>[0],
              (c) => dinero(c) ?? "",
            ),
          })),
        });
      }),
    ),
  );

  s.registerTool(
    "resumen_ventas",
    {
      title: "Resumen de ventas",
      description:
        "Ventas de un periodo (fechas en la zona horaria de la tienda): pedidos no cancelados ni de prueba, subtotal, descuentos, envío, impuestos, total, reembolsado y los 5 productos más vendidos. Para análisis más finos, usa Estadísticas › Informes del panel.",
      inputSchema: { desde: z.iso.date().describe("AAAA-MM-DD"), hasta: z.iso.date().describe("AAAA-MM-DD, incluido") },
      annotations: LECTURA,
    },
    seguro(async ({ desde, hasta }) =>
      comoClave(ctx, async (tx) => {
        if (hasta < desde) return fallo("La fecha final es anterior a la inicial.");
        const rango = tx`o.store_id = ${t} and o.cancelled_at is null and not o.test
          and o.processed_at >= (${desde}::date)::timestamp at time zone ${ctx.zona}
          and o.processed_at < ((${hasta}::date + 1)::timestamp at time zone ${ctx.zona})`;
        const [r] = await tx`
          select count(*)::int as pedidos, coalesce(sum(subtotal_cents), 0)::bigint as subtotal_cents,
            coalesce(sum(discount_cents), 0)::bigint as descuentos_cents, coalesce(sum(shipping_cents), 0)::bigint as envio_cents,
            coalesce(sum(tax_cents), 0)::bigint as impuestos_cents, coalesce(sum(total_cents), 0)::bigint as total_cents,
            coalesce(sum(total_refunded_cents), 0)::bigint as reembolsado_cents
          from public.orders o where ${rango}`;
        const top = await tx`
          select l.title as producto, sum(l.quantity)::int as unidades, sum(l.unit_price_cents * l.quantity - l.total_discount_cents)::bigint as importe_cents
          from public.order_line_items l join public.orders o on o.id = l.order_id
          where ${rango} group by l.title order by 2 desc limit 5`;
        const num = (v: unknown) => Number(v);
        return ok({
          periodo: { desde, hasta, zona_horaria: ctx.zona },
          pedidos: r.pedidos,
          subtotal: dinero(num(r.subtotal_cents)),
          descuentos: dinero(num(r.descuentos_cents)),
          envio: dinero(num(r.envio_cents)),
          impuestos: dinero(num(r.impuestos_cents)),
          total: dinero(num(r.total_cents)),
          reembolsado: dinero(num(r.reembolsado_cents)),
          mas_vendidos: top.map((x) => ({ producto: x.producto, unidades: x.unidades, importe: dinero(num(x.importe_cents)) })),
        });
      }),
    ),
  );

  s.registerTool(
    "ver_tarifas_envio",
    {
      title: "Ver las tarifas de envío",
      description: "Tarifas de envío de la tienda: id, nombre, precio, países y compra mínima o máxima en la que se ofrecen. El id es el shipping_rate_id de la API.",
      inputSchema: { incluir_inactivas: z.boolean().default(false) },
      annotations: LECTURA,
    },
    seguro(async ({ incluir_inactivas }) =>
      comoClave(ctx, async (tx) => {
        const filas = await tx<{ id: string; name: string; price_cents: number; country_codes: string[]; min_subtotal_cents: number | null; max_subtotal_cents: number | null; active: boolean }[]>`
          select id, name, price_cents::int, country_codes, min_subtotal_cents::int, max_subtotal_cents::int, active
          from public.shipping_rates where store_id = ${t} ${incluir_inactivas ? tx`` : tx`and active`}
          order by position, created_at`;
        return ok({
          tarifas: filas.map((r) => ({
            id: r.id,
            nombre: r.name,
            precio: dinero(r.price_cents),
            precio_cents: r.price_cents,
            paises: r.country_codes,
            compra_minima: dinero(r.min_subtotal_cents),
            compra_maxima: dinero(r.max_subtotal_cents),
            activa: r.active,
          })),
        });
      }),
    ),
  );

  s.registerTool(
    "listar_repartidores",
    { title: "Repartidores", description: "Repartidores de la tienda con su estado (activo o no), si están conectados en la app (solo a los conectados se les puede asignar un pedido), si ya han entrado en la app y cuántas entregas llevan en curso.", inputSchema: {}, annotations: LECTURA },
    seguro(async () =>
      comoClave(ctx, async (tx) => {
        const filas = await tx<{ id: string; name: string; phone: string | null; email: string; active: boolean; online: boolean; vinculado: boolean; vehicle: string; en_curso: number }[]>`
          select c.id, c.name, c.phone, c.email, c.active, c.online, c.clerk_user_id is not null as vinculado, c.vehicle,
            (select count(*)::int from public.deliveries d where d.courier_id = c.id and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')) as en_curso
          from public.couriers c where c.store_id = ${t} order by c.active desc, c.name`;
        return ok({ repartidores: filas.map((r) => ({ id: r.id, nombre: r.name, telefono: r.phone, email: r.email, activo: r.active, conectado: r.online, ha_entrado_en_la_app: r.vinculado, vehiculo: r.vehicle, entregas_en_curso: r.en_curso })) });
      }),
    ),
  );

  s.registerTool(
    "ver_entregas_en_curso",
    { title: "Entregas en curso", description: "Pedidos con repartidor asignado que aún no se han entregado: estado de la entrega (asignada, aceptada, en_camino, en_destino), repartidor y horas de cada paso.", inputSchema: {}, annotations: LECTURA },
    seguro(async () =>
      comoClave(ctx, async (tx) => {
        const filas = await tx<{ delivery_id: string; status: string; order_name: string; courier_name: string; assigned_at: Date; accepted_at: Date | null; started_at: Date | null; arrived_at: Date | null }[]>`
          select * from public.reparto_en_curso(${t})`;
        return ok({ entregas: filas.map((r) => ({ pedido: r.order_name, repartidor: r.courier_name, estado: r.status, asignada: r.assigned_at, aceptada: r.accepted_at, en_camino: r.started_at, en_destino: r.arrived_at })) });
      }),
    ),
  );

  if (!ctx.alcances.includes("mcp:write")) return;

  // ---------------------------------------------------------------- Escritura

  s.registerTool(
    "crear_descuento",
    {
      title: "Crear un descuento",
      description:
        "Crea un descuento por código (si das `codigo`) o automático (si no; entonces `titulo` es obligatorio). Tipos: importe en productos, importe en el pedido o envío gratis. Para «compra X y llévate Y», usa el panel. Empieza activo salvo que `empieza` sea futuro.",
      inputSchema: {
        tipo: z.enum(["amount_products", "amount_order", "free_shipping"]).describe("amount_products = en productos, amount_order = en todo el pedido, free_shipping = envío gratis."),
        codigo: z.string().regex(/^[A-Za-z0-9_-]{3,64}$/).optional().describe("Código que escribirá el cliente. Sin código, el descuento es automático."),
        titulo: z.string().max(255).optional().describe("Título (lo ve el cliente en los automáticos)."),
        porcentaje: z.number().gt(0).max(100).optional().describe("Porcentaje de descuento (p. ej. 20). Uno de porcentaje o importe_cents."),
        importe_cents: z.number().int().min(1).optional().describe("Importe fijo en céntimos (p. ej. 500 = 5,00)."),
        aplica_a: z.enum(["all", "products", "collections"]).default("all").describe("Solo en amount_products."),
        ids: z.array(z.uuid()).max(100).default([]).describe("Ids de productos o colecciones si aplica_a no es all."),
        minimo_cents: z.number().int().min(1).optional().describe("Compra mínima en céntimos."),
        minimo_articulos: z.number().int().min(1).optional(),
        limite_usos: z.number().int().min(1).optional().describe("Usos totales máximos (solo con código)."),
        un_uso_por_cliente: z.boolean().default(false),
        combina_con_productos: z.boolean().default(false),
        combina_con_pedidos: z.boolean().default(false),
        combina_con_envio: z.boolean().default(false),
        empieza: z.iso.datetime({ offset: true }).optional().describe("ISO 8601. Por defecto, ahora."),
        termina: z.iso.datetime({ offset: true }).optional(),
      },
      annotations: ESCRITURA,
    },
    seguro(async (a) => {
      const porImporte = a.tipo !== "free_shipping";
      if (porImporte && (a.porcentaje == null) === (a.importe_cents == null)) return fallo("Indica porcentaje o importe_cents (uno de los dos).");
      const entrada: DescuentoEntrada = {
        method: a.codigo ? "code" : "automatic",
        kind: a.tipo,
        title: a.titulo ?? "",
        codes: a.codigo ? [a.codigo.toUpperCase()] : [],
        value_type: porImporte ? (a.porcentaje != null ? "percentage" : "fixed_amount") : null,
        percentage_bp: a.porcentaje != null ? Math.round(a.porcentaje * 100) : null,
        amount_cents: a.importe_cents ?? null,
        applies_to: a.tipo === "amount_products" ? a.aplica_a : "all",
        targets: a.tipo === "amount_products" && a.aplica_a !== "all" ? a.ids : [],
        min_subtotal_cents: a.minimo_cents ?? null,
        min_quantity: a.minimo_cents ? null : (a.minimo_articulos ?? null),
        usage_limit: a.codigo ? (a.limite_usos ?? null) : null,
        once_per_customer: Boolean(a.codigo) && a.un_uso_por_cliente,
        combines_product: a.combina_con_productos,
        combines_order: a.combina_con_pedidos,
        combines_shipping: a.tipo !== "free_shipping" && a.combina_con_envio,
        starts_at: a.empieza ?? new Date().toISOString(),
        ends_at: a.termina ?? null,
      };
      const r = esquemaDescuento.safeParse(entrada);
      if (!r.success) return fallo(r.error.issues[0]?.message ?? "Revisa los datos del descuento.");
      const { datos, objetivos, codigos, clientes } = prepararDescuento(r.data);
      return comoClave(ctx, async (tx) => {
        const [{ id }] = await tx<{ id: string }[]>`
          select public.guardar_descuento(${t}, null, ${JSON.stringify(datos)}::text::jsonb, ${codigos}::text[],
            ${JSON.stringify(objetivos)}::text::jsonb, ${clientes}::uuid[]) as id`;
        const resumen = resumenDescuento({ ...r.data, n_targets: r.data.targets.length, n_customers: 0 }, (c) => dinero(c) ?? "");
        await registrar(tx, ctx, "crear_descuento", "discount", id, { codigos, resumen });
        return ok({ creado: true, id, codigo: codigos[0] ?? null, resumen });
      });
    }),
  );

  s.registerTool(
    "cambiar_descuentos",
    {
      title: "Activar, desactivar o eliminar descuentos",
      description:
        "activar (empieza ahora y sin fecha de fin), desactivar (termina ahora) o borrar. Borrar es delicado y pide confirmación; los pedidos que ya lo usaron no cambian.",
      inputSchema: { ids: z.array(z.uuid()).min(1).max(50), accion: z.enum(["activar", "desactivar", "borrar"]), confirmacion },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const filas = await tx<{ id: string; nombre: string }[]>`
          select d.id, coalesce((select c.code from public.discount_codes c where c.discount_id = d.id order by c.created_at limit 1), d.title) as nombre
          from public.discounts d where d.store_id = ${t} and d.id = any(${a.ids}::uuid[])`;
        if (filas.length !== a.ids.length) return fallo("Alguno de esos descuentos no existe en esta tienda.");
        if (a.accion === "borrar") {
          const pendiente = pideConfirmacion("cambiar_descuentos", a, `Eliminar para siempre: ${filas.map((f) => f.nombre).join(", ")}. Sus códigos dejarán de funcionar.`);
          if (pendiente) return pendiente;
        }
        const [{ n }] = await tx<{ n: number }[]>`select public.cambiar_descuentos(${t}, ${a.ids}::uuid[], ${a.accion}) as n`;
        await registrar(tx, ctx, `${a.accion}_descuentos`, "discount", a.ids.join(","), { descuentos: filas.map((f) => f.nombre) });
        return ok({ hecho: true, accion: a.accion, cambiados: n });
      }),
    ),
  );

  s.registerTool(
    "subir_imagen",
    {
      title: "Subir una imagen",
      description:
        "Sube una imagen (webp, png o jpg de hasta 2 MB) y devuelve su URL pública para usarla en productos, por ejemplo en la columna «Image Src» del CSV de importar_productos. " +
        "El contenido va en base64: cada 100 KB de imagen son unos 135.000 caracteres, así que conviene subir webp ligeros. La misma imagen dos veces devuelve la misma URL.",
      inputSchema: {
        contenido_base64: z.string().min(16).max(2_900_000).describe("La imagen en base64 (se admite el prefijo data:image/…;base64,)."),
        nombre: z.string().max(200).optional().describe("Nombre del archivo, solo para el registro (p. ej. vaso-grande.webp)."),
      },
      annotations: ESCRITURA,
    },
    seguro(async ({ contenido_base64, nombre }) => {
      const limpio = contenido_base64.replace(/^data:[^;,]+;base64,/, "").replace(/\s+/g, "");
      if (!/^[A-Za-z0-9+/_-]+={0,2}$/.test(limpio)) return fallo("contenido_base64 no es base64 válido.");
      const bytes = new Uint8Array(Buffer.from(limpio, "base64"));
      if (bytes.length > MAX_BYTES_IMAGEN) return fallo(`La imagen ocupa ${(bytes.length / 1024 / 1024).toFixed(1)} MB: el máximo es 2 MB.`);
      const tipo = tipoImagen(bytes);
      if (!tipo) return fallo("El archivo no es una imagen webp, png o jpg.");
      const medidas = medidasImagen(bytes);
      return comoClave(ctx, async (tx) => {
        const [r] = await tx<{ id: string; mime: keyof typeof EXTENSION; nuevo: boolean }[]>`
          select * from public.subir_archivo(${t}, ${Buffer.from(bytes)}, ${medidas?.ancho ?? null}, ${medidas?.alto ?? null})`;
        const url = `${ctx.origen}/api/medios/${r.id}.${EXTENSION[r.mime]}`;
        if (r.nuevo) await registrar(tx, ctx, "subir_imagen", "uploaded_file", r.id, { nombre: nombre ?? null, bytes: bytes.length, tipo });
        return ok({ url, id: r.id, tipo: r.mime, ancho: medidas?.ancho ?? null, alto: medidas?.alto ?? null, kb: Math.round(bytes.length / 1024), ya_estaba: !r.nuevo });
      });
    }),
  );

  s.registerTool(
    "importar_productos",
    {
      title: "Importar productos desde un CSV de Shopify",
      description:
        "Importa productos con el formato del CSV de exportación de Shopify (Handle, Title, Option1 Name, Variant Price, Image Src…), igual que Productos › Importar del panel. " +
        "Delicado: la primera llamada no cambia nada y devuelve qué se creará, actualizará u omitirá, con los errores. Sin `sobrescribir`, los handles que ya existen se omiten. " +
        "Todo o nada: si un producto falla al guardarse, no se guarda ninguno. Para las imágenes, sube antes con subir_imagen y usa sus URLs.",
      inputSchema: {
        csv: z.string().min(1).max(4_000_000).describe("Contenido del CSV (UTF-8), con la fila de cabeceras."),
        sobrescribir: z.boolean().default(false).describe("Actualizar los productos cuyo handle ya existe (conserva sus ids)."),
        confirmacion,
      },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const revision = await revisarCsv(tx, t, a.csv, a.sobrescribir);
        if (revision.productos.length === 0) {
          return fallo(
            "No hay ningún producto válido en el CSV." +
              (revision.errores.length ? ` Errores: ${revision.errores.slice(0, 10).map((e) => `fila ${e.fila}: ${e.mensaje}`).join("; ")}` : ""),
          );
        }
        const n = (accion: string) => revision.productos.filter((p) => p.accion === accion).length;
        if (!confirmacionValida(a.confirmacion, "importar_productos", ctx.clave, a)) {
          const partes = [`crear ${n("crear")}`, `actualizar ${n("actualizar")}`, `omitir ${n("omitir")} (ya existen)`];
          return ok({
            requiere_confirmacion: true,
            resumen:
              `Importar el CSV: ${partes.join(", ")} productos.` +
              (revision.errores.length ? ` ${revision.errores.length} con errores se saltan.` : "") +
              " Los productos nuevos se crean con el estado que diga el CSV.",
            confirmacion: crearConfirmacion("importar_productos", ctx.clave, a),
            productos: revision.productos.slice(0, 100),
            mas_productos: Math.max(0, revision.productos.length - 100),
            errores: revision.errores.slice(0, 50),
            avisos: revision.avisos,
            columnas_ignoradas: revision.ignoradas,
            instrucciones:
              "No se ha cambiado nada. Enséñale este resumen al usuario. Solo si responde que sí, vuelve a llamar con el mismo csv, el mismo sobrescribir y `confirmacion`. El código caduca en 10 minutos.",
          });
        }
        const hecho = await aplicarCsv(tx, t, a.csv, a.sobrescribir);
        await registrar(tx, ctx, "importar_productos", "product", "csv", hecho);
        programarEntregaWebhooks();
        return ok({ hecho: true, ...hecho });
      }),
    ),
  );

  s.registerTool(
    "ajustar_existencias",
    {
      title: "Fijar existencias",
      description: "Fija la cantidad disponible de una variante en la ubicación principal (no suma: es el nuevo total).",
      inputSchema: { variante_id: z.uuid(), cantidad: z.number().int().min(-1000000).max(100000000).describe("Nueva cantidad disponible.") },
      annotations: ESCRITURA,
    },
    seguro(async ({ variante_id, cantidad }) =>
      comoClave(ctx, async (tx) => {
        const [v] = await tx<{ producto: string; variante: string | null; actual: number }[]>`
          select p.title as producto, nullif(v.title, 'Default Title') as variante,
            coalesce((select sum(available) from public.inventory_levels where variant_id = v.id), 0)::int as actual
          from public.product_variants v join public.products p on p.id = v.product_id where v.id = ${variante_id} and v.store_id = ${t}`;
        if (!v) return fallo("No hay ninguna variante con ese id en esta tienda.");
        const [ubicacion] = await tx<{ id: string }[]>`select id from public.inventory_locations where store_id = ${t} order by created_at limit 1`;
        await tx`select public.ajustar_inventario(${variante_id}, ${ubicacion.id}, ${cantidad}, 'manual')`;
        await tx`select public.recalcular_colecciones(${t})`;
        await registrar(tx, ctx, "ajustar_existencias", "variant", variante_id, { antes: v.actual, despues: cantidad });
        return ok({ hecho: true, producto: v.producto, variante: v.variante, antes: v.actual, ahora: cantidad });
      }),
    ),
  );

  s.registerTool(
    "cambiar_precio",
    {
      title: "Cambiar el precio de una variante",
      description: "Cambia el precio (y opcionalmente el precio de comparación) de una variante. Delicado: pide confirmación.",
      inputSchema: {
        variante_id: z.uuid(),
        precio_cents: z.number().int().min(0).max(100000000),
        precio_comparacion_cents: z.number().int().min(0).max(100000000).nullable().optional().describe("null para quitarlo; sin indicar, no cambia."),
        confirmacion,
      },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const [v] = await tx<{ producto: string; variante: string | null; precio: number; comparacion: number | null }[]>`
          select p.title as producto, nullif(v.title, 'Default Title') as variante, v.price_cents::int as precio, v.compare_at_cents::int as comparacion
          from public.product_variants v join public.products p on p.id = v.product_id where v.id = ${a.variante_id} and v.store_id = ${t}`;
        if (!v) return fallo("No hay ninguna variante con ese id en esta tienda.");
        const nombre = v.variante ? `«${v.producto} / ${v.variante}»` : `«${v.producto}»`;
        const pendiente = pideConfirmacion(
          "cambiar_precio",
          a,
          `${nombre}: precio ${dinero(v.precio)} → ${dinero(a.precio_cents)}` +
            (a.precio_comparacion_cents !== undefined ? `; precio de comparación ${dinero(v.comparacion) ?? "sin"} → ${dinero(a.precio_comparacion_cents) ?? "sin"}` : "") +
            ". Se aplica a los carritos y pedidos nuevos.",
        );
        if (pendiente) return pendiente;
        await tx`update public.product_variants set price_cents = ${a.precio_cents}
          ${a.precio_comparacion_cents !== undefined ? tx`, compare_at_cents = ${a.precio_comparacion_cents}` : tx``}
          where id = ${a.variante_id} and store_id = ${t}`;
        await tx`select public.recalcular_colecciones(${t})`;
        await registrar(tx, ctx, "cambiar_precio", "variant", a.variante_id, { antes: v.precio, despues: a.precio_cents });
        programarEntregaWebhooks();
        return ok({ hecho: true, variante: nombre, antes: dinero(v.precio), ahora: dinero(a.precio_cents) });
      }),
    ),
  );

  s.registerTool(
    "cambiar_estado_producto",
    {
      title: "Publicar, ocultar o archivar un producto",
      description: "active = a la venta, draft = borrador, unlisted = oculto (solo con enlace), archived = archivado. Delicado: pide confirmación.",
      inputSchema: { producto_id: z.uuid(), estado: z.enum(["active", "draft", "unlisted", "archived"]), confirmacion },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const [p] = await tx<{ title: string; status: string }[]>`select title, status from public.products where id = ${a.producto_id} and store_id = ${t}`;
        if (!p) return fallo("No hay ningún producto con ese id en esta tienda.");
        if (p.status === a.estado) return ok({ hecho: false, motivo: "El producto ya tiene ese estado." });
        const nombres: Record<string, string> = { active: "activo", draft: "borrador", unlisted: "oculto", archived: "archivado" };
        const pendiente = pideConfirmacion("cambiar_estado_producto", a, `«${p.title}»: ${nombres[p.status]} → ${nombres[a.estado]}.`);
        if (pendiente) return pendiente;
        await tx`update public.products set status = ${a.estado} where id = ${a.producto_id} and store_id = ${t}`;
        await tx`select public.recalcular_colecciones(${t})`;
        await registrar(tx, ctx, "cambiar_estado_producto", "product", a.producto_id, { antes: p.status, despues: a.estado });
        programarEntregaWebhooks();
        return ok({ hecho: true, producto: p.title, antes: p.status, ahora: a.estado });
      }),
    ),
  );

  s.registerTool(
    "comentar_pedido",
    {
      title: "Añadir un comentario a un pedido",
      description: "Añade un comentario interno a la cronología del pedido (el cliente no lo ve).",
      inputSchema: { pedido: z.string().min(1).max(60).describe("Id, nombre (#1001) o número."), texto: z.string().trim().min(1).max(2000) },
      annotations: ESCRITURA,
    },
    seguro(async ({ pedido, texto }) =>
      comoClave(ctx, async (tx) => {
        const id = await idPedido(tx, t, pedido);
        if (!id) return fallo("No hay ningún pedido con ese id o número.");
        await tx`select public.comentar_pedido(${id}, ${`[Asistente] ${texto}`})`;
        await registrar(tx, ctx, "comentar_pedido", "order", id, {});
        return ok({ hecho: true });
      }),
    ),
  );

  s.registerTool(
    "marcar_pedido_pagado",
    {
      title: "Marcar un pedido como pagado",
      description: "Registra el cobro manual (transferencia, efectivo…) de un pedido pendiente. Delicado: pide confirmación.",
      inputSchema: { pedido: z.string().min(1).max(60).describe("Id, nombre (#1001) o número."), confirmacion },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const id = await idPedido(tx, t, a.pedido);
        if (!id) return fallo("No hay ningún pedido con ese id o número.");
        const [o] = await tx<{ name: string; total: number; recibido: number; pago: string }[]>`
          select name, total_cents::int as total, total_received_cents::int as recibido, financial_status as pago from public.orders where id = ${id}`;
        if (o.pago === "paid") return ok({ hecho: false, motivo: `${o.name} ya está pagado.` });
        const pendiente = pideConfirmacion("marcar_pedido_pagado", a, `Registrar el cobro de ${dinero(o.total - o.recibido)} del pedido ${o.name}. Queda como pagado.`);
        if (pendiente) return pendiente;
        await tx`select public.marcar_pedido_pagado(${id})`;
        await registrar(tx, ctx, "marcar_pedido_pagado", "order", id, { importe: o.total - o.recibido });
        programarEntregaWebhooks();
        return ok({ hecho: true, pedido: o.name });
      }),
    ),
  );

  /** Un repartidor por id o por nombre (sin distinguir mayúsculas). Varios con el mismo nombre → hay que dar el id. */
  async function idRepartidor(tx: Tx, repartidor: string): Promise<{ id: string; name: string } | string> {
    const limpio = repartidor.trim();
    const filas = z.uuid().safeParse(limpio).success
      ? await tx<{ id: string; name: string }[]>`select id, name from public.couriers where id = ${limpio} and store_id = ${t}`
      : await tx<{ id: string; name: string }[]>`select id, name from public.couriers where store_id = ${t} and active and lower(name) like ${"%" + limpio.toLowerCase().replace(/[%_\\]/g, "") + "%"} limit 3`;
    if (filas.length === 0) return "No hay ningún repartidor activo con ese nombre o id. Usa listar_repartidores.";
    if (filas.length > 1) return `Hay varios repartidores que coinciden (${filas.map((f) => f.name).join(", ")}). Indica el id.`;
    return filas[0];
  }

  s.registerTool(
    "asignar_repartidor",
    {
      title: "Asignar un repartidor a un pedido",
      description: "Asigna (o cambia) el repartidor de un pedido a domicilio. Le llega el aviso a su app. Si el pedido ya tenía otro repartidor, su entrega se cancela. Delicado: pide confirmación.",
      inputSchema: { pedido: z.string().min(1).max(60).describe("Id, nombre (#1001) o número."), repartidor: z.string().min(1).max(120).describe("Nombre o id del repartidor."), confirmacion },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const id = await idPedido(tx, t, a.pedido);
        if (!id) return fallo("No hay ningún pedido con ese id o número.");
        const r = await idRepartidor(tx, a.repartidor);
        if (typeof r === "string") return fallo(r);
        const [o] = await tx<{ name: string; actual: string | null }[]>`
          select o.name, (select c.name from public.deliveries d join public.couriers c on c.id = d.courier_id
            where d.order_id = o.id and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')) as actual
          from public.orders o where o.id = ${id}`;
        if (o.actual === r.name) return ok({ hecho: false, motivo: `${o.name} ya lo lleva ${r.name}.` });
        const pendiente = pideConfirmacion("asignar_repartidor", a,
          o.actual ? `Cambiar el repartidor del pedido ${o.name}: de ${o.actual} a ${r.name}. A ${o.actual} se le quita de su app.` : `Asignar el pedido ${o.name} a ${r.name}. Le llega el aviso a su app.`);
        if (pendiente) return pendiente;
        await tx`select public.reparto_asignar(${id}, ${r.id})`;
        await registrar(tx, ctx, "asignar_repartidor", "order", id, { repartidor: r.name });
        programarEntregaWebhooks();
        return ok({ hecho: true, pedido: o.name, repartidor: r.name });
      }),
    ),
  );

  s.registerTool(
    "desasignar_repartidor",
    {
      title: "Quitar el repartidor de un pedido",
      description: "Quita el repartidor de un pedido: su entrega se cancela y el pedido queda sin repartidor. El paso de entrega del pedido no cambia. Delicado: pide confirmación.",
      inputSchema: { pedido: z.string().min(1).max(60).describe("Id, nombre (#1001) o número."), confirmacion },
      annotations: DELICADA,
    },
    seguro(async (a) =>
      comoClave(ctx, async (tx) => {
        const id = await idPedido(tx, t, a.pedido);
        if (!id) return fallo("No hay ningún pedido con ese id o número.");
        const [o] = await tx<{ name: string; actual: string | null }[]>`
          select o.name, (select c.name from public.deliveries d join public.couriers c on c.id = d.courier_id
            where d.order_id = o.id and d.status in ('asignada', 'aceptada', 'en_camino', 'en_destino')) as actual
          from public.orders o where o.id = ${id}`;
        if (!o.actual) return ok({ hecho: false, motivo: `${o.name} no tiene repartidor.` });
        const pendiente = pideConfirmacion("desasignar_repartidor", a, `Quitar a ${o.actual} del pedido ${o.name}. El pedido queda sin repartidor.`);
        if (pendiente) return pendiente;
        await tx`select public.reparto_desasignar(${id})`;
        await registrar(tx, ctx, "desasignar_repartidor", "order", id, { repartidor: o.actual });
        programarEntregaWebhooks();
        return ok({ hecho: true, pedido: o.name });
      }),
    ),
  );
}

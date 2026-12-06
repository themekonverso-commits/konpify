/**
 * Registro CERRADO de conjuntos de datos, métricas y dimensiones de los informes (fase B).
 *
 * Seguridad: el SQL de este archivo es fijo y lo escribimos nosotros. Un informe solo puede
 * elegir identificadores de este registro; los valores (fechas, filtros) viajan siempre como
 * parámetros ($n). Nunca se concatena texto que venga del usuario.
 *
 * Parámetros fijos de cada base: $1 tienda, $2 desde (date), $3 hasta (date, incluido),
 * $4 zona horaria de la tienda. La base expone siempre una columna `fecha` (timestamptz) por la
 * que se filtra el rango y se agrupan las dimensiones de tiempo.
 */

export type Formato = "dinero" | "numero" | "porcentaje" | "horas" | "decimal";

export type Metrica = {
  nombre: string;
  descripcion: string;
  /** Fórmula legible, como en la referencia («Ventas brutas − Devoluciones»). */
  formula: string;
  formato: Formato;
  /** Agregado SQL sobre las columnas de la base. */
  sql: string;
};

export type Dimension = {
  nombre: string;
  /** Expresión SQL (texto) sobre las columnas de la base. */
  sql: string;
  /** Las de tiempo se agrupan por la zona de la tienda y se rellenan con ceros. */
  tiempo?: TipoTiempo;
  /** Nombres legibles de los códigos que devuelve el SQL. */
  etiquetas?: Record<string, string>;
  /** Texto para el valor nulo (p. ej. envío e impuestos no tienen producto). */
  vacio?: string;
  /** Código de país ISO: se muestra su nombre en español («ES» → «España»). */
  pais?: boolean;
};

export type TipoTiempo = "hora" | "dia" | "semana" | "mes" | "trimestre" | "ano" | "hora_del_dia" | "dia_de_la_semana";

export type Conjunto = {
  nombre: string;
  descripcion: string;
  base: string;
  metricas: Record<string, Metrica>;
  dimensiones: Record<string, Dimension>;
};

// Dimensiones de tiempo (comunes) ------------------------------------------------------

const local = "(fecha at time zone $4)";
const TIEMPO: Record<string, Dimension> = {
  hora: { nombre: "Hora", tiempo: "hora", sql: `to_char(date_trunc('hour', ${local}), 'YYYY-MM-DD"T"HH24:00')` },
  dia: { nombre: "Día", tiempo: "dia", sql: `to_char(${local}, 'YYYY-MM-DD')` },
  semana: { nombre: "Semana", tiempo: "semana", sql: `to_char(date_trunc('week', ${local}), 'YYYY-MM-DD')` },
  mes: { nombre: "Mes", tiempo: "mes", sql: `to_char(${local}, 'YYYY-MM')` },
  trimestre: { nombre: "Trimestre", tiempo: "trimestre", sql: `to_char(${local}, 'YYYY-"T"Q')` },
  ano: { nombre: "Año", tiempo: "ano", sql: `to_char(${local}, 'YYYY')` },
  hora_del_dia: { nombre: "Hora del día", tiempo: "hora_del_dia", sql: `to_char(${local}, 'HH24')` },
  dia_de_la_semana: { nombre: "Día de la semana", tiempo: "dia_de_la_semana", sql: `extract(isodow from ${local})::int::text` },
};

// Etiquetas compartidas -----------------------------------------------------------------

const ESTADO_PAGO = {
  pending: "Pendiente",
  authorized: "Autorizado",
  paid: "Pagado",
  partially_paid: "Pagado parcialmente",
  partially_refunded: "Reembolsado parcialmente",
  refunded: "Reembolsado",
  voided: "Anulado",
  expired: "Caducado",
};
const ESTADO_PREPARACION = { unfulfilled: "No preparado", partially_fulfilled: "Preparado parcialmente", fulfilled: "Preparado", restocked: "Repuesto" };
const CANAL = { admin: "Panel", web: "Tienda online", api: "API", draft: "Pedido preliminar" };
const TIPO_CLIENTE = { nuevo: "Nuevo", habitual: "Habitual", sin_cliente: "Sin cliente" };
const FUENTE = { direct: "Directo", search: "Buscador", social: "Redes sociales", email: "Email", referral: "Referente", paid: "De pago" };
const PAGINA = { home: "Inicio", product: "Producto", collection: "Colección", search: "Búsqueda", cart: "Carrito", page: "Página", other: "Otra" };
const DISPOSITIVO = { mobile: "Móvil", tablet: "Tableta", desktop: "Ordenador", other: "Otro" };
const MARKETING = { not_subscribed: "No suscrito", pending: "Pendiente", subscribed: "Suscrito", unsubscribed: "Dado de baja", invalid: "No válido" };
const MOTIVO = {
  manual: "Ajuste manual",
  order: "Pedido",
  refund_restock: "Reposición por reembolso",
  correction: "Corrección",
  initial: "Existencias iniciales",
};

/** «Nuevo» si es el primer pedido válido (no cancelado ni de prueba) del cliente. */
const tipoCliente = (o: string) => `case
      when ${o}.customer_id is null then 'sin_cliente'
      when exists (select 1 from public.orders p where p.store_id = ${o}.store_id and p.customer_id = ${o}.customer_id
                   and not p.test and p.cancelled_at is null and (p.processed_at, p.id) < (${o}.processed_at, ${o}.id)) then 'habitual'
      else 'nuevo' end`;

const div = (a: string, b: string) => `(${a})::numeric / nullif(${b}, 0)`;

// Ventas --------------------------------------------------------------------------------
// Libro de ventas: una fila por artículo vendido (fecha del pedido), otra por pedido con el
// envío y los impuestos, y otra por cada reembolso (en negativo, en la fecha del reembolso).
// Se excluyen pedidos de prueba y cancelados.

const ventas: Conjunto = {
  nombre: "Ventas",
  descripcion: "Lo vendido por artículo, con envío, impuestos y devoluciones en la fecha en que ocurren.",
  base: `
    with pedidos as (
      select o.*, ${tipoCliente("o")} as tipo_cliente,
        -- La sesión que terminó en este pedido (la enlaza el checkout): de ahí sale la fuente.
        s.source_type as fuente_venta, s.source_name as nombre_fuente_venta
      from public.orders o
      left join lateral (select ss.source_type, ss.source_name from public.storefront_sessions ss
                         where ss.order_id = o.id order by ss.started_at limit 1) s on true
      where o.store_id = $1 and not o.test and o.cancelled_at is null
    )
    select 'linea' as fila, o.processed_at as fecha, o.id as pedido, l.product_id, l.title as producto,
      nullif(l.variant_title, 'Default Title') as variante, l.sku, nullif(l.vendor, '') as proveedor,
      nullif(p.product_type, '') as tipo_producto, l.quantity as cantidad,
      l.quantity * l.unit_price_cents as brutas, 0::bigint as envio, 0::bigint as impuestos, 0::bigint as impuestos_anadidos,
      0::bigint as devoluciones, -l.total_discount_cents as descuentos,
      case when v.cost_cents is null then null else l.quantity * v.cost_cents end as coste,
      case when v.cost_cents is null then null else l.quantity * l.unit_price_cents end as brutas_con_coste,
      o.source_name as canal, o.financial_status as estado_pago, o.shipping_address ->> 'country_code' as pais, o.tipo_cliente,
      o.customer_id as cliente, o.fuente_venta, o.nombre_fuente_venta
    from pedidos o
    join public.order_line_items l on l.order_id = o.id
    left join public.products p on p.id = l.product_id
    left join public.product_variants v on v.id = l.variant_id
    union all
    select 'pedido', o.processed_at, o.id, null, null, null, null, null, null, 0,
      0, o.shipping_cents, o.tax_cents, case when o.taxes_included then 0 else o.tax_cents end, 0, -o.shipping_discount_cents, null, null,
      o.source_name, o.financial_status, o.shipping_address ->> 'country_code', o.tipo_cliente,
      o.customer_id, o.fuente_venta, o.nombre_fuente_venta
    from pedidos o
    union all
    select 'devolucion', r.processed_at, o.id, null, null, null, null, null, null, 0,
      0, 0, 0, 0, -r.amount_cents, 0, null, null,
      o.source_name, o.financial_status, o.shipping_address ->> 'country_code', o.tipo_cliente,
      o.customer_id, o.fuente_venta, o.nombre_fuente_venta
    from public.refunds r join pedidos o on o.id = r.order_id`,
  metricas: {
    ventas_brutas: {
      nombre: "Ventas brutas",
      descripcion: "Precio por cantidad de cada artículo, tal como se cobró. Si los precios incluyen IVA, lo incluyen.",
      formula: "Σ precio × cantidad",
      formato: "dinero",
      sql: "sum(brutas)",
    },
    descuentos: {
      nombre: "Descuentos",
      descripcion: "Lo rebajado por descuentos de producto, de pedido y de envío, en negativo.",
      formula: "− Σ descuentos aplicados",
      formato: "dinero",
      sql: "sum(descuentos)",
    },
    devoluciones: {
      nombre: "Devoluciones",
      descripcion: "Importe reembolsado, en negativo y en la fecha del reembolso.",
      formula: "− Σ reembolsos",
      formato: "dinero",
      sql: "sum(devoluciones)",
    },
    ventas_netas: {
      nombre: "Ventas netas",
      descripcion: "Ventas brutas menos descuentos y devoluciones.",
      formula: "Ventas brutas − Descuentos + Devoluciones",
      formato: "dinero",
      sql: "sum(brutas) + sum(descuentos) + sum(devoluciones)",
    },
    envio: { nombre: "Gastos de envío", descripcion: "Lo cobrado por el envío.", formula: "Σ envío", formato: "dinero", sql: "sum(envio)" },
    impuestos: {
      nombre: "Impuestos",
      descripcion: "Todos los impuestos de los pedidos, también los incluidos en el precio.",
      formula: "Σ impuestos",
      formato: "dinero",
      sql: "sum(impuestos)",
    },
    impuestos_anadidos: {
      nombre: "Impuestos añadidos al precio",
      descripcion: "Los impuestos que se suman al precio (no los ya incluidos en él). Son los que entran en las ventas totales.",
      formula: "Σ impuestos no incluidos",
      formato: "dinero",
      sql: "sum(impuestos_anadidos)",
    },
    ventas_totales: {
      nombre: "Ventas totales",
      descripcion: "Lo que pagan los clientes: ventas netas más envío y los impuestos que se suman al precio.",
      formula: "Ventas netas + Gastos de envío + Impuestos no incluidos",
      formato: "dinero",
      sql: "sum(brutas) + sum(descuentos) + sum(devoluciones) + sum(envio) + sum(impuestos_anadidos)",
    },
    pedidos: {
      nombre: "Pedidos",
      descripcion: "Pedidos distintos con ventas en el periodo.",
      formula: "Número de pedidos",
      formato: "numero",
      sql: "count(distinct pedido) filter (where fila <> 'devolucion')",
    },
    articulos_vendidos: {
      nombre: "Artículos vendidos",
      descripcion: "Unidades vendidas.",
      formula: "Σ cantidad",
      formato: "numero",
      sql: "sum(cantidad)",
    },
    valor_medio_pedido: {
      nombre: "Valor medio del pedido",
      descripcion: "Ventas brutas menos descuentos, entre el número de pedidos.",
      formula: "(Ventas brutas − Descuentos) ÷ Pedidos",
      formato: "dinero",
      sql: div("sum(brutas) + sum(descuentos)", "count(distinct pedido) filter (where fila <> 'devolucion')"),
    },
    clientes: {
      nombre: "Clientes con pedidos",
      descripcion: "Clientes distintos que han comprado en el periodo (los pedidos sin cliente no cuentan).",
      formula: "Número de clientes distintos",
      formato: "numero",
      sql: "count(distinct cliente) filter (where fila <> 'devolucion')",
    },
    clientes_habituales: {
      nombre: "Clientes habituales",
      descripcion: "De esos clientes, los que ya habían comprado antes.",
      formula: "Clientes con un pedido anterior",
      formato: "numero",
      sql: "count(distinct cliente) filter (where fila <> 'devolucion' and tipo_cliente = 'habitual')",
    },
    tasa_clientes_habituales: {
      nombre: "Tasa de clientes habituales",
      descripcion: "Parte de los clientes con pedidos en el periodo que ya habían comprado antes.",
      formula: "Clientes habituales ÷ Clientes con pedidos",
      formato: "porcentaje",
      sql: div(
        "count(distinct cliente) filter (where fila <> 'devolucion' and tipo_cliente = 'habitual')",
        "count(distinct cliente) filter (where fila <> 'devolucion')",
      ),
    },
    coste: {
      nombre: "Coste de los productos",
      descripcion: "Coste actual de la variante por la cantidad vendida. Solo artículos con coste.",
      formula: "Σ coste × cantidad",
      formato: "dinero",
      sql: "sum(coste)",
    },
    margen_bruto: {
      nombre: "Beneficio bruto",
      descripcion: "Ventas de los artículos con coste menos su coste.",
      formula: "Ventas con coste − Coste",
      formato: "dinero",
      sql: "sum(brutas_con_coste) - sum(coste)",
    },
    margen_porcentaje: {
      nombre: "Margen bruto",
      descripcion: "Beneficio bruto sobre las ventas de los artículos con coste.",
      formula: "Beneficio bruto ÷ Ventas con coste",
      formato: "porcentaje",
      sql: div("sum(brutas_con_coste) - sum(coste)", "sum(brutas_con_coste)"),
    },
  },
  dimensiones: {
    ...TIEMPO,
    producto: { nombre: "Producto", sql: "producto", vacio: "Envío, impuestos y devoluciones" },
    variante: { nombre: "Variante", sql: "variante", vacio: "—" },
    sku: { nombre: "SKU", sql: "sku", vacio: "—" },
    proveedor: { nombre: "Proveedor", sql: "proveedor", vacio: "—" },
    tipo_producto: { nombre: "Tipo de producto", sql: "tipo_producto", vacio: "—" },
    canal: { nombre: "Canal de ventas", sql: "canal", etiquetas: CANAL },
    estado_pago: { nombre: "Estado del pago", sql: "estado_pago", etiquetas: ESTADO_PAGO },
    pais_envio: { nombre: "País de envío", sql: "pais", vacio: "Sin envío", pais: true },
    tipo_cliente: { nombre: "Tipo de cliente", sql: "tipo_cliente", etiquetas: TIPO_CLIENTE },
    fuente: { nombre: "Fuente de la venta", sql: "fuente_venta", etiquetas: FUENTE, vacio: "Sin sesión medida" },
    nombre_fuente: { nombre: "Referente de la venta", sql: "nombre_fuente_venta", vacio: "Sin referente" },
  },
};

// Pedidos -------------------------------------------------------------------------------

const pedidos: Conjunto = {
  nombre: "Pedidos",
  descripcion: "Un registro por pedido (sin los de prueba), en la fecha del pedido.",
  base: `
    select o.processed_at as fecha, o.id, o.total_cents, o.cancelled_at is not null as cancelado,
      o.fulfillment_status as preparacion, o.financial_status as estado_pago, o.source_name as canal,
      o.shipping_address ->> 'country_code' as pais, ${tipoCliente("o")} as tipo_cliente,
      (select coalesce(sum(l.quantity), 0) from public.order_line_items l where l.order_id = o.id) as articulos,
      (select min(f.created_at) from public.fulfillments f where f.order_id = o.id and f.status = 'success') as preparado_en
    from public.orders o
    where o.store_id = $1 and not o.test`,
  metricas: {
    pedidos: {
      nombre: "Pedidos",
      descripcion: "Pedidos no cancelados.",
      formula: "Número de pedidos − Cancelados",
      formato: "numero",
      sql: "count(*) filter (where not cancelado)",
    },
    pedidos_cancelados: {
      nombre: "Pedidos cancelados",
      descripcion: "Pedidos cancelados.",
      formula: "Número de pedidos cancelados",
      formato: "numero",
      sql: "count(*) filter (where cancelado)",
    },
    tasa_cancelacion: {
      nombre: "Tasa de cancelación",
      descripcion: "Parte de los pedidos que se cancelaron.",
      formula: "Pedidos cancelados ÷ Todos los pedidos",
      formato: "porcentaje",
      sql: div("count(*) filter (where cancelado)", "count(*)"),
    },
    pedidos_preparados: {
      nombre: "Pedidos preparados",
      descripcion: "Pedidos no cancelados con todo preparado.",
      formula: "Número de pedidos preparados",
      formato: "numero",
      sql: "count(*) filter (where not cancelado and preparacion = 'fulfilled')",
    },
    articulos_pedidos: {
      nombre: "Artículos pedidos",
      descripcion: "Unidades de los pedidos no cancelados.",
      formula: "Σ cantidad",
      formato: "numero",
      sql: "coalesce(sum(articulos) filter (where not cancelado), 0)",
    },
    articulos_por_pedido: {
      nombre: "Artículos por pedido",
      descripcion: "Unidades medias por pedido no cancelado.",
      formula: "Artículos pedidos ÷ Pedidos",
      formato: "decimal",
      sql: div("sum(articulos) filter (where not cancelado)", "count(*) filter (where not cancelado)"),
    },
    valor_medio_pedido: {
      nombre: "Importe medio del pedido",
      descripcion: "Total medio de los pedidos no cancelados.",
      formula: "Σ total ÷ Pedidos",
      formato: "dinero",
      sql: "avg(total_cents) filter (where not cancelado)",
    },
    horas_hasta_preparar: {
      nombre: "Tiempo medio de preparación",
      descripcion: "Horas desde el pedido hasta su primera preparación.",
      formula: "Media de (preparado − pedido)",
      formato: "horas",
      sql: "avg(extract(epoch from preparado_en - fecha) / 3600) filter (where preparado_en is not null and not cancelado)",
    },
  },
  dimensiones: {
    ...TIEMPO,
    estado_pago: { nombre: "Estado del pago", sql: "estado_pago", etiquetas: ESTADO_PAGO },
    estado_preparacion: { nombre: "Estado de la preparación", sql: "preparacion", etiquetas: ESTADO_PREPARACION },
    canal: { nombre: "Canal de ventas", sql: "canal", etiquetas: CANAL },
    pais_envio: { nombre: "País de envío", sql: "pais", vacio: "Sin envío", pais: true },
    tipo_cliente: { nombre: "Tipo de cliente", sql: "tipo_cliente", etiquetas: TIPO_CLIENTE },
    cancelado: { nombre: "Cancelado", sql: "case when cancelado then 'si' else 'no' end", etiquetas: { si: "Sí", no: "No" } },
  },
};

// Sesiones ------------------------------------------------------------------------------

const sesiones: Conjunto = {
  nombre: "Sesiones",
  descripcion: "Visitas a la tienda de quienes aceptaron la medición, en la fecha en que empiezan.",
  base: `
    select s.started_at as fecha, s.page_views, s.product_views, s.reached_cart, s.reached_checkout,
      s.order_id is not null as compro, s.source_type, s.source_name, s.landing_path, s.landing_type, s.device,
      s.country_code, s.region, s.city, s.utm ->> 'source' as utm_source, s.utm ->> 'medium' as utm_medium,
      s.utm ->> 'campaign' as utm_campaign
    from public.storefront_sessions s
    where s.store_id = $1`,
  metricas: {
    sesiones: { nombre: "Sesiones", descripcion: "Visitas a la tienda.", formula: "Número de sesiones", formato: "numero", sql: "count(*)" },
    paginas_vistas: {
      nombre: "Páginas vistas",
      descripcion: "Páginas vistas en todas las sesiones.",
      formula: "Σ páginas vistas",
      formato: "numero",
      sql: "sum(page_views)",
    },
    paginas_por_sesion: {
      nombre: "Páginas por sesión",
      descripcion: "Páginas vistas de media en cada sesión.",
      formula: "Páginas vistas ÷ Sesiones",
      formato: "decimal",
      sql: div("sum(page_views)", "count(*)"),
    },
    vistas_producto: {
      nombre: "Vistas de producto",
      descripcion: "Fichas de producto vistas.",
      formula: "Σ vistas de producto",
      formato: "numero",
      sql: "sum(product_views)",
    },
    tasa_rebote: {
      nombre: "Tasa de rebote",
      descripcion: "Sesiones que vieron una sola página y no hicieron nada más.",
      formula: "Sesiones de 1 página ÷ Sesiones",
      formato: "porcentaje",
      sql: div("count(*) filter (where page_views <= 1 and not reached_cart and not reached_checkout)", "count(*)"),
    },
    sesiones_con_carrito: {
      nombre: "Sesiones con carrito",
      descripcion: "Sesiones que añadieron algo al carrito o lo abrieron.",
      formula: "Número de sesiones con carrito",
      formato: "numero",
      sql: "count(*) filter (where reached_cart)",
    },
    sesiones_en_pago: {
      nombre: "Sesiones que llegaron al pago",
      descripcion: "Sesiones que entraron en la página de pago.",
      formula: "Número de sesiones en el pago",
      formato: "numero",
      sql: "count(*) filter (where reached_checkout)",
    },
    sesiones_con_compra: {
      nombre: "Sesiones con compra",
      descripcion: "Sesiones que terminaron en un pedido.",
      formula: "Número de sesiones con pedido",
      formato: "numero",
      sql: "count(*) filter (where compro)",
    },
    tasa_carrito: {
      nombre: "Tasa de carrito",
      descripcion: "Parte de las sesiones que llegaron al carrito.",
      formula: "Sesiones con carrito ÷ Sesiones",
      formato: "porcentaje",
      sql: div("count(*) filter (where reached_cart)", "count(*)"),
    },
    tasa_pago: {
      nombre: "Tasa de llegada al pago",
      descripcion: "Parte de las sesiones que llegaron al pago.",
      formula: "Sesiones en el pago ÷ Sesiones",
      formato: "porcentaje",
      sql: div("count(*) filter (where reached_checkout)", "count(*)"),
    },
    tasa_conversion: {
      nombre: "Tasa de conversión",
      descripcion: "Parte de las sesiones que terminaron en un pedido.",
      formula: "Sesiones con compra ÷ Sesiones",
      formato: "porcentaje",
      sql: div("count(*) filter (where compro)", "count(*)"),
    },
  },
  dimensiones: {
    ...TIEMPO,
    fuente: { nombre: "Tipo de fuente", sql: "source_type", etiquetas: FUENTE },
    nombre_fuente: { nombre: "Fuente", sql: "source_name", vacio: "Directo" },
    pagina_destino: { nombre: "Página de destino", sql: "landing_path", vacio: "—" },
    tipo_pagina_destino: { nombre: "Tipo de página de destino", sql: "landing_type", etiquetas: PAGINA },
    dispositivo: { nombre: "Dispositivo", sql: "device", etiquetas: DISPOSITIVO },
    pais: { nombre: "País", sql: "country_code", vacio: "Desconocido", pais: true },
    region: { nombre: "Región", sql: "region", vacio: "Desconocida" },
    ciudad: { nombre: "Ciudad", sql: "city", vacio: "Desconocida" },
    utm_source: { nombre: "UTM source", sql: "utm_source", vacio: "—" },
    utm_medium: { nombre: "UTM medium", sql: "utm_medium", vacio: "—" },
    utm_campaign: { nombre: "UTM campaign", sql: "utm_campaign", vacio: "—" },
  },
};

// Clientes ------------------------------------------------------------------------------

const clientes: Conjunto = {
  nombre: "Clientes",
  descripcion: "Clientes por fecha de alta, con sus pedidos y gasto acumulados hasta hoy.",
  base: `
    select c.created_at as fecha, c.orders_count, c.amount_spent_cents, c.email_marketing_state, c.locale,
      a.country_code as pais
    from public.customers c
    left join public.customer_addresses a on a.id = c.default_address_id
    where c.store_id = $1`,
  metricas: {
    clientes: {
      nombre: "Clientes nuevos",
      descripcion: "Clientes dados de alta en el periodo.",
      formula: "Número de clientes",
      formato: "numero",
      sql: "count(*)",
    },
    clientes_con_pedido: {
      nombre: "Clientes con pedidos",
      descripcion: "De esos clientes, los que han hecho al menos un pedido.",
      formula: "Clientes con 1 pedido o más",
      formato: "numero",
      sql: "count(*) filter (where orders_count > 0)",
    },
    clientes_recurrentes: {
      nombre: "Clientes que repiten",
      descripcion: "Clientes con dos pedidos o más.",
      formula: "Clientes con 2 pedidos o más",
      formato: "numero",
      sql: "count(*) filter (where orders_count > 1)",
    },
    tasa_repeticion: {
      nombre: "Tasa de repetición",
      descripcion: "De los clientes con pedidos, los que repiten.",
      formula: "Clientes que repiten ÷ Clientes con pedidos",
      formato: "porcentaje",
      sql: div("count(*) filter (where orders_count > 1)", "count(*) filter (where orders_count > 0)"),
    },
    gasto_total: {
      nombre: "Gasto total",
      descripcion: "Lo gastado por esos clientes hasta hoy.",
      formula: "Σ gasto",
      formato: "dinero",
      sql: "sum(amount_spent_cents)",
    },
    gasto_medio: {
      nombre: "Gasto medio por cliente",
      descripcion: "Gasto medio de los clientes con pedidos.",
      formula: "Gasto total ÷ Clientes con pedidos",
      formato: "dinero",
      sql: div("sum(amount_spent_cents)", "count(*) filter (where orders_count > 0)"),
    },
    suscritos_email: {
      nombre: "Suscritos al email",
      descripcion: "Clientes que aceptan recibir email de marketing.",
      formula: "Clientes suscritos",
      formato: "numero",
      sql: "count(*) filter (where email_marketing_state = 'subscribed')",
    },
  },
  dimensiones: {
    ...TIEMPO,
    pais: { nombre: "País", sql: "pais", vacio: "Sin dirección", pais: true },
    estado_email: { nombre: "Marketing por email", sql: "email_marketing_state", etiquetas: MARKETING },
    idioma: { nombre: "Idioma", sql: "locale" },
  },
};

// Inventario ----------------------------------------------------------------------------

const inventario: Conjunto = {
  nombre: "Inventario",
  descripcion: "Movimientos de existencias: ajustes manuales, ventas y reposiciones.",
  base: `
    select a.created_at as fecha, a.delta, a.reason, p.title as producto,
      nullif(v.title, 'Default Title') as variante, v.sku, loc.name as ubicacion
    from public.inventory_adjustments a
    join public.product_variants v on v.id = a.variant_id
    join public.products p on p.id = v.product_id
    join public.inventory_locations loc on loc.id = a.location_id
    where a.store_id = $1`,
  metricas: {
    movimientos: { nombre: "Movimientos", descripcion: "Ajustes de existencias.", formula: "Número de ajustes", formato: "numero", sql: "count(*)" },
    unidades_netas: {
      nombre: "Cambio neto",
      descripcion: "Unidades que entran menos las que salen.",
      formula: "Σ cambio",
      formato: "numero",
      sql: "sum(delta)",
    },
    entradas: { nombre: "Entradas", descripcion: "Unidades que entran.", formula: "Σ cambios positivos", formato: "numero", sql: "sum(greatest(delta, 0))" },
    salidas: {
      nombre: "Salidas",
      descripcion: "Unidades que salen.",
      formula: "Σ cambios negativos (en positivo)",
      formato: "numero",
      sql: "sum(greatest(-delta, 0))",
    },
  },
  dimensiones: {
    ...TIEMPO,
    motivo: { nombre: "Motivo", sql: "reason", etiquetas: MOTIVO },
    producto: { nombre: "Producto", sql: "producto" },
    variante: { nombre: "Variante", sql: "variante", vacio: "—" },
    sku: { nombre: "SKU", sql: "sku", vacio: "—" },
    ubicacion: { nombre: "Ubicación", sql: "ubicacion" },
  },
};

// Clientes RFM ---------------------------------------------------------------------------
// Recencia, frecuencia y valor de cada cliente con pedidos válidos (sin prueba ni cancelados)
// hasta el FINAL del periodo. Puntuaciones de 1 a 5:
// - R (recencia), por días desde su último pedido: ≤ 30 → 5, ≤ 90 → 4, ≤ 180 → 3, ≤ 365 → 2, más → 1.
// - F (frecuencia), por pedidos: 1 → 1, 2 → 2, 3 → 3, 4-5 → 4, 6 o más → 5.
// - M (valor), por percentil de su gasto entre los clientes de la tienda (rango medio: los empates
//   comparten puntuación y, si todos gastan lo mismo, quedan en 3).
// Umbrales fijos para R y F porque los percentiles engañan en tiendas pequeñas (si todos compran
// hoy, un percentil pondría a la mitad en «recencia 1»). La fecha de cada fila es la de su último
// pedido, así que el rango elige «clientes que compraron por última vez en el periodo».

const SEGMENTO_RFM = {
  campeones: "Campeones",
  leales: "Leales",
  prometedores: "Prometedores",
  nuevos: "Nuevos",
  necesitan_atencion: "Necesitan atención",
  en_riesgo: "En riesgo",
  a_punto_de_irse: "A punto de irse",
  perdidos: "Perdidos",
};
/** Segmento según la recencia (R) y la media de frecuencia y valor (FM), las dos de 1 a 5. */
export const REGLA_SEGMENTO_RFM = `case
      when r >= 4 and fm >= 4 then 'campeones'
      when r >= 4 and fm >= 2 then 'prometedores'
      when r >= 4 then 'nuevos'
      when r = 3 and fm >= 4 then 'leales'
      when r = 3 then 'necesitan_atencion'
      when fm >= 4 then 'en_riesgo'
      when r = 2 then 'a_punto_de_irse'
      else 'perdidos' end`;
const NOTA = { "1": "1", "2": "2", "3": "3", "4": "4", "5": "5" };

const rfm: Conjunto = {
  nombre: "Clientes RFM",
  descripcion: "Clientes por recencia, frecuencia y valor de sus compras, medidos hasta el final del periodo.",
  base: `
    with pedidos as (
      select o.customer_id, o.processed_at,
        o.total_cents - coalesce((select sum(r.amount_cents) from public.refunds r where r.order_id = o.id), 0) as importe
      from public.orders o
      where o.store_id = $1 and not o.test and o.cancelled_at is null and o.customer_id is not null
        and o.processed_at < (($3::date + 1)::timestamp at time zone $4)
    ),
    por_cliente as (
      select customer_id, max(processed_at) as ultimo, count(*)::int as pedidos, sum(importe)::bigint as gasto
      from pedidos group by customer_id
    ),
    con_dias as (select *, ($3::date - (ultimo at time zone $4)::date) as dias from por_cliente),
    con_puntos as (
      select *,
        case when dias <= 30 then 5 when dias <= 90 then 4 when dias <= 180 then 3 when dias <= 365 then 2 else 1 end as r,
        case when pedidos >= 6 then 5 when pedidos >= 4 then 4 else pedidos end as f,
        least(5, 1 + floor((percent_rank() over (order by gasto) + cume_dist() over (order by gasto)) / 2 * 5))::int as m
      from con_dias
    ),
    con_fm as (select *, (f + m + 1) / 2 as fm from con_puntos)
    select p.ultimo as fecha, p.pedidos, p.gasto, p.r, p.f, p.m, p.fm, p.dias,
      ${REGLA_SEGMENTO_RFM} as segmento,
      coalesce(nullif(trim(c.first_name || ' ' || c.last_name), '') || coalesce(' · ' || c.email, ''), c.email, 'Cliente sin nombre') as cliente
    from con_fm p
    join public.customers c on c.id = p.customer_id`,
  metricas: {
    clientes: {
      nombre: "Clientes",
      descripcion: "Clientes con su último pedido en el periodo.",
      formula: "Número de clientes",
      formato: "numero",
      sql: "count(*)",
    },
    pedidos: {
      nombre: "Pedidos",
      descripcion: "Pedidos válidos de esos clientes hasta el final del periodo.",
      formula: "Σ pedidos por cliente",
      formato: "numero",
      sql: "sum(pedidos)",
    },
    gasto: {
      nombre: "Gasto",
      descripcion: "Lo que han pagado esos clientes hasta el final del periodo, menos reembolsos.",
      formula: "Σ (total de sus pedidos − reembolsos)",
      formato: "dinero",
      sql: "sum(gasto)",
    },
    gasto_medio: {
      nombre: "Gasto medio por cliente",
      descripcion: "Gasto entre clientes.",
      formula: "Gasto ÷ Clientes",
      formato: "dinero",
      sql: div("sum(gasto)", "count(*)"),
    },
    pedidos_medios: {
      nombre: "Pedidos por cliente",
      descripcion: "Pedidos entre clientes.",
      formula: "Pedidos ÷ Clientes",
      formato: "decimal",
      sql: div("sum(pedidos)", "count(*)"),
    },
    dias_desde_ultimo: {
      nombre: "Días desde el último pedido",
      descripcion: "Días entre el último pedido y el final del periodo (media si hay varios clientes).",
      formula: "Media de (final del periodo − último pedido)",
      formato: "decimal",
      sql: "avg(dias)",
    },
  },
  dimensiones: {
    ...TIEMPO,
    segmento: { nombre: "Segmento RFM", sql: "segmento", etiquetas: SEGMENTO_RFM },
    cliente: { nombre: "Cliente", sql: "cliente" },
    r: { nombre: "Recencia (R)", sql: "r", etiquetas: NOTA },
    f: { nombre: "Frecuencia (F)", sql: "f", etiquetas: NOTA },
    m: { nombre: "Valor (M)", sql: "m", etiquetas: NOTA },
    fm: { nombre: "Frecuencia y valor (FM)", sql: "fm", etiquetas: NOTA },
    puntuacion: { nombre: "Puntuación RFM", sql: "r::text || f::text || m::text" },
  },
};

export const CONJUNTOS = { ventas, pedidos, sesiones, clientes, inventario, rfm } satisfies Record<string, Conjunto>;
export type IdConjunto = keyof typeof CONJUNTOS;

// Catálogo para el navegador (sin SQL) ----------------------------------------------------

export type CatalogoMetrica = { nombre: string; descripcion: string; formula: string; formato: Formato; sumable: boolean };
export type CatalogoDimension = { nombre: string; tiempo: boolean; etiquetas: Record<string, string> | null };
export type Catalogo = Record<
  string,
  { nombre: string; descripcion: string; metricas: Record<string, CatalogoMetrica>; dimensiones: Record<string, CatalogoDimension> }
>;

/** Lo que la pantalla necesita saber del registro. El SQL se queda en el servidor. */
export function catalogo(): Catalogo {
  const sumable = (sql: string) => !(/^\s*avg\(/.test(sql) || sql.includes("nullif("));
  return Object.fromEntries(
    Object.entries(CONJUNTOS).map(([id, c]: [string, Conjunto]) => [
      id,
      {
        nombre: c.nombre,
        descripcion: c.descripcion,
        metricas: Object.fromEntries(
          Object.entries(c.metricas).map(([m, v]) => [
            m,
            { nombre: v.nombre, descripcion: v.descripcion, formula: v.formula, formato: v.formato, sumable: sumable(v.sql) },
          ]),
        ),
        dimensiones: Object.fromEntries(
          Object.entries(c.dimensiones).map(([d, v]) => [d, { nombre: v.nombre, tiempo: Boolean(v.tiempo), etiquetas: v.etiquetas ?? null }]),
        ),
      },
    ]),
  );
}

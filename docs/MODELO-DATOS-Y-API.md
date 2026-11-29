# Konpify: modelo de datos y API (propuesta, sin código)

> Estado: **propuesta para tu visto bueno**. No se ha escrito código ni tocado ninguna base de datos.
> Fuentes: `especificacion-admin-shopify.md` (interfaz), `KONPIFY-CONTEXTO.md` (alcance y arquitectura) y el extracto del esquema de la Admin API en `referencia/shopify-admin-api-esquema-2026-10.md`.
> Hipótesis de partida: construir **desde cero** (paso 1 de tu lista, sin confirmar). Ver decisiones abiertas al final.
> Marcas: **[VERIFICAR]** = no sale del esquema, hay que comprobarlo al implementar. **[DECIDIR]** = necesito tu respuesta.

---

## 1. Cómo cubro los huecos de la especificación

| Hueco (sección 5 del contexto) | Cómo se cubre | Fiabilidad |
|---|---|---|
| Detalle de pedido y cronología | Tipos `Order`, `LineItem`, `OrderTransaction`, `Fulfillment`, `Refund` y `Event`. La cronología es una tabla genérica `events` (como la interfaz `Event` de Shopify). **Los nombres de los sucesos son de diseño propio**: la API no los enumera | Campos: verificado. Sucesos: diseño propio |
| Detalle de cliente | Tipo `Customer` completo: contacto, estados de marketing, direcciones, cifras, cronología | Verificado |
| Números del dashboard y selector de fechas | Se definen aquí las 5 métricas con su fórmula (apartado 6). Ventas, pedidos y artículos salen de los pedidos. **Sesiones y tasa de conversión necesitan que la tienda envíe eventos**: Shopify las mide con su propio rastreo, y tú no lo tienes | Diseño propio |
| Condiciones de colecciones automáticas | Verificadas las 15 columnas y las 10 relaciones. **La matriz «qué relación admite cada columna» no está en el esquema** (apartado 3.4) | Columnas y relaciones: verificado. Matriz: [VERIFICAR] |
| Acciones masivas | No visibles en la especificación. Propuesta propia (apartado 5.6) | Diseño propio |
| Estados de pago, preparación y producto | Salen de enumeraciones reales (tabla del apartado 3.3) | Verificado |

---

## 2. Decisiones de diseño que condicionan todo lo demás

1. **Un solo Supabase, varias tiendas (multi-tenant).** Cada fila lleva `store_id` y la seguridad es RLS por pertenencia a la tienda. Una base por tienda multiplicaría migraciones y costes sin beneficio para un proyecto académico.
2. **El dinero se guarda en enteros** (céntimos) más el código de moneda. Nunca `float`. Shopify duplica cada importe en dos monedas (`MoneyBag`); aquí **una moneda por pedido** y punto.
3. **El pedido es una foto inmutable.** Las líneas copian título, SKU, precio e imagen; las direcciones del pedido se copian como `jsonb`. Si luego borras un producto o el cliente cambia de dirección, el pedido no se altera. (Así lo hace Shopify: `LineItem.product` y `.variant` son anulables.)
4. **La aritmética vive en Postgres**, no en TypeScript: totales del dashboard, contadores del cliente y numeración de pedidos van en funciones SQL (igual que haces en el panel de socios). Se pueden probar sin escribir una fila.
5. **El precio lo calcula siempre el servidor.** La tienda manda `variant_id` y cantidad; Konpify lee el precio de su base de datos. Nunca se acepta un importe del navegador.
6. **Se omite a propósito** (ver apartado 8): canales de venta, mercados y multimoneda, traducciones, motor de descuentos, devoluciones, órdenes de cumplimiento, B2B, suscripciones y tarjetas regalo.

---

## 3. Modelo de datos

Convenciones: `id` uuid; `store_id` en toda tabla de negocio; `created_at` y `updated_at` en todas; `handle` único **por tienda**; etiquetas como `text[]`; identificadores «namespace.key» en minúsculas.

### 3.1 Plataforma: tiendas, acceso, claves y secretos

| Tabla | Columnas clave | Notas |
|---|---|---|
| `stores` | `name`, `slug`, `currency` (EUR por defecto), `locale`, `timezone`, `order_prefix` («#»), `next_order_number` (1001), `taxes_included`, `allowed_origins text[]`, `public_domain` (solo informativo) | Una fila por tienda externa conectada. **Sin dominios ni temas** (fuera de alcance) |
| `store_members` | `store_id`, `user_id` (Supabase Auth), `role` (`owner`/`staff`) | Base de las políticas RLS |
| `api_keys` | `store_id`, `kind` (`read`/`server`), `name`, `prefix` (8 caracteres visibles), `key_hash` (SHA-256), `scopes text[]`, `last_used_at`, `revoked_at` | La clave completa **se muestra una sola vez** al crearla. Ver apartado 4.1 |
| `payment_providers` | `store_id`, `provider` (`stripe`), `mode` (`test`/`live`), `secret_key_enc`, `webhook_secret_enc`, `publishable_key`, `key_last4`, `status` | Secretos **cifrados en el servidor** (AES-256-GCM, clave maestra solo en variables de entorno). El panel nunca devuelve el secreto: enseña `••••1234` |
| `webhook_endpoints` | `store_id`, `url`, `secret_enc`, `topics text[]`, `active` | A donde Konpify avisa a la tienda (revalidar caché) |
| `webhook_deliveries` | `endpoint_id`, `topic`, `payload jsonb`, `status`, `attempts`, `next_attempt_at`, `last_error` | Cola de salida con reintentos |
| `stripe_events` | `event_id` (único), `store_id`, `type`, `processed_at` | Idempotencia: un evento de Stripe se procesa una sola vez |
| `audit_log` | `store_id`, `actor_id`, `action`, `resource`, `resource_id`, `diff jsonb` | Quién cambió qué en el panel (claves, pagos, borrados) |

### 3.2 Catálogo

| Tabla | Columnas clave | Notas |
|---|---|---|
| `products` | `title`, `handle`, `description_html`, `status`, `vendor`, `product_type`, `category_id`, `tags`, `seo_title`, `seo_description`, `published_at`, `tracks_inventory` (por defecto activo, ver 3.2.1) | `status`: `active`, `draft`, `archived`, `unlisted` (los cuatro existen en la API; en la interfaz solo vimos «Activo»). La tienda **solo recibe `active`** (y `unlisted` solo por `handle`, sin aparecer en listados) |
| `product_categories` | `parent_id`, `name`, `path` | Árbol propio y pequeño. La taxonomía de Shopify es enorme y es de ellos [DECIDIR si importarla] |
| `product_options` | `product_id`, `name`, `position` | Ej. «Talla» |
| `product_option_values` | `option_id`, `name`, `position` | Ej. «M» |
| `product_variants` | `product_id`, `title`, `sku`, `barcode`, `price`, `compare_at_price`, `unit_cost`, `taxable`, `requires_shipping`, `weight_grams`, `inventory_policy` (`deny`/`continue`), `position`, `media_id` | Todo producto tiene **al menos una variante** («Default Title»), como en Shopify. Así precio, SKU e inventario viven siempre en el mismo sitio |
| `variant_option_values` | `variant_id`, `option_value_id` | Qué combinación es cada variante |
| `media` | `kind` (`image`/`video`/`model_3d`/`external_video`), `storage_path`, `url`, `alt`, `width`, `height`, `mime`, `size_bytes` | En Supabase Storage |
| `product_media` | `product_id`, `media_id`, `position` | La de posición 0 es la principal |
| `inventory_locations` | `name`, `address jsonb`, `active` | Empieza con una sola («Principal») |
| `inventory_levels` | `variant_id`, `location_id`, `available` | `unique(variant_id, location_id)` |
| `inventory_adjustments` | `variant_id`, `location_id`, `delta`, `reason` (`manual`, `order`, `refund_restock`, `correction`), `order_id` | Registro que explica cada cambio de existencias |
| `collections` | `title`, `handle`, `description_html`, `image_media_id`, `kind` (`manual`/`smart`), `rules_disjunctive` (cualquiera/todas), `sort_order`, `seo_title`, `seo_description`, `published_at` | |
| `collection_rules` | `collection_id`, `column`, `relation`, `condition`, `metafield_definition_id` | Una fila por condición |
| `collection_products` | `collection_id`, `product_id`, `position`, `source` (`manual`/`rule`) | Una sola tabla de pertenencia: las colecciones automáticas se **materializan** aquí y se recalculan al cambiar un producto o una regla. Así la API de lectura es una consulta simple |

#### 3.2.1 Inventario

`tracks_inventory` va en el producto (como `Product.tracksInventory`). Si no se hace seguimiento, no se descuenta nada (la especificación lo muestra: «No se hace seguimiento del inventario»). Con seguimiento y política `deny`, el checkout rechaza lo que no hay. El descuento se hace al **confirmar el pago**, en la misma transacción que crea el pedido, con bloqueo de fila para evitar vender dos veces la última unidad.

### 3.3 Pedidos, pagos y cronología

**`orders`**

| Grupo | Columnas |
|---|---|
| Identidad | `number` (entero, único por tienda), `name` («#1001», calculado con el prefijo), `confirmation_number`, `checkout_session_id` |
| Cliente | `customer_id` (anulable), `email`, `phone`, `customer_locale`, `accepts_marketing` |
| Direcciones | `shipping_address jsonb`, `billing_address jsonb` (copias congeladas, con la forma de `MailingAddress`: nombre, apellido, empresa, dirección 1 y 2, ciudad, provincia, código postal, país, teléfono) |
| Importes (céntimos) | `currency`, `subtotal`, `total_discounts`, `total_shipping`, `total_tax`, `total`, `total_received`, `total_refunded`, `taxes_included` |
| Estado | `financial_status`, `fulfillment_status`, `cancelled_at`, `cancel_reason`, `closed_at`, `processed_at`, `test` |
| Datos de la tienda | `note`, `tags text[]`, **`custom_attributes jsonb`** (cualquier campo extra del checkout: instrucciones de entrega, aceptación de condiciones, etc.), `discount_codes text[]`, `source_name` (`web`, `draft`, `admin`) |
| Origen | `landing_site`, `referring_site`, `utm jsonb` (para «de dónde vino el pedido») |
| Impuestos | `tax_lines jsonb` |

| Enumeración | Valores (verificados en la API) |
|---|---|
| `financial_status` | `pending`, `authorized`, `paid`, `partially_paid`, `partially_refunded`, `refunded`, `voided`, `expired` |
| `fulfillment_status` | **Reducido a** `unfulfilled`, `partially_fulfilled`, `fulfilled`, `restocked` (Shopify tiene 11; el resto depende de órdenes de cumplimiento que no se construyen) |
| `cancel_reason` | `customer`, `declined`, `fraud`, `inventory`, `other`, `staff` |
| `transaction.kind` | `authorization`, `capture`, `sale`, `refund`, `void` (se omiten `change`, `emv_authorization`, `suggested_refund`) |
| `transaction.status` | `pending`, `success`, `failure`, `error` |
| `product.status` | `active`, `draft`, `archived`, `unlisted` |
| `customer.state` | `enabled`, `disabled`, `invited`, `declined` |
| `marketing_state` | `not_subscribed`, `pending`, `subscribed`, `unsubscribed`, `invalid` |

**Tablas hijas del pedido**

| Tabla | Columnas clave |
|---|---|
| `order_line_items` | `order_id`, `product_id` y `variant_id` (**anulables, sin cascada de borrado**), `title`, `variant_title`, `sku`, `vendor`, `image_url`, `quantity`, `unit_price`, `total_discount`, `taxable`, `requires_shipping`, `properties jsonb` (personalizaciones de la línea), `fulfilled_quantity`, `refunded_quantity`, `tax_lines jsonb` |
| `order_shipping_lines` | `order_id`, `title`, `code`, `price`, `tax` |
| `order_transactions` | `order_id`, `kind`, `status`, `gateway` (`stripe`), `amount`, `currency`, `stripe_payment_intent_id`, `stripe_charge_id`, `error_code`, `parent_transaction_id`, `test`, `card_brand`, `card_last4`, `processed_at` |
| `fulfillments` | `order_id`, `status`, `tracking_company`, `tracking_number`, `tracking_url`, `shipped_at`, `delivered_at`, `notify_customer` |
| `fulfillment_line_items` | `fulfillment_id`, `order_line_item_id`, `quantity` |
| `refunds` | `order_id`, `note`, `restock` (bool), `amount`, `processed_at`, `staff_id`, `stripe_refund_id` |
| `refund_line_items` | `refund_id`, `order_line_item_id`, `quantity`, `restock_type` |

**`events` (cronología genérica, para pedido, cliente, producto, colección y pedido preliminar)**

| Columna | Valor |
|---|---|
| `subject_type`, `subject_id` | Qué recurso tiene esta línea en su cronología |
| `kind` | Código del suceso (lista de abajo) |
| `message` | Texto legible ya generado |
| `data jsonb` | Parámetros (importe, número de seguimiento, etiquetas añadidas…) |
| `author_type`, `author_id` | `staff`, `system`, `customer`, `stripe`, `api` |
| `is_comment` | `true` = comentario escrito por el personal (editable y borrable por su autor) |
| `critical` | Resalta la línea (fraude, disputa) |

Sucesos propuestos para el pedido (**diseño propio**): `order.placed`, `payment.authorized`, `payment.captured`, `payment.failed`, `order.fulfilled`, `fulfillment.updated`, `fulfillment.delivered`, `refund.created`, `order.cancelled`, `order.closed`, `order.reopened`, `order.note_changed`, `order.tags_changed`, `order.address_changed`, `email.sent`, `comment.added`, `inventory.adjusted`.

### 3.4 Colecciones: matriz de reglas propuesta **[VERIFICAR]**

| Columna de la regla | Relaciones que permito | Tipo de valor |
|---|---|---|
| `TITLE`, `TYPE`, `VENDOR`, `VARIANT_TITLE` | `EQUALS`, `NOT_EQUALS`, `STARTS_WITH`, `ENDS_WITH`, `CONTAINS`, `NOT_CONTAINS` | Texto |
| `TAG` | `EQUALS`, `NOT_EQUALS` | Texto (etiqueta exacta) |
| `VARIANT_PRICE`, `VARIANT_COMPARE_AT_PRICE`, `VARIANT_WEIGHT`, `VARIANT_INVENTORY` | `EQUALS`, `NOT_EQUALS`, `GREATER_THAN`, `LESS_THAN` (más `IS_SET`/`IS_NOT_SET` en precio de comparación) | Número |
| `IS_PRICE_REDUCED` | `IS_SET`, `IS_NOT_SET` | Sin valor |
| `PRODUCT_CATEGORY_ID`, `PRODUCT_CATEGORY_ID_WITH_DESCENDANTS`, `PRODUCT_TAXONOMY_NODE_ID` | `EQUALS` | Id de categoría (en Konpify, una sola columna `category` con la variante «con descendientes») |
| `PRODUCT_METAFIELD_DEFINITION`, `VARIANT_METAFIELD_DEFINITION` | Según el tipo del metacampo (texto → relaciones de texto; número → relaciones numéricas) | Solo metacampos marcados «usar como condición de colección» |

Es la parte con más riesgo de equivocarme: es mi lectura de cómo se comporta Shopify, no un dato del esquema. En la fase de construcción lo contrasto creando reglas inválidas contra el esquema de pruebas, y mientras tanto la validación de Konpify es **estricta** (rechaza lo que no esté en esta tabla).

### 3.5 Clientes

| Tabla | Columnas clave |
|---|---|
| `customers` | `first_name`, `last_name`, `email` (único por tienda, sin distinguir mayúsculas), `phone`, `locale`, `note`, `tags`, `state`, `verified_email`, `tax_exempt`, `tax_id` (número de IVA), `email_marketing_state`, `email_marketing_opt_in_level`, `email_marketing_updated_at`, `sms_marketing_state`, `whatsapp_marketing_state`, `default_address_id`, `data_sale_opt_out`, y las cifras: `orders_count`, `amount_spent`, `last_order_id`, `first_order_at`, `last_order_at` |
| `customer_addresses` | `customer_id`, `first_name`, `last_name`, `company`, `address1`, `address2`, `city`, `province`, `province_code`, `country_code`, `zip`, `phone` |

Las cifras (`orders_count`, `amount_spent`) se **recalculan en la misma transacción** que registra un pago o un reembolso, y existe una función de recálculo completo para repararlas. «Importe gastado» = cobrado − reembolsado.

Un cliente solo existe si ha dejado un email o teléfono. Compras sin cuenta: se crea o se actualiza el cliente por email al confirmar el pedido.

### 3.6 Metacampos y metaobjetos

| Tabla | Columnas clave | Notas |
|---|---|---|
| `metafield_definitions` | `owner_type`, `namespace`, `key`, `name`, `description`, `type`, `validations jsonb` (`[{name, value}]`), `pinned_position`, `use_as_collection_condition`, `storefront_access` (bool), `admin_filterable` (bool) | `unique(store_id, owner_type, namespace, key)`. Dueños en la primera versión: `PRODUCT`, `PRODUCTVARIANT`, `COLLECTION`, `CUSTOMER`, `ORDER` (de los 25 que existen) |
| `metafields` | `definition_id` (anulable), `owner_type`, `owner_id`, `namespace`, `key`, `type`, `value text` | `unique(owner_type, owner_id, namespace, key)`. **El valor siempre es texto serializado**, como en Shopify (un entero es `"42"`, una lista es JSON en texto). La validación por tipo la hace una sola librería en TypeScript, compartida por panel y API. El dueño es polimórfico (sin clave foránea): un disparador borra los metacampos al borrar su dueño |
| `metaobject_definitions` | `type` (único por tienda), `name`, `description`, `display_name_key`, `storefront_access`, `publishable` (bool), `renderable_seo` (bool) | Solo se implementan las capacidades `publishable` y `renderable`. `translatable`, `onlineStore` (publicar como página web) y `analyticsQueryable` **se omiten** |
| `metaobject_field_definitions` | `definition_id`, `key`, `name`, `description`, `type`, `required`, `validations jsonb`, `position` | |
| `metaobjects` | `definition_id`, `handle`, `status` (`active`/`draft`), `display_name` (calculado desde el campo `display_name_key`), `values jsonb` (`{clave: valor_texto}`) | Los campos van en `jsonb` con índice GIN: más simple que una tabla de campos y suficiente a esta escala. Las **referencias** (a producto, archivo u otro metaobjeto) no tienen clave foránea: se resuelven al leer, y un valor huérfano se devuelve como `null` |

Tipos de metacampo de la primera versión (los de uso real en una tienda; todos tienen versión `list.<tipo>`): `single_line_text_field`, `multi_line_text_field`, `rich_text_field`, `number_integer`, `number_decimal`, `boolean`, `date`, `date_time`, `color`, `url`, `json`, `rating`, `money`, `file_reference`, `product_reference`, `collection_reference`, `variant_reference`, `metaobject_reference`. Quedan fuera `dimension`, `volume`, `weight`, `link`, `id`, `company_reference`, `order_reference`, `page_reference`, `customer_reference`, `mixed_reference`.

**Cómo llegan a la tienda externa:** cada producto se sirve con `metafields` (solo los de definiciones con `storefront_access`), agrupados por `namespace` y con el **tipo incluido**, para que un componente genérico los pinte sin conocer los campos. Detalle en el apartado 4.2.

### 3.7 Pedidos preliminares (opcional, fase final)

`draft_orders` (`status`: `open`, `invoice_sent`, `completed`; `customer_id`, `email`, direcciones, `applied_discount jsonb`, `shipping_line jsonb`, totales, `invoice_url`, `completed_order_id`, `reserve_inventory_until`) y `draft_order_line_items`. Es lo que hay detrás de «Crear pedido» en el admin. **Lo dejo al final** porque no estaba en tu lista de alcance; solo se justifica si quieres replicar esa pantalla.

### 3.8 Pago, envío e impuestos: lo mínimo para que un cobro cuadre

Tu lista no menciona envío ni impuestos, pero **un checkout no puede cerrar un total sin ellos**. Propongo lo mínimo:

| Tabla | Columnas |
|---|---|
| `shipping_rates` | `store_id`, `name`, `price`, `country_codes text[]`, `min_subtotal`, `max_subtotal`, `active` |
| `tax_rates` | `store_id`, `country_code`, `name`, `rate` (por ejemplo, 21 % en España), `applies_to_shipping` |

Sin cálculo de IVA por categoría, sin OSS ni umbrales por país. Si el negocio real lo necesita, es una ampliación aparte.

### 3.9 Analítica del dashboard

| Tabla | Columnas |
|---|---|
| `storefront_sessions` | `store_id`, `session_id` (lo genera la tienda), `started_at`, `last_seen_at`, `landing_path`, `referrer`, `utm jsonb`, `device`, `country`, `reached_cart`, `reached_checkout`, `order_id` (si convirtió) |

**Aviso legal (RGPD y ePrivacy):** medir sesiones por cookie o identificador exige el consentimiento que gestione la tienda. Propuesta de mínimos: **no se guarda IP**, el `session_id` es aleatorio y rota a los 30 minutos de inactividad, y solo se envía el evento si la tienda tiene el consentimiento. La responsabilidad del aviso de cookies es de cada tienda, no de Konpify.

---

## 4. API

Cuatro superficies, con credenciales distintas.

### 4.1 Claves (refinamiento de lo que acordamos)

Acordamos dos tipos de clave: una de lectura para la tienda y una de administración que no sale del servidor. Propongo precisar así:

| Credencial | Dónde vive | Qué permite |
|---|---|---|
| **Clave de lectura** (`kp_read_…`) | Variable de entorno de la tienda. Puede usarse desde el navegador | Solo leer datos **publicados** y enviar eventos de sesión. Limitada por dominio (`allowed_origins`) y con límite de peticiones |
| **Clave de servidor** (`kp_srv_…`) | Variable de entorno del **servidor** de la tienda. Nunca en el navegador | Crear checkouts, consultar un pedido propio, crear o actualizar clientes. Con `scopes` |
| **Sesión del panel** (Supabase Auth) | Cookie del administrador | Todo lo demás (crear, editar y borrar). **No es una clave de API**: no sale del panel |

Por qué separo la de servidor de la de administración: lo que necesita el servidor de la tienda (cobrar) es muy poco comparado con administrar el catálogo. Una fuga de esa clave no debe permitir borrar productos. Todas se guardan como hash SHA-256, se muestran una vez, se pueden revocar y registran `last_used_at`.

### 4.2 API pública de lectura (`/api/storefront/v1`, clave de lectura)

| Método y ruta | Qué devuelve |
|---|---|
| `GET /shop` | Nombre, moneda, país, idioma, prefijo de pedido, si los precios incluyen impuestos |
| `GET /products` | Lista **solo de productos `active`**. Filtros: `collection`, `tag`, `vendor`, `type`, `q`, `price_min`, `price_max`, `available`. Orden y **paginación por cursor** |
| `GET /products/{handle}` | Producto completo: descripción, opciones, variantes (precio, precio de comparación, SKU, disponibilidad real), medios, SEO, colecciones y **metacampos** |
| `GET /collections` y `GET /collections/{handle}` | Colección con su imagen, SEO y orden |
| `GET /collections/{handle}/products` | Productos de la colección, en el orden de `sort_order` |
| `GET /metaobjects/{type}` y `GET /metaobjects/{type}/{handle}` | Entradas **activas** de una definición con acceso desde la tienda |
| `GET /orders/status/{token}` | Página de confirmación del pedido. El `token` es aleatorio y de un solo propósito; no lleva datos personales completos |
| `POST /events` | Evento de sesión (`session_start`, `cart_viewed`, `checkout_started`). Solo escritura de analítica |

**Forma del metacampo en la respuesta:**

```
"metafields": {
  "custom": {
    "subtitulo":   { "type": "single_line_text_field", "value": "…", "name": "Subtítulo" },
    "que_incluye": { "type": "list.single_line_text_field", "value": ["…","…"], "name": "Qué incluye" }
  }
}
```

El `value` ya viene **parseado según el tipo** (número, booleano, lista) y las referencias vienen **resueltas** (un `product_reference` trae handle, título y precio). El campo `name` permite pintar una etiqueta sin conocer la definición. Es lo que alimenta el componente genérico de la tienda.

**Caché:** respuestas con `ETag` y `Cache-Control: s-maxage=30, stale-while-revalidate`. La tienda puede revalidar con etiquetas (`product:{handle}`, `collection:{handle}`). El aviso inmediato lo da el webhook de salida (4.5).

### 4.3 API de servidor (`/api/v1`, clave de servidor)

| Método y ruta | Para qué |
|---|---|
| `POST /checkouts` | Crea una sesión de pago. Recibe `lines: [{variant_id, quantity, properties?}]`, `email`, direcciones, `custom_attributes`, `shipping_rate_id`, `success_url`, `cancel_url`. Konpify **recalcula todo**, comprueba existencias, crea la sesión de Stripe Checkout con las claves de esa tienda y devuelve `{checkout_id, url}`. Admite cabecera `Idempotency-Key` |
| `GET /checkouts/{id}` | Estado (`open`, `completed`, `expired`) |
| `GET /orders/{id}` | Un pedido **creado por esa tienda** |
| `PUT /customers` | Crear o actualizar un cliente por email |

**Importante: esto cambia una frase del contexto.** El contexto dice que «la tienda envía los pedidos a Konpify por API». Lo desaconsejo: si la tienda dice «este pedido está pagado», Konpify tendría que creerla. En su lugar, **la tienda no envía pedidos: pide un checkout, y el pedido nace de la confirmación de Stripe** (apartado 4.4). Es más seguro, y respeta tu regla de que el pedido se confirma con el webhook y no con la redirección del navegador.

### 4.4 Flujo de pago

1. La tienda llama `POST /checkouts` con la clave de servidor.
2. Konpify valida variantes, existencias y precios, calcula envío e IVA, guarda un `checkout_session` y crea la sesión de Stripe con **el id del checkout en `metadata`**.
3. El cliente paga en la página de Stripe y vuelve a `success_url`.
4. **Stripe llama al webhook** `POST /api/webhooks/stripe/{store_id}`. Se verifica la firma con el secreto de **esa tienda**, se registra el evento en `stripe_events` (si ya estaba, se ignora) y, en **una sola transacción**: se crea el pedido con su número, las líneas copiadas, la transacción, el descuento de existencias, el cliente (alta o actualización) y la primera línea de la cronología.
5. Konpify avisa a la tienda con el webhook de salida `orders/paid`.

La página de «gracias» de la tienda lee `GET /orders/status/{token}` y puede mostrar «procesando» unos segundos si el webhook aún no ha llegado.

Eventos de Stripe que se atienden: `checkout.session.completed`, `checkout.session.expired`, `payment_intent.payment_failed`, `charge.refunded` y `charge.dispute.created` (este último solo crea una línea crítica en la cronología; la gestión de disputas queda fuera).

**Reembolsos:** el botón del panel llama a Stripe con las claves de la tienda; el cambio de estado lo confirma después el webhook `charge.refunded`.

### 4.5 Webhooks de salida

Temas, con los nombres al estilo de Shopify para que sean familiares: `products/create|update|delete`, `collections/create|update|delete`, `metafield_definitions/update`, `metaobjects/create|update|delete`, `orders/create|paid|updated|cancelled|fulfilled`, `customers/create|update|delete`.

- Carga **mínima**: `{topic, id, handle?, store_id, occurred_at}`. La tienda vuelve a pedir los datos por la API; así no se filtran datos personales por el aviso.
- Firma `X-Konpify-Signature` (HMAC-SHA256 del cuerpo con marca de tiempo; la tienda rechaza avisos de más de 5 minutos).
- Reintentos con espera creciente (1 min, 5 min, 30 min, 2 h, 12 h) y se desactiva el endpoint tras 7 días de fallos.

### 4.6 Operaciones del panel (sesión de administrador)

No son API pública: en Next.js serán Server Actions o rutas internas. Las enumero porque definen el trabajo.

| Módulo | Operaciones |
|---|---|
| Inicio | `dashboard(rango, comparar_con)` → las 5 métricas (apartado 6) |
| Pedidos | Listar (búsqueda, filtros, vistas guardadas, exportar CSV); detalle; marcar como preparado (crea `fulfillment`); añadir seguimiento; reembolsar (total o por líneas, con o sin reponer existencias); cancelar; archivar/cerrar; editar nota y etiquetas; comentar en la cronología |
| Productos | CRUD con variantes, opciones, medios, inventario y metacampos; **borrar un producto no borra los pedidos que lo contienen**; duplicar; importar/exportar CSV |
| Colecciones | CRUD manual y automática; vista previa de qué productos entrarían con las reglas |
| Clientes | CRUD, direcciones, etiquetas, notas, cronología; **exportar y borrar los datos de un cliente (RGPD)** |
| Datos personalizados | CRUD de definiciones de metacampo y de metaobjeto; CRUD de entradas |
| Ajustes | Claves de API (crear, ver prefijo, revocar); credenciales de Stripe (guardar, probar, mostrar últimos 4); webhooks de salida; envío e impuestos; datos de la tienda |

### 4.7 Acciones masivas (diseño propio) **[DECIDIR si las quieres]**

| Lista | Acciones |
|---|---|
| Productos | Cambiar estado, añadir/quitar etiquetas, añadir a colección, borrar |
| Pedidos | Archivar, añadir/quitar etiquetas, marcar como preparados, exportar |
| Clientes | Añadir/quitar etiquetas, exportar, borrar |

---

## 5. Seguridad (resumen, como reglas de construcción)

- **RLS en todas las tablas** y políticas por `store_id` + pertenencia. Prueba SQL que verifica que un miembro de la tienda A no ve nada de la B.
- `SUPABASE_SERVICE_ROLE_KEY` **solo** en el servidor (webhooks, funciones de cola). Nunca en un componente `"use client"`.
- Secretos de Stripe cifrados con clave maestra en variables de entorno; el panel jamás los devuelve. Recomendación al usuario final: usar una **clave restringida de Stripe** (`rk_`) con permisos mínimos, no la secreta completa.
- Límite de peticiones por clave y por IP; CORS por tienda para la clave de lectura; validación de entrada con Zod en cada endpoint.
- Webhooks de Stripe: firma obligatoria, tolerancia de tiempo, idempotencia por `event.id`, y el **modo** (`test`/`live`) de cada evento comparado con el de la configuración de la tienda.
- Los registros no contienen datos personales completos ni secretos.
- **RGPD:** exportar y borrar los datos de un cliente, aviso de qué se guarda y retención definida. Los pedidos con obligación fiscal se **anonimizan** (se quita el nombre y la dirección, se conserva el importe) en lugar de borrarse.
- Pruebas: como en tus otros proyectos, **nada de datos de prueba contra la base de datos real**. Pruebas en SQL con `BEGIN … ROLLBACK` o con un proyecto de desarrollo aparte (ver decisión 6).

---

## 6. Métricas del dashboard: definiciones

| Métrica | Definición propuesta |
|---|---|
| Ventas totales | Suma de `total` de pedidos pagados, no cancelados, no de prueba, **menos** lo reembolsado, en el rango |
| Pedidos | Número de pedidos pagados, no cancelados, no de prueba, en el rango |
| Sesiones | Número de `storefront_sessions` con `started_at` en el rango |
| Tasa de conversión | Sesiones con pedido pagado ÷ sesiones. Sin sesiones, se muestra «—» en lugar de 0 % |
| Visitantes en vivo | Sesiones con `last_seen_at` en los últimos 5 minutos (con Supabase Realtime) |

Todas son funciones SQL con zona horaria de la tienda; el selector de fechas pasa un rango y, opcionalmente, el periodo anterior para comparar. Hoy no hay datos en el admin de referencia, así que **las comparaciones y el selector de fechas son diseño propio**.

---

## 7. Plan de construcción por bloques (para tu aprobación)

Cada bloque termina con pruebas y **te pide confirmación antes de seguir**.

| Bloque | Contenido | Lo que queda funcionando |
|---|---|---|
| 0 | Proyecto, tema visual negro/rojo/blanco, logo recortado, autenticación | Inicio de sesión y esqueleto del panel |
| 1 | Plataforma: tiendas, miembros, claves de API, RLS y pruebas de aislamiento | Crear una tienda y generar claves |
| 2 | Productos, variantes, medios, inventario y colecciones (manuales y automáticas) | Gestionar el catálogo |
| 3 | Metacampos y metaobjetos, con su aparición en el editor de producto | Datos personalizados |
| 4 | API pública de lectura, caché, webhooks de salida y tienda de ejemplo mínima | Una tienda externa que lee el catálogo y sus metacampos |
| 5 | Clientes, envío e impuestos mínimos | Lista y ficha de cliente |
| 6 | Checkout con Stripe, webhook y creación de pedidos | Cobrar y que el pedido aparezca |
| 7 | Pedidos: lista, detalle, cronología, preparar, reembolsar, cancelar | Gestión completa del pedido |
| 8 | Dashboard y analítica de sesiones | Las 5 métricas |
| 9 (opcional) | Pedidos preliminares, acciones masivas, exportaciones, RGPD | Extras |

Cambio respecto a tu orden sugerido: **adelanto la API de lectura y la tienda de ejemplo (bloque 4) antes de pedidos y Stripe**, para validar pronto la parte más arriesgada de la arquitectura (que la tienda refleje el panel). Stripe y pedidos son un bloque mayor y conviene hacerlo con el catálogo ya probado.

---

## 8. Qué dejamos fuera, y por qué

| Fuera | Motivo |
|---|---|
| Canales de venta y publicaciones (`Publication`) | La spec muestra «3 canales», pero para Konpify cada tienda es un único canal. La publicación es `status` + `published_at` |
| Mercados y multimoneda | Una moneda por tienda y por pedido. Es la simplificación que más trabajo ahorra |
| Traducciones | Cada tienda ya trae su idioma |
| Motor de descuentos | No está en el alcance. Los pedidos guardan un descuento como dato, pero no hay códigos ni reglas |
| Devoluciones (`Return`) y órdenes de cumplimiento | Reembolsos y preparación directos, sin el circuito de logística de Shopify |
| B2B, suscripciones, tarjetas regalo, POS | Fuera de alcance, como indicaste |

---

## 9. Decisiones abiertas

| # | Decisión | Mi recomendación |
|---|---|---|
| 1 | **Desde cero o Medusa** | **Desde cero**. Medusa trae pedidos, productos y Stripe, pero no te da metacampos y metaobjetos tipados al estilo Shopify (que es justo el objetivo académico y el centro de Konpify), y te obligaría a adaptar el panel a su modelo. Con un alcance tan acotado, aprender el modelo vale más que ahorrar tiempo |
| 2 | **Quién crea el pedido** | El checkout lo crea Konpify y el pedido nace del webhook de Stripe (apartado 4.4). Cambia la frase del contexto «la tienda envía los pedidos» |
| 3 | **Tipos de clave** | Lectura + servidor (apartado 4.1), con la sesión del panel como tercera vía |
| 4 | **Una cuenta de Stripe por tienda** (claves pegadas en cada tienda), no una cuenta global | Por tienda. Es lo que describiste |
| 5 | **Pedidos preliminares y acciones masivas** | Déjalos para el bloque 9; no estaban en tu lista |
| 6 | **Proyecto de Supabase de desarrollo aparte** | Sí, desde el principio. Ya te pasó con otros proyectos que mezclar desarrollo y producción acaba mal. Recuerda el límite de proyectos activos en el plan gratuito |
| 7 | **Taxonomía de categorías** | Árbol propio y pequeño en lugar de importar la de Shopify |
| 8 | **Medición de sesiones** | Solo con consentimiento y sin IP (apartado 3.9). Si no quieres el aviso legal, se quita y la tasa de conversión no se muestra |

---

## 10. Límites de esta propuesta

- Solo se consultó el **esquema** de la Admin API. No se leyó ningún dato de ninguna tienda.
- Lo que no sale del esquema está marcado como **[VERIFICAR]** o como diseño propio: la matriz de reglas de colecciones, los nombres de los sucesos de la cronología, las definiciones de las métricas y las acciones masivas.
- El detalle visual del pedido y del cliente (maquetación) **no se puede deducir del esquema**. Para esas pantallas, o se hace una pasada con la extensión sobre una tienda de desarrollo con datos de prueba, o se diseñan desde el modelo y se ajustan contigo.
- Esto es un diseño de referencia: ninguna cifra, política ni texto legal es asesoramiento. El aviso de cookies, la retención y el RGPD conviene revisarlos con un profesional antes de un uso real.
- Proyecto académico: no se copia código, textos ni marca de Shopify.

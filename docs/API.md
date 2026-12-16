# API pública de Konpify (v1)

Para tiendas hechas con código que leen el catálogo de Konpify. Ejemplo completo: `~/Proyectos-locales/konpify-tienda-ejemplo`.

## Autenticación

- Cabecera `Authorization: Bearer <clave>` (o `X-Konpify-Key: <clave>`).
- **Clave de lectura** (`kp_read_…`): catálogo publicado y metaobjetos. Se crea en **Configuración › Claves de API**. Guárdala en una variable de entorno (`KONPIFY_CLAVE_LECTURA`), nunca en el código.
- **Clave de visitas** (`kp_pub_…`): solo `events:write` (`POST /events`). Es la **única que puede ir en el código del navegador**: no lee ni cambia nada de la tienda, y el servidor la rechaza (`403 origen_no_permitido`) si la petición no trae una cabecera `Origin` que esté en los orígenes permitidos de la tienda (Configuración › General). Límite: 3.000 peticiones por minuto (la comparten todos los visitantes).
- **Clave de servidor** (`kp_srv_…`): checkouts y pedidos. Solo en el servidor de la tienda. Alcances: `checkouts:write`, `orders:read`, `orders:write` y `customers:write`. Las claves de servidor creadas antes del 7-12-2026 no tienen `orders:write`: para crear pedidos contra entrega, crea una clave nueva.
- Konpify guarda solo el SHA-256 de la clave. Si se pierde, se revoca y se crea otra.
- Límite: 600 peticiones por minuto y clave (en memoria por instancia; en producción con varias instancias hará falta un almacén compartido).

Errores: `{ "error": { "codigo": "...", "mensaje": "..." } }` con 400, 401 (`clave_requerida`, `clave_no_valida`), 403 (`sin_permiso`), 404 (`no_encontrado`), 429 o 500.

## Qué ve la API (lo decide la base de datos, no el código)

Cada petición consulta con el rol `anon` y la tienda de la clave en los claims; las políticas RLS `*_api` solo dejan ver:

- productos **activos** (y los **ocultos**, solo pidiéndolos por handle);
- variantes sin el coste por artículo;
- colecciones publicadas;
- metacampos y metaobjetos cuya definición tiene «Acceso desde la tienda»;
- entradas de metaobjeto **activas**.

Probado en `tests/db/api-publica.test.mts`.

## Caché

Cada respuesta lleva `ETag`. Con `If-None-Match` devuelve **304** sin cuerpo. `Cache-Control: private, no-cache`: la respuesta depende de la clave y no se guarda en cachés compartidas. La tienda cachea en su servidor y se refresca con los webhooks.

## Endpoints (`/api/storefront/v1`)

| Método y ruta | Devuelve |
|---|---|
| `GET /shop` | `{ shop: { name, slug, currency, locale, timezone, taxes_included } }` |
| `GET /products` | `{ products: Producto[], page_info: { has_next_page, next_cursor } }`. Filtros: `collection` (handle), `tag`, `vendor`, `type`, `q`; `limit` (1-100, 24 por defecto); `cursor` |
| `GET /products/{handle}` | `{ product: Producto }` |
| `GET /collections` | `{ collections: [{ id, handle, title, description_html, image, seo, products_count, metafields }] }` |
| `GET /collections/{handle}` | `{ collection, products: Producto[], page_info: { page, per_page, total, has_next_page } }` en el orden elegido en el panel; `limit`, `page` |
| `GET /metaobjects/{type}` | `{ type, name, entries: [{ handle, display_name, updated_at, fields }] }` |
| `GET /metaobjects/{type}/{handle}` | `{ type, name, entry }` |
| `POST /events` | Analítica de sesiones (ver abajo). `202 { estado: "registrado" }` o `409 { estado: "sesion_expirada" }` |
| `POST /cart` | Totales del carrito con descuentos, impuestos y tarifas de envío (ver abajo). `200 { cart }` |
| `POST /checkouts` | **Clave de servidor** (`checkouts:write`). Crea el pago en Stripe (ver abajo). `201 { checkout: { id, status, url, expires_at, currency, total_cents, discount_cents, discount_codes } }` |
| `GET /checkouts/{id}` | **Clave de servidor**. Estado del checkout y, si ya se pagó, su pedido: `{ checkout: { id, status, total_cents, amount_paid_cents, order } }` |
| `GET /orders/{id}` | **Clave de servidor** (`orders:read`). Seguimiento del pedido (ver abajo): `{ order: { id, number, name, created_at, currency, phone, shipping_address, shipping_title, subtotal_cents, discount_cents, shipping_cents, tax_cents, total_cents, financial_status, payment_method, fulfillment_status, cancelled, delivery_status, delivery_times, custom_attributes, line_items } }` |
| `POST /orders` | **Clave de servidor** (`orders:write`). Pedido contra entrega, en efectivo al recibirlo (ver abajo). `201 { order: { id, number, name, financial_status, payment_method, total_cents, … } }` |

### `POST /events` (analítica de sesiones)

Con la **clave de visitas** (`kp_pub_…`) desde el navegador del visitante, o con la clave de lectura desde el servidor de la tienda (las dos tienen `events:write`). Desde el navegador la ubicación es la del visitante; reenviado por un servidor, la del servidor. **Llámalo solo si el visitante ha aceptado la medición**: la responsabilidad del aviso de cookies es de la tienda. Konpify no guarda la IP ni un identificador de visitante.

```json
{
  "consent": true,
  "session_id": "uuid v4 aleatorio",
  "type": "page_view | product_viewed | cart_updated | cart_viewed | checkout_started",
  "path": "/productos/camiseta",
  "referrer": "https://www.instagram.com/…",
  "utm": { "source": "ig", "medium": "social", "campaign": "verano" },
  "device": "mobile | tablet | desktop | other",
  "cart_items": 2
}
```

| `type` | Cuándo | Efecto |
|---|---|---|
| `page_view` | Cada página vista | +1 página |
| `product_viewed` | En la ficha de un producto (en lugar de `page_view`) | +1 página y +1 vista de producto |
| `cart_updated` | Al cambiar el carrito. **Obligatorio `cart_items`** (artículos que quedan, 0 si se vacía) | Cuenta como carrito activo si hay artículos |
| `cart_viewed` | Al abrir el carrito | Llegó al carrito |
| `checkout_started` | Al entrar en el pago | Cuenta como «En el pago» |

- `session_id` lo genera la tienda (`crypto.randomUUID()`), lo guarda en `sessionStorage` y lo **rota tras 30 minutos sin actividad**. Si Konpify responde `409`, genera otro y reenvía.
- De `path` se descarta la consulta y el fragmento; de `referrer` solo se guarda el dominio; de `utm`, solo `source`, `medium` y `campaign`.
- Con el primer evento, Konpify clasifica la **fuente** (directo, buscador, redes, email, referente, de pago; las UTM mandan sobre el referente) y el **tipo de página de destino** (inicio, producto, colección, búsqueda, carrito, página). Visitar la tienda desde su propio dominio cuenta como directo.
- **Ubicación aproximada**: país, región, ciudad y coordenadas redondeadas a 1 decimal (~10 km), leídas de las cabeceras de geolocalización del alojamiento de Konpify en esa petición. La IP no se lee ni se guarda. Por eso la ubicación solo es la del visitante si el navegador llama a Konpify directamente; si la tienda reenvía los eventos desde su servidor (como la tienda de ejemplo), sale la del servidor o «Desconocida».
- Sin `consent: true` responde `422` y no guarda nada. Cuerpo máximo: 4 KB, `Content-Type: application/json`.
- El checkout de Stripe (bloque 6) enlazará la sesión con su pedido para la tasa de conversión.
- Las sesiones se purgan a los 14 meses (`privado.purgar_sesiones()`, pendiente de programar al desplegar).

### `POST /cart` (carrito con descuentos)

Calcula el carrito con **la misma función que crea los pedidos**. No escribe nada ni reserva existencias. La tienda lo llama cuando cambia el carrito, el país o la tarifa, o cuando el cliente escribe un código. Clave de lectura (`catalog:read`). Cuerpo máximo: 32 KB.

```json
{
  "lines": [{ "variant_id": "uuid", "quantity": 2 }],
  "country": "ES",
  "shipping_rate_id": "uuid o null",
  "discount_codes": ["VERANO20"]
}
```

Respuesta `{ cart }`, con importes en céntimos:

| Campo | Qué es |
|---|---|
| `lines[]` | Producto, variante, precio, `discount_cents` de la línea y `available_for_sale` (sin cifras de existencias) |
| `subtotal_cents` | Antes de descuentos |
| `discount_cents` | Suma de descuentos; desglosada en `product_discount_cents`, `order_discount_cents` y `shipping_discount_cents` |
| `discount_applications[]` | Cada descuento aplicado: `source` (`code` o `automatic`), `code`, `title` (lo que ve el cliente), `class` (`product`, `order`, `shipping`), `amount_cents` y el reparto por línea |
| `discount_codes` | Códigos aceptados |
| `discount_codes_rejected[]` | `{ code, reason }`: no existe, caducado, sin usos, no combina, no llega al mínimo… El motivo está en español, listo para enseñarlo |
| `discount_codes_pending[]` | Códigos para ciertos clientes o de un uso por cliente: no se pueden comprobar sin saber quién compra y **se comprueban al pagar** |
| `shipping_rates[]` | Tarifas para `country` y el subtotal: `{ id, title, price_cents }`. Pasa una como `shipping_rate_id` |
| `shipping_cents`, `tax_cents`, `tax_lines`, `total_cents` | Totales finales (los impuestos, sobre los importes ya rebajados) |
| `warning` | Aviso si falta algo para poder pagar (p. ej. «Elige una tarifa de envío.») |

- Los descuentos **automáticos** se aplican solos, sin código.
- Las reglas son las del panel: como máximo un descuento de producto por línea (gana el mayor), los de pedido sobre el subtotal ya rebajado, un solo descuento de envío y combinaciones solo si los dos descuentos lo permiten.
- Solo acepta variantes de productos **activos u ocultos**. Si no, `404 no_encontrado`. Si los datos no son válidos, `422 datos_no_validos`.
- El precio final siempre lo recalcula Konpify al crear el pedido: el carrito es una vista previa y no garantiza el precio.
- `POST /checkouts` acepta el mismo `discount_codes`. El pedido se crea con los descuentos, los usos se cuentan en ese momento y los códigos pendientes se comprueban con el email del cliente.

### `POST /checkouts` (cobrar con Stripe)

Solo desde el servidor de la tienda, con una **clave de servidor** (`kp_srv_…`): el navegador nunca la ve. Cada tienda cobra en **su** cuenta de Stripe, conectada en Configuración › Pagos.

```json
{
  "lines": [{ "variant_id": "…", "quantity": 1 }],
  "email": "cliente@ejemplo.com",
  "country": "ES",
  "shipping_rate_id": "…",
  "discount_codes": ["VERANO20"],
  "note": "",
  "custom_attributes": [{ "key": "regalo", "value": "sí" }],
  "session_id": "… (el de POST /events, opcional)",
  "customer": { "name": "Lucía Pérez", "phone": "+34 600 111 222", "email": "opcional@ejemplo.com" },
  "shipping_address": {
    "name": "Lucía Pérez", "address1": "Calle Feria 10", "address2": "2.º B",
    "zip": "41003", "city": "Sevilla", "province": "Sevilla", "country": "ES", "phone": "+34 600 111 222"
  },
  "success_url": "https://mitienda.com/gracias?checkout={CHECKOUT_ID}",
  "cancel_url": "https://mitienda.com/carrito"
}
```

- Cabecera `Idempotency-Key` recomendada: si se repite, devuelve el mismo checkout.
- `customer` y `shipping_address` son opcionales y tienen la misma forma que en `POST /orders`. Si la tienda ya pidió la dirección, la manda en `shipping_address`: **Stripe no la vuelve a pedir** (el envío aparece como una línea más del pago) y el pedido se crea con esa dirección. Sin `shipping_address`, Stripe la pide como antes. El país sale de `shipping_address.country` (o de `country`).
- El nombre y el teléfono de `customer` se guardan en el pedido y en el cliente. A un cliente que ya existe solo se le rellenan los datos que le falten. `customer.email` se usa si no mandas `email`, y rellena el email de la página de pago.
- `{CHECKOUT_ID}` se sustituye en las dos URL. Tienen que ser `https` (o `localhost`) y de un origen permitido de la tienda.
- Konpify calcula el total con la misma función que crea el pedido (precios, descuentos, envío e impuestos) y crea la sesión de Stripe Checkout con ese importe exacto. La tienda redirige al cliente a `checkout.url` (caduca a los 31 minutos).
- **Códigos promocionales de Stripe:** si el carrito no lleva descuento de artículos de Konpify, la página de pago muestra «Añadir código de promoción» (códigos creados en el panel de Stripe de la tienda). El pedido se crea con ese descuento (`discount_codes` incluye el código) y su total cuadra con lo cobrado; `GET /checkouts/{id}` devuelve en `total_cents` lo que se cobró. Con un descuento de Konpify (p. ej. un código o uno automático) Stripe no enseña el campo.
- Errores: `409 pagos_no_configurados` (la tienda no ha conectado Stripe), `422` con `discount_codes_rejected` si un código no vale, `422 envio_requerido` si falta la tarifa, `422 total_cero`, `404 no_encontrado` si un producto no está a la venta y `502` si Stripe falla.

**El pedido nace del pago, no de la tienda.** Cuando Stripe confirma el cobro (webhook `checkout.session.completed`, o al consultar `GET /checkouts/{id}` al volver el cliente, o con la tarea diaria), Konpify crea el pedido como pagado, crea o reutiliza el cliente (por email y, si no, por teléfono), guarda la dirección de envío (la de la tienda o la que recogió Stripe) y avisa con `orders/create` y `orders/paid`. Es idempotente: llegue por donde llegue, hay un solo pedido.

- Si lo cobrado no coincide con el total del pedido, el pedido se crea igual con un aviso crítico en su cronología.
- Si el pedido no se puede crear (p. ej. se agotó un producto mientras el cliente pagaba), el checkout queda **«Pagado sin pedido»** en Configuración › Pagos para crearlo a mano o reembolsarlo.
- Los checkouts de una clave de prueba (`_test_`) crean pedidos de prueba: no cuentan los usos de los descuentos.

### `POST /orders` (contra entrega, en efectivo)

Para tiendas que cobran al entregar. Solo desde el servidor de la tienda, con una **clave de servidor** que tenga `orders:write`. No pasa por Stripe: el pedido se crea al momento, **pendiente de pago**, con el método «Contra entrega · efectivo».

```json
{
  "payment_method": "cash_on_delivery",
  "lines": [{ "variant_id": "…", "quantity": 1 }],
  "shipping_rate_id": "…",
  "discount_codes": ["DOSVASOS5"],
  "note": "Timbre 2B",
  "custom_attributes": [{ "key": "nombre_vaso", "value": "Lucía" }],
  "session_id": "… (el de POST /events, opcional)",
  "customer": { "name": "Lucía Pérez", "phone": "+34 600 111 222", "email": "opcional@ejemplo.com" },
  "shipping_address": {
    "name": "Lucía Pérez", "address1": "Calle Feria 10", "address2": "2.º B",
    "zip": "41003", "city": "Sevilla", "province": "Sevilla", "country": "ES", "phone": "+34 600 111 222"
  }
}
```

- Mismo cuerpo que `POST /checkouts` sin `success_url` ni `cancel_url`, más `payment_method`, `customer` y `shipping_address`. El país sale de `shipping_address.country` (o de `country` si no hay dirección).
- Los teléfonos se guardan en formato internacional. Sin prefijo, se añade el del país (España, Colombia y México) si la longitud cuadra; si no, `422`.
- Cabecera `Idempotency-Key` recomendada: si se repite, devuelve el mismo pedido con `200` en lugar de crear otro.
- El total se calcula con la misma función que `POST /cart` y `POST /checkouts`: precios, descuentos, envío e impuestos coinciden con lo que enseñó el carrito.
- El cliente se reutiliza por teléfono y, si no, por email; si no existe, se crea (sin consentimiento de marketing). Sus datos no se sobrescriben.
- Se descuentan las existencias, se avisa con el webhook `orders/create` y el panel suena como con cualquier pedido nuevo. Cuando el repartidor cobra, la tienda pulsa **Marcar como pagado** en el pedido (eso dispara `orders/paid`).
- Errores: `422 datos_no_validos` (cuerpo, teléfono o un producto sin existencias), `422 codigo_no_valido` si un código no vale, `422 envio_requerido` si el pedido necesita envío y falta `shipping_address` o `shipping_rate_id`, `422 total_cero`, `404 no_encontrado` si un producto no está a la venta y `403 sin_permiso` con una clave de lectura o una de servidor sin `orders:write`.

### Producto

```json
{
  "id": "uuid", "handle": "camiseta-basica", "title": "…", "description_html": "<p>…</p>",
  "vendor": "…", "product_type": "…", "tags": ["…"], "seo": { "title": "…", "description": null },
  "available": true,
  "price_range": { "min": { "amount": "19.99", "currency_code": "EUR" }, "max": { … } },
  "options": [{ "name": "Talla", "values": ["S", "M"] }],
  "variants": [{
    "id": "uuid", "title": "S", "sku": null, "barcode": null,
    "price": { "amount": "19.99", "currency_code": "EUR" }, "compare_at_price": { … } | null,
    "available": true, "quantity_available": 7,
    "requires_shipping": true, "taxable": true, "weight_grams": 0,
    "selected_options": [{ "name": "Talla", "value": "S" }], "image_id": null, "image": null, "metafields": {}
  }],
  "images": [{ "id": "uuid", "url": "https://…", "alt": "…" }],
  "collections": [{ "handle": "verano", "title": "Verano" }],
  "metafields": { "custom": { "material": { "type": "single_line_text_field", "name": "Material", "value": "Algodón" } } }
}
```

- `image_id` / `image` de una variante: la imagen propia de esa variante (una de `images`), o `null` si no tiene. `image` trae `{ id, url, alt }` para no tener que cruzar ids. Se asigna en el editor de producto o con «Variant Image URL» al importar el CSV.
- Importes como texto con dos decimales (`"19.99"`): nunca coma flotante.
- `quantity_available` es `null` si el producto no hace seguimiento de inventario.

### Metacampos

`metafields.<namespace>.<key> = { type, name, value }`, con `value` **ya interpretado**:

| Tipo | `value` |
|---|---|
| Texto, fecha, color, URL, archivo | texto |
| `number_integer`, `number_decimal` | número |
| `boolean` | `true` / `false` |
| `money` | `{ amount, currency_code }` |
| `rating` | `{ value, scale_min, scale_max }` |
| `json` | el objeto |
| `product_reference` | `{ handle, title, price_from }` |
| `collection_reference` | `{ handle, title }` |
| `variant_reference` | `{ id, title, product_handle }` |
| `metaobject_reference` | `{ type, handle, display_name }` |
| `list.*` | lista de lo anterior |

Una referencia a algo no publicado o borrado llega como `null` (o se omite de la lista). Con `type` y `name`, un componente genérico puede pintar cualquier campo nuevo sin tocar código (ver `src/components/metacampos.tsx` de la tienda de ejemplo).

## Webhooks de salida

Se configuran en **Configuración › Webhooks**: URL y temas. El secreto de firma (`kp_whsec_…`) se muestra una sola vez y Konpify lo guarda cifrado (AES-256-GCM).

- Temas: `products/create|update|delete`, `collections/…`, `metaobjects/…`, `metafield_definitions/…` y `orders/create|paid|fulfilled|cancelled`. Los cambios de variantes, precios y existencias llegan como `products/update`.
- Cuerpo mínimo, sin datos personales: `{ "topic", "id", "handle"?, "type"?, "name"? (pedidos: «#1001»), "store_id", "occurred_at" }`. La tienda vuelve a pedir los datos por la API.
- Cabeceras: `X-Konpify-Topic`, `X-Konpify-Timestamp` y `X-Konpify-Signature: t=<marca>,v1=<hex>`, donde `v1 = HMAC-SHA256(secreto, "<marca>.<cuerpo>")`.
- Verificación: recalcular el HMAC sobre el cuerpo **tal cual** y comparar en tiempo constante; rechazar si la marca tiene más de 5 minutos.
- Entrega: justo después de cada cambio del panel (`after()`). Los reintentos van a 1 min, 5 min, 30 min, 2 h y 12 h, y luego quedan como fallidos. Un endpoint que falla 7 días seguidos se desactiva.
- Reintentos programados: `POST /api/interno/webhooks` con `Authorization: Bearer <CRON_SECRET>`. En producción hay que llamarlo desde una tarea programada (pg_cron de Supabase o Vercel Cron): **pendiente de configurar al desplegar**.
- En producción solo se admite `https` y nada de direcciones internas.

## Seguimiento del pedido (`GET /orders/{id}`)

Para la página «Tu pedido» de la tienda. `delivery_status`: `null` (recibido), `preparing`, `ready`, `on_the_way` o `delivered`; `delivery_times` trae la hora de cada paso. Lo cambia la tienda desde el detalle del pedido (tarjeta **Entrega** o **Recogida**: un botón para el paso siguiente y otro para deshacer el último; función `public.cambiar_estado_entrega`). «Listo», «En camino» y «Entregado» preparan antes los artículos pendientes, y «Marcar como preparado» deja el pedido en «Listo». Un pedido sin dirección o con una tarifa cuyo nombre contiene «recog» se trata como recogida (sin «En camino»). No devuelve el email ni notas internas, comentarios o etiquetas. La tienda decide a quién enseñárselo: el id del pedido no debe bastar (Banana's firma el enlace).

## Reparto (`/api/v1/reparto`)

API de la app de repartidores. No es de la tienda online: vive fuera de `/api/storefront/v1` y tiene su propia clave.

### Quién llama

Cada petición lleva **dos** credenciales:

| Cabecera | Qué es | Para qué |
|---|---|---|
| `Authorization: Bearer kp_srv_…` | Clave del tipo **App de reparto** (Configuración › Claves de API). Solo tiene el alcance `reparto` | Dice de qué tienda es la app. Va en el servidor de la app, nunca en el navegador |
| `X-Courier-Token: <JWT>` | Token de sesión de Clerk del repartidor | Dice quién es. Konpify lo comprueba él mismo con el JWKS de la instancia de Clerk de la app |

Konpify valida del token la firma RS256, el emisor (`iss`), la caducidad (`exp`, `nbf`) y, si viene, el origen (`azp`). Emisor, URL del JWKS y orígenes autorizados se guardan por tienda en `store_delivery_settings` (`public.guardar_ajustes_reparto`). El JWKS se guarda en memoria una hora.

La plantilla del token de sesión de Clerk tiene que incluir `email` y `email_verified`: con eso se vincula la cuenta la primera vez. El email nunca se lee del cuerpo.

### Endpoints

| Método y ruta | Qué hace |
|---|---|
| `POST /vincular` | Primera entrada: si el email verificado coincide con un repartidor activo, guarda su cuenta. Devuelve lo mismo que `/yo` |
| `GET /yo` | `{ courier, store: { name, currency, timezone, ready_on, start } }` |
| `GET /entregas?estado=activas\|hoy` | `{ deliveries: [...] }`. `activas` = por aceptar o en marcha; `hoy` añade las cerradas hoy |
| `GET /entregas/{id}` | `{ delivery }` |
| `POST /entregas/{id}/aceptar` | `asignada` → `aceptada`. El pedido pasa a **Listo** (salvo ajuste «al recoger») y entra en la ruta abierta |
| `POST /entregas/{id}/recoger` | «Lo tengo en mano». Con el ajuste «al recoger», es lo que pasa el pedido a **Listo** |
| `POST /entregas/{id}/rechazar` | Cuerpo `{ motivo }`. Solo antes de salir. El pedido queda sin repartidor y salta un suceso crítico |
| `POST /entregas/{id}/llegar` | `en_camino` → `en_destino` |
| `POST /entregas/{id}/cobrar` | Cuerpo `{ metodo: "efectivo" \| "datafono", importe_cents? }`. Registra un cobro ya hecho en mano: el pedido queda **pagado**. El importe, si se manda, tiene que ser el total |
| `POST /entregas/{id}/entregar` | → `entregada`; el pedido pasa a **Entregado** |
| `POST /entregas/{id}/fallar` | Cuerpo `{ motivo }`. «No entregado»: el pedido sigue **En camino** y salta un suceso crítico |
| `GET /ruta` | `{ route }`: la ruta abierta con sus paradas pendientes en orden, o `null` |
| `PUT /ruta/orden` | Cuerpo `{ route_id, delivery_ids }` con **todas** las paradas pendientes en el orden nuevo |
| `POST /ruta/iniciar` | Cuerpo `{ route_id }`. Todas las aceptadas pasan a `en_camino` y sus pedidos a **En camino**. Se puede repetir si entran pedidos nuevos |

Todo lo que escribe (salvo `/vincular`) exige **`Idempotency-Key`**: la misma clave del mismo repartidor devuelve la respuesta guardada sin repetir nada.

### Qué datos salen y cuándo

Antes de aceptar, una entrega solo lleva: `id`, `status`, `order` (nombre y número), `area` (`zip`, `city`), `items_count`, `total_cents`, `payment` (si está pagado, cuánto hay que cobrar, «paga con» y cambio) y `times`.

Con la entrega **aceptada, en camino o en destino** (y hasta **2 horas** después de entregada o fallida) se añaden `customer` (`name`, `phone`), `address`, `note`, `custom_attributes` y `line_items`. El campo `details_visible` dice en cuál de los dos casos está. La regla está en `privado.reparto_entrega_json` y tiene su prueba.

### Errores

| Estado | `codigo` | Cuándo |
|---|---|---|
| 401 | `clave_requerida`, `clave_no_valida` | Falta la clave de la app o no vale |
| 401 | `sesion_requerida`, `sesion_no_valida` | Falta el token del repartidor, está caducado, mal firmado o es de otra app |
| 403 | `sin_permiso` | La clave no tiene el alcance `reparto` |
| 403 | `no_eres_repartidor` | La cuenta no es un repartidor activo de la tienda |
| 403 | `no_es_tu_entrega` | La entrega o la ruta es de otro repartidor |
| 409 | `transicion_no_valida` | Ese paso no toca ahora (entregar sin haber salido, aceptar una cancelada…) |
| 422 | `cobro_pendiente` | Entregar un pedido pendiente de pago sin registrar el cobro |
| 422 | `datos_no_validos`, `idempotencia_reutilizada` | Cuerpo incorrecto, o la misma `Idempotency-Key` para otra acción |
| 400 | `idempotencia_requerida` | Falta `Idempotency-Key` |
| 503 | `reparto_sin_configurar`, `clerk_no_disponible` | La tienda no tiene los datos de Clerk, o no se pudo leer el JWKS |

### Webhooks

Tres temas nuevos, con la firma de siempre: `deliveries/assigned`, `deliveries/unassigned` y `deliveries/updated`. Carga mínima, sin datos del cliente: `{ id, courier_id, status, topic, store_id, occurred_at }`. La app recibe el aviso y vuelve a pedir la entrega.

### Probarlo en local

```bash
node scripts/reparto/recorrido-local.mts --preparar   # una vez
node scripts/reparto/recorrido-local.mts              # con pnpm dev --port 3080 encendido
```

Crea la tienda `pruebas-reparto`, dos repartidores y tres pedidos, y recorre toda la API (41 comprobaciones). Los tokens los firma una clave de prueba guardada en `~/.config/konpify/`; Konpify acepta su parte pública (`KONPIFY_REPARTO_JWKS_PRUEBA`) solo fuera de producción.

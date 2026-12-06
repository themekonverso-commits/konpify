# Referencia: cómo funcionan los descuentos de Shopify

> Documento de referencia para replicar la **funcionalidad** de descuentos en Konpify.
> No se copia código, textos de interfaz ni marca de Shopify: se describe el modelo y el comportamiento con palabras propias.
> Fecha de consulta: 2026-12-06. Fuentes: esquema de la Admin GraphQL API (herramienta de esquema del MCP de Shopify, solo lectura) y documentación oficial (shopify.dev y help.shopify.com).
> No se ha creado ni modificado nada en ninguna tienda.

**Convenciones**

- `Tipo.campo` = dato sacado del esquema de la Admin GraphQL API (versión servida por el MCP el 2026-12-06).
- **[DOC]** + URL = afirmación sacada de la documentación.
- **[INFERIDO]** = deducción razonable a partir del esquema o la documentación, sin una frase que lo diga literalmente.
- **[NO DOCUMENTADO]** = no aparece en las fuentes consultadas. No se inventa.
- Las URL de ayuda usadas, abreviadas:
  - `H-COMB` = https://help.shopify.com/en/manual/discounts/combining-discounts/discount-combinations
  - `H-AMOUNT` = https://help.shopify.com/en/manual/discounts/discount-types/percentage-fixed-amount
  - `H-BXGY` = https://help.shopify.com/en/manual/discounts/discount-types/buy-x-get-y
  - `H-SHIP` = https://help.shopify.com/en/manual/discounts/discount-types/free-shipping
  - `H-MANAGE` = https://help.shopify.com/en/manual/discounts/managing-discount-codes
  - `H-CODES` = https://help.shopify.com/en/manual/discounts/discount-codes
  - `D-MODEL` = https://shopify.dev/docs/apps/build/discounts
  - `D-REF` = https://shopify.dev/docs/api/admin-graphql/latest/… (página del tipo o mutación citado)

---

## 1. Mapa general

Un descuento se define por **tres ejes independientes**:

| Eje | Valores | Fuente |
| --- | --- | --- |
| Método | **Código** (el cliente lo escribe) o **automático** (se aplica solo si se cumplen las condiciones) | `D-MODEL`; nombres de tipos `DiscountCode*` vs `DiscountAutomatic*` |
| Tipo | Importe (porcentaje o fijo) · Compra X llévate Y · Envío gratis · De app (Functions) | `H-AMOUNT`, `H-BXGY`, `H-SHIP`; tipos `*Basic`, `*Bxgy`, `*FreeShipping`, `*App` |
| Clase | `PRODUCT`, `ORDER`, `SHIPPING` | enum `DiscountClass` |

Combinaciones de método × tipo que existen en el esquema (mutaciones `discountCode*Create` y `discountAutomatic*Create`):

| | Código | Automático |
| --- | --- | --- |
| Importe (producto o pedido) | `DiscountCodeBasic` | `DiscountAutomaticBasic` |
| Compra X llévate Y | `DiscountCodeBxgy` | `DiscountAutomaticBxgy` |
| Envío gratis | `DiscountCodeFreeShipping` | `DiscountAutomaticFreeShipping` |
| App (Shopify Functions) | `DiscountCodeApp` | `DiscountAutomaticApp` |

Los descuentos de app solo se mencionan: los implementa una función externa que devuelve operaciones para una o varias clases (`D-MODEL`; Discount Function API). Máximo 25 funciones de descuento activas por tienda (Discount Function API, https://shopify.dev/docs/api/functions/latest/discount). **Fuera del alcance de Konpify.**

### 1.1 Clase de descuento

`DiscountClass` = `ORDER | PRODUCT | SHIPPING`. Cada descuento expone `discountClasses: [DiscountClass!]!` (lista; un descuento de app puede tener varias).

| Clase | Qué rebaja | Fuente |
| --- | --- | --- |
| `PRODUCT` | Líneas concretas (productos, variantes o colecciones elegidas) | `D-MODEL` |
| `ORDER` | El subtotal del pedido entero | `D-MODEL` |
| `SHIPPING` | Las tarifas de envío | `D-MODEL` |

- El tipo «Importe» puede ser **sobre productos** o **sobre el pedido** (`H-AMOUNT`: «Amount off products» / «Amount off orders»). En el esquema ambos son `DiscountCodeBasic`/`DiscountAutomaticBasic`; la diferencia está en `customerGets.items`: `AllDiscountItems` → clase `ORDER`; `DiscountProducts` o `DiscountCollections` → clase `PRODUCT`. **[INFERIDO]** del esquema (unión `DiscountItems` y campo `discountClasses`); ninguna frase lo dice literalmente.
- Compra X llévate Y es siempre `PRODUCT`; envío gratis es siempre `SHIPPING`. **[INFERIDO]**.
- El tipo y el método **no se pueden cambiar** después de crear el descuento (`H-COMB`, apartado de limitaciones).

---

## 2. Campos comunes a todos los descuentos nativos

| Campo (esquema) | Tipo | Significado | Nota |
| --- | --- | --- | --- |
| `title` | String! | Nombre interno; en los automáticos es lo que ve el cliente | En los de código, el cliente ve el código |
| `startsAt` | DateTime! | Inicio (obligatorio) | `H-AMOUNT`: la fecha de inicio es obligatoria; las fechas van en la zona horaria de la tienda |
| `endsAt` | DateTime | Fin (opcional) | Sin fin = no caduca (`H-AMOUNT`) |
| `status` | `DiscountStatus!` | `ACTIVE`, `SCHEDULED`, `EXPIRED` | Calculado, ver §8 |
| `combinesWith` | `DiscountCombinesWith!` | Con qué clases se combina | §6 |
| `context` | `DiscountContext!` | Quién puede usarlo | §4 |
| `minimumRequirement` | `DiscountMinimumRequirement` | Requisito mínimo (no existe en BXGY) | §3.4 |
| `asyncUsageCount` | Int! | Veces usado, actualizado de forma asíncrona | §7.4 |
| `tags` | [String!]! | Etiquetas para filtrar la lista | Hay errores `TOO_MANY_TAGS` e `INVALID_TAG_LENGTH` (`DiscountErrorCode`); límites concretos **[NO DOCUMENTADO]** |
| `summary` / `shortSummary` | String! | Resumen legible generado | Texto generado por Shopify; Konpify debe generar el suyo |
| `createdAt` / `updatedAt` | DateTime! | Sellos de tiempo | |
| `totalSales` | MoneyV2 | Ventas atribuidas al descuento (solo en los de código) | Cómo se calcula **[NO DOCUMENTADO]** |
| `recurringCycleLimit` | Int | Ciclos de suscripción en los que aplica; `0` = indefinido | Solo suscripciones. Konpify no las tiene |

Solo en los de **código** (`DiscountCode*`): `codes` (conexión `DiscountRedeemCode`), `codesCount`, `usageLimit`, `appliesOncePerCustomer`, `shareableUrls`.
Solo en BXGY: `customerBuys`, `usesPerOrderLimit`.
Solo en envío gratis: `destinationSelection`, `maximumShippingPrice`, `appliesOnSubscription`, `appliesOnOneTimePurchase`.

---

## 3. Tipos de descuento en detalle

### 3.1 Importe sobre productos o sobre el pedido (`DiscountCodeBasic` / `DiscountAutomaticBasic`)

Entrada (`DiscountCodeBasicInput`): `title`, `code`, `startsAt`, `endsAt`, `context`, `customerGets`, `minimumRequirement`, `combinesWith`, `usageLimit`, `appliesOncePerCustomer`, `recurringCycleLimit`, `tags`.

`customerGets` (`DiscountCustomerGetsInput`): `items` (qué se rebaja) y `value` (cuánto), más `appliesOnOneTimePurchase`/`appliesOnSubscription`.

**Valor** (`DiscountCustomerGetsValueInput`, se rellena uno):

| Opción | Campo | Regla | Fuente |
| --- | --- | --- | --- |
| Porcentaje | `percentage: Float` | Entre 0,00 y 1,00 (fracción, no 0-100) | descripción del campo en el esquema |
| Importe fijo | `discountAmount { amount: Decimal, appliesOnEachItem: Boolean }` | Ver abajo | `DiscountAmount.appliesOnEachItem` |
| Por cantidad | `discountOnQuantity` | Solo para BXGY | §3.2 |

**`appliesOnEachItem`** (`DiscountAmount.appliesOnEachItem`): si es verdadero, el importe se descuenta **a cada artículo** con derecho; si es falso, el importe **se reparte entre todos** los artículos con derecho. En la interfaz equivale a la casilla «aplicar solo una vez por pedido», marcada por defecto en los fijos sobre productos concretos (`H-AMOUNT`).

**Reglas de importe** (`H-AMOUNT`):
- No afecta al envío.
- El pedido no puede bajar de 0. Si el descuento supera el total, cada artículo queda a 0.
- En un descuento sobre todos los productos, el importe se reparte **en proporción** al precio de cada artículo. La regla de redondeo del reparto es **[NO DOCUMENTADO]**.
- Los descuentos de 0 € o 0 % pueden no funcionar bien en el checkout (`H-COMB`).

### 3.2 Compra X llévate Y (`DiscountCodeBxgy` / `DiscountAutomaticBxgy`)

Entrada (`DiscountCodeBxgyInput`): igual que el básico, **sin** `minimumRequirement` ni `recurringCycleLimit`, y **con** `customerBuys` y `usesPerOrderLimit`.

**Lo que compra el cliente (X)** — `customerBuys` (`DiscountCustomerBuysInput`):
- `items`: productos/variantes o colecciones.
- `value` (`DiscountCustomerBuysValueInput`): o `quantity` (cantidad mínima) o `amount` (importe mínimo). En lectura, unión `DiscountCustomerBuysValue = DiscountQuantity | DiscountPurchaseAmount`.
- El importe mínimo cuenta solo el precio de los productos, **a precio completo antes de otros descuentos**; sin envío ni impuestos (`H-BXGY`).
- Los artículos ya rebajados por un descuento de producto combinable **no cuentan** para el mínimo (`H-BXGY`).

**Lo que se lleva (Y)** — `customerGets` con `value.discountOnQuantity` (`DiscountOnQuantityInput`):
- `quantity`: cuántas unidades se rebajan.
- `effect` (`DiscountEffectInput`): `percentage` (fracción 0-1) o `amount` (importe por unidad). **Gratis** = porcentaje 1,00 **[INFERIDO]**; la interfaz ofrece «Porcentaje», «Importe por unidad» y «Gratis» (`H-BXGY`).
- En BXGY no se admite el `percentage` de primer nivel (descripción de `DiscountCustomerGetsValueInput.percentage`).

**Reglas** (`H-BXGY`):
- `usesPerOrderLimit`: veces máximas que el descuento se aplica en un pedido (`DiscountCodeBxgy.usesPerOrderLimit`); vacío = sin límite.
- Los artículos Y **no se añaden solos al carrito**: el cliente tiene que añadirlos.
- En los **automáticos**, si X e Y usan el mismo producto o colección, se rebaja el artículo **más barato**. Para los de código la ayuda no lo dice: **[NO DOCUMENTADO]**.
- Si un artículo gratis se queda sin existencias, el descuento no se puede usar.
- Selección máxima: 100 productos, 100 variantes elegidas una a una y 100 colecciones (por sección).
- Los BXGY solo se apilan sobre los productos Y, no sobre los X (descripción de `DiscountCombinesWith.productDiscountsWithTagsOnSameCartLine`). En planes que no son Plus, los productos de un BXGY activo no reciben más descuentos de producto (`H-COMB`).

### 3.3 Envío gratis (`DiscountCodeFreeShipping` / `DiscountAutomaticFreeShipping`)

Entrada (`DiscountCodeFreeShippingInput`): campos comunes + `destination`, `maximumShippingPrice`, `minimumRequirement`, `appliesOnOneTimePurchase`, `appliesOnSubscription`.

| Ajuste | Esquema | Regla | Fuente |
| --- | --- | --- | --- |
| Países | `destination` (`DiscountShippingDestinationSelectionInput`): `all: true` **o** `countries { add, remove }` con `CountryCode` | Por defecto, todos los países | `H-SHIP` |
| Excluir tarifas caras | `maximumShippingPrice: Decimal` | Si la tarifa supera ese importe, no se regala. Se compara con la **tarifa**, no con el pedido | `H-SHIP`; descripción del campo |
| Mínimo | `minimumRequirement` | Importe o cantidad | `H-SHIP` |

- Con el mínimo de importe, los productos cuentan a precio rebajado **solo si** el otro descuento es combinable con envío gratis (`H-SHIP`).
- **No se pueden aplicar dos descuentos de envío al mismo pedido** (`H-COMB`).
- Si regala todas las tarifas o solo las de envío a domicilio (no recogida, entrega local): **[NO DOCUMENTADO]**.

### 3.4 Requisitos mínimos (`DiscountMinimumRequirementInput`)

Uno de los dos, nunca ambos (error `MINIMUM_SUBTOTAL_AND_QUANTITY_RANGE_BOTH_PRESENT` en `DiscountErrorCode`):

| Opción | Campo | Fuente |
| --- | --- | --- |
| Ninguno | sin `minimumRequirement` | |
| Subtotal mínimo | `subtotal.greaterThanOrEqualToSubtotal: Decimal` (≥) | esquema |
| Cantidad mínima | `quantity.greaterThanOrEqualToQuantity: UnsignedInt64` (≥) | esquema |

Cómo se mide (`H-AMOUNT`):
- Solo cuentan precios de producto: ni envío ni impuestos.
- En un descuento **de producto**: solo cuentan los productos o colecciones elegidos, al precio que tengan **tras otros descuentos de producto**; los descuentos de pedido no reducen la cifra.
- En un descuento **de pedido**: el mínimo se tiene que cumplir **antes** de los descuentos de producto (del tipo de compra elegido) **y después** de ellos (todo el subtotal). Otros descuentos de pedido no lo reducen.
- Las tarjetas regalo o el saldo usados como **forma de pago** no cuentan (se aplican después de los descuentos).
- En cantidad mínima con productos concretos, solo cuentan esos artículos.

### 3.5 A qué se aplica (`DiscountItemsInput`)

| Opción | Esquema (entrada / lectura) |
| --- | --- |
| Todos los productos | `all: true` / `AllDiscountItems` |
| Productos y variantes concretos | `products { productsToAdd, productsToRemove, productVariantsToAdd, productVariantsToRemove }` / `DiscountProducts` |
| Colecciones | `collections { add, remove }` / `DiscountCollections` |

Las listas se editan con altas y bajas (`add`/`remove`), no reemplazando la lista entera. Límite de 100 productos, variantes o clientes por descuento (`H-CODES`, `H-BXGY`). Error `APPLIES_ON_NOTHING` si no se elige nada (`DiscountErrorCode`).

---

## 4. Quién puede usarlo (elegibilidad)

`context` (`DiscountContextInput`, **isOneOf**: exactamente uno):

| Opción | Campo |
| --- | --- |
| Todos los clientes | `all: ALL` (`DiscountBuyerSelection`) |
| Segmentos de clientes | `customerSegments { add, remove }` |
| Clientes concretos | `customers { add, remove }` |
| Mercados | `markets { add, remove }` |

Lectura: unión `DiscountContext = DiscountBuyerSelectionAll | DiscountCustomerSegments | DiscountCustomers | DiscountMarkets | DiscountContextUnknown`. Antes de la versión 2025-10 la API solo devolvía automáticos con contexto «todos» (página `DiscountAutomaticFreeShipping` en `D-REF`).

- Mercados, canales y punto de venta: las combinaciones solo funcionan en tienda online, Storefront API y POS; no en checkouts externos (`H-COMB`). Mercados y POS **fuera del alcance de Konpify** (una línea, como se pidió).
- `appliesOnSubscription` / `appliesOnOneTimePurchase`: limitan a compras de suscripción o únicas. **Fuera del alcance** (Konpify no tiene suscripciones).

---

## 5. Límites de uso

| Límite | Campo | Regla | Fuente |
| --- | --- | --- | --- |
| Usos totales | `usageLimit: Int` | Máximo de canjes; `null` = ilimitado | descripción de `DiscountCodeBasic.usageLimit` |
| Una vez por cliente | `appliesOncePerCustomer: Boolean` | Se controla por **email o teléfono** | `H-AMOUNT`, `H-SHIP` |
| Usos por pedido (BXGY) | `usesPerOrderLimit` | | §3.2 |
| Ciclos de suscripción | `recurringCycleLimit` | Solo mencionar | esquema |

- Los límites de uso son **solo de los descuentos de código** (no existen en `DiscountAutomatic*`).
- La versión móvil de la ayuda dice que «una vez por cliente» solo vale para descuentos de valor fijo; la de escritorio no lo dice (`H-AMOUNT`). Contradicción en la propia documentación.

### 5.1 Varios códigos por descuento y códigos masivos

- Un descuento de código tiene una **conexión de códigos** (`codes: DiscountRedeemCodeConnection`), cada uno con su `code`, `asyncUsageCount`, `createdAt` y `createdBy` (`DiscountRedeemCode`). Es decir: **un descuento = una regla; N códigos** que la activan.
- `discountRedeemCodeBulkAdd(discountId, codes)`: añade códigos de forma **asíncrona**, máximo **250 por llamada** (descripción del argumento `codes`). Hay borrado masivo con `discountCodeRedeemCodeBulkDelete`.
- Límite acumulado: **20.000.000 códigos únicos por tienda** (`H-CODES`).
- Si `usageLimit` cuenta por código o por descuento cuando hay varios códigos: **[NO DOCUMENTADO]**. (Cada código tiene su propio `asyncUsageCount`, y el descuento también.)

---

## 6. Combinaciones

### 6.1 Configuración

`combinesWith` (`DiscountCombinesWith`): tres booleanos, `productDiscounts`, `orderDiscounts`, `shippingDiscounts`, todos **false por defecto** (`DiscountCombinesWithInput`). Más `productDiscountsWithTagsOnSameCartLine` (solo Plus, ver abajo).

- Los descuentos **no se combinan solos**: cada uno tiene que marcarlo (`H-COMB`).
- La combinación de dos descuentos exige que **los dos** lo permitan respecto a la clase del otro **[INFERIDO]** (la ayuda dice que un descuento que no puede combinarse con un BXGY nunca se aplica a la vez que él, `H-BXGY`).
- Hay errores de validación `INVALID_COMBINES_WITH_FOR_DISCOUNT_CLASS` (`DiscountErrorCode`): ciertas combinaciones no son válidas para ciertas clases. Cuáles exactamente: **[NO DOCUMENTADO]**.
- Los descuentos manuales (añadidos a mano por el personal) se aplican siempre, sin mirar combinaciones (`H-COMB`).

### 6.2 Resolución cuando varios aplican (`H-COMB`)

1. **Orden de cálculo:** primero los de **producto** (por artículo), luego los de **pedido**, luego los de **envío**.
2. **Los de pedido se calculan sobre el subtotal ya rebajado** por los de producto.
3. **Varios de pedido en porcentaje:** cada porcentaje se calcula sobre **el mismo subtotal** (tras producto), no en cascada. Ej.: 10 % + 20 % sobre 100 → 30 de descuento.
4. **Porcentaje + fijo de pedido:** primero el porcentaje; el fijo se resta del subtotal resultante.
5. **Un solo descuento de producto por línea** (por defecto). Con Plus y etiquetas recíprocas, varios pueden apilarse en la misma línea y se aplican en cascada (el segundo sobre el precio ya rebajado).
6. **Si no se pueden combinar, se aplica el mejor para el carrito del cliente.** Con empate de valor, el sistema puede elegir cualquiera.
7. **Envío:** nunca dos descuentos de envío en el mismo pedido.
8. **Cupo por pedido:** máximo **5 códigos** de producto o pedido **y 1 código de envío**. Máximo **25 automáticos activos** por tienda (incluidos los de app), y hasta 25 pueden aplicarse al mismo pedido.

Cómo se calcula «el mejor» cuando hay varias combinaciones posibles (algoritmo exacto, desempates, si se evalúa por línea o por carrito entero): **[NO DOCUMENTADO]**.

---

## 7. Cómo queda reflejado en el pedido

### 7.1 Estructura

| Elemento (esquema) | Qué guarda |
| --- | --- |
| `Order.discountCodes: [String!]!` | Los códigos usados (puede haber varios) |
| `Order.discountApplications` | Una entrada por **descuento aplicado** (interfaz `DiscountApplication`) |
| `LineItem.discountAllocations` | Cuánto de cada aplicación cae en esa línea (`DiscountAllocation { allocatedAmountSet, discountApplication }`) |
| `Order.totalDiscountsSet` | Total descontado (línea + pedido), antes de devoluciones |
| `Order.cartDiscountAmountSet` | Solo los descuentos **de pedido**, en el momento de crear el pedido |

### 7.2 `DiscountApplication` (interfaz)

Implementaciones: `DiscountCodeApplication`, `AutomaticDiscountApplication`, `ManualDiscountApplication`, `ScriptDiscountApplication`.

| Campo | Valores | Significado |
| --- | --- | --- |
| `index` | Int | Posición; las asignaciones apuntan a ella |
| `value` | `PricingValue = MoneyV2 \| PricingPercentageValue` | Valor configurado (importe o %) |
| `allocationMethod` | `ACROSS` / `EACH` | `ACROSS`: el valor se reparte entre todas las líneas con derecho. `EACH`: se aplica a cada una |
| `targetSelection` | `ALL` / `ENTITLED` / `EXPLICIT` | `ENTITLED`: solo las líneas con derecho |
| `targetType` | `LINE_ITEM` / `SHIPPING_LINE` | Sobre artículos o sobre envío |

El valor de `appliesOnEachItem` del descuento se corresponde con `allocationMethod` `EACH`/`ACROSS` **[INFERIDO]** por las descripciones de ambos.

### 7.3 Reparto y redondeo

- El descuento de pedido se **reparte en proporción** entre las líneas (`H-AMOUNT`) y queda como `discountAllocations` de cada línea.
- Regla de redondeo del reparto y a qué línea va el céntimo sobrante: **[NO DOCUMENTADO]**.

### 7.4 Recuento de usos

- `asyncUsageCount` (descuento y cada código): se actualiza **de forma asíncrona**, puede ir por detrás del uso real (descripción del campo). Ejemplo de la doc: un BXGY aplicado en 200 transacciones = 200 usos, o sea, **1 uso por pedido** aunque se aplique varias veces dentro del pedido **[INFERIDO]**.
- Si un pedido cancelado o reembolsado devuelve el uso: **[NO DOCUMENTADO]**.

---

## 8. Fechas, estados y acciones

| Estado | Definición (`DiscountStatus`) | Regla de cálculo **[INFERIDO]** |
| --- | --- | --- |
| `SCHEDULED` | Se activará en una fecha futura | `startsAt > ahora` |
| `ACTIVE` | Disponible | `startsAt ≤ ahora` y (`endsAt` vacío o `> ahora`) |
| `EXPIRED` | Alcanzó su fecha de fin | `endsAt ≤ ahora` |

- No hay estado «pausado» ni «agotado»: **desactivar = poner `endsAt` a ahora** (ejemplo de `discountCodeDeactivate`: pasa a `EXPIRED`).
- **Activar** un descuento caducado: queda `ACTIVE` **sin fecha de fin** (`H-MANAGE`, acciones masivas).
- Desactivar es temporal; borrar es permanente y lo quita de la lista (`H-MANAGE`).
- Un código desactivado devuelve al cliente un error de «código no válido» (`H-MANAGE`).
- Fin anterior al inicio: error `END_DATE_BEFORE_START_DATE` (`DiscountErrorCode`).
- Mutaciones: `discountCodeActivate/Deactivate/Delete`, `discountAutomaticActivate/Deactivate/Delete`, y masivas `discountCodeBulkActivate/Deactivate/Delete`, `discountAutomaticBulkDelete`, `discountBulkTagsAdd/Remove`.
- Si alcanzar `usageLimit` cambia el `status`: el enum no tiene estado para ello. **[NO DOCUMENTADO]** (se deduce que sigue `ACTIVE` pero no se puede canjear).

---

## 9. La lista del admin y la búsqueda

### 9.1 Lista (`H-MANAGE`)

- Columnas exactas de la tabla: **[NO DOCUMENTADO]** en la ayuda (solo menciona una columna de despliegue). Por el modelo, los datos disponibles por fila son título/código, `status`, método, tipo, `summary`, `asyncUsageCount` y `combinesWith`.
- **Filtros:** estado, método, tipo, se combina con, fecha de inicio, veces usado, elegibilidad (y por mercado, segmento o cliente concreto; solo uno de elegibilidad a la vez), etiqueta. Operadores «es/no es» y «o/y». Las vistas filtradas se pueden guardar con nombre.
- **Acciones masivas:** activar (solo caducados), desactivar (solo no caducados), borrar.

### 9.2 Query `discountNodes` (argumento `query`)

| Filtro | Valores |
| --- | --- |
| texto libre | busca sin distinguir mayúsculas en varios campos |
| `code` | código exacto (no para descuentos con códigos masivos) |
| `title` | |
| `status` | `active`, `expired`, `scheduled` (varios con comas) |
| `method` | `code`, `automatic` |
| `type` | `all`, `all_with_app`, `app`, `bxgy`, `fixed_amount`, `free_shipping`, `percentage` |
| `discount_type` | `app`, `bogo`, `fixed_amount`, `free_shipping`, `percentage` |
| `discount_class` | `product`, `order`, `shipping` |
| `combines_with` | `product_discounts`, `order_discounts`, `shipping_discounts` |
| `context` | `all`, `customer`, `segment`, `market` |
| `customer_ids`, `segment_ids`, `market_ids` | ids |
| `times_used` | entero con comparadores (`>`, `>=`…); valor asíncrono |
| `starts_at`, `ends_at`, `created_at`, `updated_at` | fecha con comparadores, en la zona de la tienda |
| `tag`, `id` | |

Orden (`DiscountSortKeys`): `CREATED_AT`, `ENDS_AT`, `ID`, `RELEVANCE`, `STARTS_AT`, `TITLE`, `UPDATED_AT`. Más `reverse`.

---

## 10. Validación

Códigos de error del esquema (`DiscountErrorCode`), útiles como catálogo de reglas: `BLANK`, `TOO_SHORT`, `TOO_LONG`, `TAKEN`, `DUPLICATE`, `IMPLICIT_DUPLICATE`, `INVALID`, `VALUE_OUTSIDE_RANGE`, `GREATER_THAN(_OR_EQUAL_TO)`, `LESS_THAN(_OR_EQUAL_TO)`, `EXCEEDED_MAX`, `END_DATE_BEFORE_START_DATE`, `APPLIES_ON_NOTHING`, `MINIMUM_SUBTOTAL_AND_QUANTITY_RANGE_BOTH_PRESENT`, `INVALID_COMBINES_WITH_FOR_DISCOUNT_CLASS`, `TOO_MANY_TAGS`, `INVALID_TAG_LENGTH`, `ACTIVE_PERIOD_OVERLAP`, `MAX_APP_DISCOUNTS`, entre otros.

| Regla | Estado |
| --- | --- |
| Código único por tienda **sin distinguir mayúsculas** | La búsqueda por código (`codeDiscountNodeByCode`) es insensible a mayúsculas y existe el error `TAKEN`. Unicidad a nivel de tienda **[INFERIDO]** |
| Longitud mínima/máxima del código | Existen `TOO_SHORT`/`TOO_LONG`; las cifras **[NO DOCUMENTADO]** |
| Caracteres permitidos | La ayuda solo recomienda evitar caracteres especiales para que el código funcione en la URL del checkout (`H-CODES`). Regla estricta **[NO DOCUMENTADO]** |
| ¿Se recortan espacios? ¿Se guarda en mayúsculas? | **[NO DOCUMENTADO]** |
| Porcentaje entre 0 y 1 | esquema (`percentage`) |
| Máx. 5 códigos de producto/pedido + 1 de envío por pedido | `H-COMB` |
| Máx. 25 automáticos activos | `H-COMB` |
| Máx. 100 productos / variantes / colecciones / clientes por descuento | `H-BXGY`, `H-CODES` |
| Máx. 250 códigos por llamada de alta masiva | esquema (`discountRedeemCodeBulkAdd`) |
| Máx. 20.000.000 códigos por tienda | `H-CODES` |
| Longitud del título, límite de etiquetas | **[NO DOCUMENTADO]** |

---

## 11. Lo que quedó [NO DOCUMENTADO]

1. Redondeo del reparto proporcional y a qué línea va el céntimo sobrante.
2. Algoritmo exacto de «el mejor descuento» y desempates.
3. Longitud y caracteres permitidos de un código; si se normaliza (mayúsculas, espacios).
4. Si `usageLimit` cuenta por código o por descuento cuando hay varios códigos.
5. Si cancelar o reembolsar un pedido devuelve el uso.
6. En BXGY por código, qué unidad se rebaja si X e Y coinciden (para los automáticos: la más barata).
7. Si el envío gratis cubre recogida o entrega local.
8. Columnas exactas de la lista del admin.
9. Qué combinaciones concretas dispara `INVALID_COMBINES_WITH_FOR_DISCOUNT_CLASS`.
10. Cómo se calcula `totalSales`.
11. Límites de título y etiquetas.

---

## 12. Propuesta para Konpify

> Todo lo de esta sección es **propuesta**, no observación. Donde Shopify no documenta algo, se elige una regla explícita y se marca como **(decisión)**.
> Encaja con lo existente: importes en céntimos (`bigint`), `store_id` en todas las tablas, aritmética en funciones de Postgres (como `privado.crear_pedido()`), pedido como foto inmutable.
> Fuera de alcance de la primera versión: descuentos de app, mercados, segmentos (Konpify no tiene tabla de segmentos), suscripciones, apilado por etiquetas en la misma línea (función de Plus), POS.

### 12.1 Modelo de datos

```sql
-- Regla de descuento (una fila por descuento, sea de código o automático).
create table public.discounts (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores (id) on delete cascade,
  method text not null check (method in ('code', 'automatic')),
  kind text not null check (kind in ('amount_products', 'amount_order', 'bxgy', 'free_shipping')),
  discount_class text not null check (discount_class in ('product', 'order', 'shipping')),
  title text not null check (char_length(btrim(title)) between 1 and 255),

  -- Valor (amount_*): uno de los dos.
  value_type text check (value_type in ('percentage', 'fixed_amount')),
  percentage_bp integer check (percentage_bp between 1 and 10000),   -- puntos básicos: 1550 = 15,50 %
  amount_cents bigint check (amount_cents > 0),
  applies_on_each_item boolean not null default false,               -- solo fixed_amount sobre productos

  -- A qué se aplica (product / bxgy-gets): 'all' | 'products' | 'collections'
  applies_to text not null default 'all' check (applies_to in ('all', 'products', 'collections')),

  -- Requisito mínimo: ninguno, subtotal o cantidad (nunca ambos).
  min_subtotal_cents bigint check (min_subtotal_cents > 0),
  min_quantity integer check (min_quantity > 0),

  -- BXGY
  buys_type text check (buys_type in ('quantity', 'amount')),
  buys_quantity integer check (buys_quantity > 0),
  buys_amount_cents bigint check (buys_amount_cents > 0),
  buys_applies_to text check (buys_applies_to in ('products', 'collections')),
  gets_quantity integer check (gets_quantity > 0),
  gets_effect text check (gets_effect in ('free', 'percentage', 'amount_each')),
  gets_percentage_bp integer check (gets_percentage_bp between 1 and 10000),
  gets_amount_cents bigint check (gets_amount_cents > 0),
  uses_per_order_limit integer check (uses_per_order_limit > 0),

  -- Envío gratis
  ship_all_countries boolean not null default true,
  ship_countries text[] not null default '{}',                       -- ISO 3166-1 alfa-2
  ship_max_rate_cents bigint check (ship_max_rate_cents >= 0),

  -- Elegibilidad: 'all' | 'customers'  (segmentos y mercados, más adelante)
  eligibility text not null default 'all' check (eligibility in ('all', 'customers')),

  -- Límites (solo method = 'code')
  usage_limit integer check (usage_limit > 0),
  once_per_customer boolean not null default false,

  -- Combinaciones
  combines_product boolean not null default false,
  combines_order boolean not null default false,
  combines_shipping boolean not null default false,

  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  usage_count integer not null default 0,                            -- síncrono (decisión)
  tags text[] not null default '{}' check (cardinality(tags) <= 50),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, store_id),
  check (ends_at is null or ends_at > starts_at),
  check (not (min_subtotal_cents is not null and min_quantity is not null)),
  check (method = 'code' or (usage_limit is null and once_per_customer = false)),
  -- Coherencia tipo ↔ clase
  check (
    (kind = 'amount_products' and discount_class = 'product') or
    (kind = 'amount_order'    and discount_class = 'order')   or
    (kind = 'bxgy'            and discount_class = 'product') or
    (kind = 'free_shipping'   and discount_class = 'shipping')
  ),
  check (kind not in ('amount_products', 'amount_order') or
         (value_type = 'percentage' and percentage_bp is not null and amount_cents is null) or
         (value_type = 'fixed_amount' and amount_cents is not null and percentage_bp is null)),
  check (kind <> 'bxgy' or (buys_type is not null and gets_quantity is not null and gets_effect is not null))
);
create index discounts_store_idx on public.discounts (store_id, method, starts_at desc);

-- Códigos (N por descuento). Únicos por tienda sin distinguir mayúsculas.
create table public.discount_codes (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  discount_id uuid not null,
  code text not null check (code ~ '^[A-Za-z0-9_-]{3,64}$'),        -- (decisión) sin espacios ni símbolos
  usage_count integer not null default 0,
  created_at timestamptz not null default now(),
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade
);
create unique index discount_codes_unicos on public.discount_codes (store_id, upper(code));

-- Objetivos: qué productos/variantes/colecciones entran (side = 'gets' o 'buys').
create table public.discount_targets (
  discount_id uuid not null,
  store_id uuid not null,
  side text not null default 'gets' check (side in ('gets', 'buys')),
  product_id uuid references public.products (id) on delete cascade,
  variant_id uuid references public.product_variants (id) on delete cascade,
  collection_id uuid references public.collections (id) on delete cascade,
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  check (num_nonnulls(product_id, variant_id, collection_id) = 1)
);

-- Clientes concretos (eligibility = 'customers').
create table public.discount_customers (
  discount_id uuid not null,
  store_id uuid not null,
  customer_id uuid not null,
  primary key (discount_id, customer_id),
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  foreign key (customer_id, store_id) references public.customers (id, store_id) on delete cascade
);

-- Registro de canjes: base de usage_count y de "una vez por cliente".
create table public.discount_redemptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  discount_id uuid not null,
  code_id uuid references public.discount_codes (id) on delete set null,
  order_id uuid not null,
  customer_key text,                     -- email en minúsculas o teléfono E.164 (decisión, como Shopify)
  amount_cents bigint not null check (amount_cents >= 0),
  created_at timestamptz not null default now(),
  unique (discount_id, order_id),        -- 1 uso por pedido
  foreign key (discount_id, store_id) references public.discounts (id, store_id) on delete cascade,
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);
create index discount_redemptions_cliente on public.discount_redemptions (discount_id, customer_key);

-- En el pedido (foto inmutable): aplicaciones + asignaciones por línea.
create table public.order_discount_applications (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null,
  order_id uuid not null,
  index integer not null,
  discount_id uuid references public.discounts (id) on delete set null,
  source text not null check (source in ('code', 'automatic', 'manual')),
  code text,                              -- copia del código
  title text not null,                    -- copia del título
  discount_class text not null check (discount_class in ('product', 'order', 'shipping')),
  value_type text not null check (value_type in ('percentage', 'fixed_amount')),
  value_bp integer, value_cents bigint,
  allocation_method text not null check (allocation_method in ('across', 'each')),
  target_type text not null check (target_type in ('line_item', 'shipping_line')),
  amount_cents bigint not null check (amount_cents >= 0),
  unique (order_id, index),
  foreign key (order_id, store_id) references public.orders (id, store_id) on delete cascade
);

create table public.order_discount_allocations (
  application_id uuid not null references public.order_discount_applications (id) on delete cascade,
  line_item_id uuid references public.order_line_items (id) on delete cascade,
  shipping_line_id uuid references public.order_shipping_lines (id) on delete cascade,
  amount_cents bigint not null check (amount_cents >= 0),
  check (num_nonnulls(line_item_id, shipping_line_id) = 1)
);

-- Columnas nuevas en orders (las demás tablas ya existen):
--   discount_cents bigint not null default 0      -- total (línea + pedido + envío)
--   order_discount_cents bigint not null default 0 -- solo clase order (equivale a cartDiscountAmount)
--   discount_codes text[] not null default '{}'
```

**Estado** (no se guarda, se calcula; decisión alineada con §8):

```sql
case
  when starts_at > now() then 'scheduled'
  when ends_at is not null and ends_at <= now() then 'expired'
  else 'active'
end
```

Desactivar = `ends_at := now()`. Activar = `starts_at := least(starts_at, now()), ends_at := null`.

**Validación propuesta (decisiones):** código 3-64 caracteres `[A-Za-z0-9_-]`, se guarda tal cual y se compara en mayúsculas tras `btrim`; único por tienda (índice `upper(code)`); máximo 5 códigos de producto/pedido + 1 de envío por pedido; máximo 25 automáticos activos por tienda (trigger); máximo 100 objetivos por lado y 100 clientes; alta masiva de códigos en lotes de 250; porcentaje 0,01 %-100 % (`percentage_bp` 1-10000).

### 12.2 Algoritmo de cálculo (función de Postgres `privado.calcular_descuentos(carrito, codigos, cliente)`)

Entrada: líneas (variante, producto, colecciones, cantidad, precio unitario en céntimos), tarifa de envío elegida (céntimos, país), códigos escritos, cliente (id, email, teléfono). Salida: aplicaciones + asignaciones + avisos por código rechazado.

1. **Candidatos.** Reunir los automáticos de la tienda en estado `active` y los descuentos de los códigos escritos (búsqueda por `upper(btrim(code))`). Rechazar con motivo: código inexistente, no activo, `usage_count ≥ usage_limit`, cliente no elegible, ya usado por ese `customer_key` con `once_per_customer`, más de 5+1 códigos.
2. **Elegibilidad y mínimos por candidato.** Calcular las líneas con derecho (objetivos `gets`; todas si `applies_to = 'all'`). Comprobar el mínimo según §3.4 (decisión: subtotal de las líneas con derecho a precio de lista para producto; subtotal tras producto para pedido y envío). Si no cumple, se descarta.
3. **Fase producto.** Para cada candidato de clase `product` calcular su rebaja por línea:
   - Porcentaje: `round(precio_linea × bp / 10000)` por línea.
   - Fijo con `applies_on_each_item`: `min(amount, precio_unitario) × cantidad` por línea (`each`).
   - Fijo sin él: repartir `min(amount, suma_lineas)` entre las líneas con derecho (`across`, ver paso 7).
   - BXGY: ordenar las unidades X y Y; mientras haya X suficientes (cantidad o importe a precio completo) y queden usos (`uses_per_order_limit`), consumir X y rebajar `gets_quantity` unidades Y empezando por **la más barata** (decisión: igual para código y automático). Una unidad no puede ser X e Y en el mismo uso.
   - **Una sola rebaja de producto por línea** (decisión, como Shopify sin Plus): si varios candidatos tocan la misma línea, gana el de mayor rebaja; empate → el de código antes que el automático, y luego el más antiguo (decisión: desempate determinista).
4. **Compatibilidad.** Construir el conjunto final: dos descuentos pueden convivir solo si **ambos** permiten la clase del otro (`combines_*`). Si chocan, quedarse con la combinación que dé **mayor ahorro total** al cliente (búsqueda exhaustiva; con ≤ 5 códigos + 25 automáticos es acotado, pero se puede podar: primero el mejor por clase). Empate → regla del paso 3.
5. **Fase pedido.** Base = subtotal tras descuentos de producto. Cada porcentaje de pedido se calcula sobre esa **misma base** (no en cascada). Después se restan los fijos de pedido. Tope: la base (el pedido no baja de 0).
6. **Fase envío.** Como mucho un descuento de envío. Aplica si el país está en la lista (o todos) y `tarifa ≤ ship_max_rate_cents` (si está). Rebaja = tarifa completa.
7. **Reparto y redondeo (decisión, Shopify no lo documenta).** Para un importe `A` a repartir entre líneas con importes `p_i`: `a_i = floor(A × p_i / Σp)`; el resto `A − Σa_i` se reparte de céntimo en céntimo a las líneas con mayor parte decimal (método del mayor resto); empate → la línea de importe mayor y luego la de menor posición. Así `Σa_i = A` siempre. Ninguna línea queda por debajo de 0.
8. **Salida.** Una `order_discount_applications` por descuento aplicado (con `allocation_method` `each`/`across`, `target_type`) y sus `order_discount_allocations`. `orders.discount_cents` = suma de todas; `order_discount_cents` = solo clase order; `discount_codes` = los códigos aceptados. Los impuestos se calculan **después**, sobre los importes ya rebajados (decisión; encaja con `taxes_included` de la tienda).
9. **Al confirmar el pago** (webhook de Stripe, misma transacción que crea el pedido): volver a ejecutar 1-8 con bloqueo de fila del descuento (`select … for update`), insertar `discount_redemptions` (1 por descuento y pedido) e incrementar `usage_count` del descuento y del código **de forma síncrona** (decisión: Shopify lo hace asíncrono; aquí no hace falta). Si un límite se agotó entre el carrito y el pago, el pedido se crea con lo que siga siendo válido y se anota en la cronología.
10. **Cancelación o reembolso total** (decisión, Shopify no lo documenta): no devuelve el uso. Se puede revisar más adelante.

### 12.3 Lista del panel (propuesta)

Columnas: título/código (y «+N códigos»), estado (calculado), método, tipo, resumen generado por Konpify, usos (`usage_count` / `usage_limit`), combinaciones (iconos producto/pedido/envío), fechas. Filtros: estado, método, tipo, clase, se combina con, usos (comparador), fechas, etiqueta, búsqueda libre por título y código. Orden: creación, inicio, fin, título. Acciones masivas: activar, desactivar, borrar, añadir/quitar etiquetas.

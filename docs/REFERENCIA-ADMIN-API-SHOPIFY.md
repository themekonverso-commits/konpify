# Esquema de la Admin API de Shopify (GraphQL, versión 2026-10): extracto para Konpify

> Fuente: introspección del esquema público (`graphql_schema`) y documentación de shopify.dev, el 2026-11-29. Solo se consultó el **esquema**; no se leyó ningún dato de ninguna tienda.
> Uso: referencia para diseñar el modelo de datos de Konpify. No se copia código ni textos de Shopify; se usan los nombres y estados como vocabulario de referencia.
> Marca **[no verificado]**: dato que no sale del esquema (conocimiento previo o inferencia); hay que comprobarlo al implementar.

## 1. Order (pedido)

**Identidad y fechas:** `id`, `name` (ej. «#1001»), `number` (entero), `confirmationNumber`, `createdAt`, `processedAt`, `updatedAt`, `closedAt`, `cancelledAt`.

**Contacto y cliente:** `customer`, `email`, `phone`, `customerLocale`, `customerAcceptsMarketing`, `billingAddress`, `shippingAddress`, `billingAddressMatchesShippingAddress`, `displayAddress`.

**Importes** (todos `MoneyBag`: moneda de la tienda + moneda de presentación): `subtotalPriceSet`, `totalDiscountsSet`, `totalShippingPriceSet`, `totalTaxSet`, `totalPriceSet`, `totalReceivedSet`, `totalRefundedSet`, `totalOutstandingSet`, `netPaymentSet`. Hay versiones `current*` (tras ediciones/devoluciones) y `original*`. Booleanos: `taxesIncluded`, `taxExempt`, `estimatedTaxes`, `fullyPaid`, `unpaid`, `refundable`.

**Estado:**
- `displayFinancialStatus`: AUTHORIZED, EXPIRED, PAID, PARTIALLY_PAID, PARTIALLY_REFUNDED, PENDING, REFUNDED, VOIDED.
- `displayFulfillmentStatus`: FULFILLED, FULFILLMENT_NOT_REQUIRED, IN_PROGRESS, ON_HOLD, OPEN, PARTIALLY_FULFILLED, PENDING_FULFILLMENT, REQUEST_DECLINED, RESTOCKED, SCHEDULED, UNFULFILLED.
- `cancelReason`: CUSTOMER, DECLINED, FRAUD, INVENTORY, OTHER, STAFF.
- Otros: `closed`, `confirmed`, `test` (pedido de prueba), `returnStatus`, `displayRequestedEditStatus`.

**Contenido y pago:** `lineItems`, `shippingLines`, `taxLines`, `discountCodes`, `discountApplications`, `transactions`, `refunds`, `fulfillments`, `fulfillmentOrders`, `paymentGatewayNames`, `paymentTerms`.

**Datos dejados en la tienda (lo que pidió el usuario):** `note`, `tags`, `customAttributes` (lista `{key, value}`: campos extra del checkout), `metafields`, `customerJourneySummary` (primera visita, última visita, UTM, página de entrada), `attribution`, `sourceName`, `sourceIdentifier`, `registeredSourceUrl`, `cartToken`, `checkoutToken`, `clientIp`.

**Cronología:** `events` (conexión de `Event`) y `hasTimelineComment`.

## 2. LineItem (línea de pedido)

`id`, `title`, `name`, `variantTitle`, `sku`, `vendor`, `quantity`, `currentQuantity`, `refundableQuantity`, `unfulfilledQuantity`, `nonFulfillableQuantity`, `originalUnitPriceSet`, `discountedUnitPriceSet`, `originalTotalSet`, `discountedTotalSet`, `totalDiscountSet`, `discountAllocations`, `taxLines`, `taxable`, `requiresShipping`, `restockable`, `isGiftCard`, `customAttributes` (propiedades de la línea), `image`, `weight`, `product`, `variant` (ambos **anulables**: si se borra el producto, la línea sobrevive con su copia de título, SKU y precio).

## 3. OrderTransaction (pagos)

- `kind`: AUTHORIZATION, CAPTURE, CHANGE, EMV_AUTHORIZATION, REFUND, SALE, SUGGESTED_REFUND, VOID.
- `status`: AWAITING_RESPONSE, ERROR, FAILURE, PENDING, SUCCESS, UNKNOWN.
- Campos: `amountSet`, `gateway`, `formattedGateway`, `paymentId`, `processedAt`, `createdAt`, `errorCode`, `parentTransaction`, `test`, `fees`, `receiptJson`, `paymentDetails`, `accountNumber` (enmascarado), `manuallyCapturable`, `maximumRefundableV2`, `settlementCurrency` + `settlementCurrencyRate`.

## 3 bis. Fulfillment y Refund

- **Fulfillment:** `status`, `displayStatus`, `trackingInfo` (`company`, `number`, `url`), `inTransitAt`, `deliveredAt`, `estimatedDeliveryAt`, `fulfillmentLineItems`, `location`, `totalQuantity`, `events`.
- **Refund:** `note`, `processedAt`, `refundLineItems` (con `restockType`, [no verificado]), `refundShippingLines`, `orderAdjustments`, `totalRefundedSet`, `transactions`, `staffMember`.

## 4. Event (cronología)

Interfaz con dos tipos:
- **BasicEvent**: `action` (texto libre), `message` (texto ya formateado), `secondaryMessage`, `author`, `subjectId`, `subjectType` (`EventSubjectType`: ORDER, PRODUCT, PRODUCT_VARIANT, COLLECTION, CUSTOMER, DRAFT_ORDER…), `arguments` (JSON), `additionalContent`, `additionalData`, `attributeToApp`, `attributeToUser`, `criticalAlert`, `appTitle`, `createdAt`.
- **CommentEvent**: comentario del personal. `rawMessage`, `author` (StaffMember), `attachments`, `edited`, `canEdit`, `canDelete`, `createdAt`.

La API **no enumera los valores de `action`**. La lista de sucesos de la cronología de Konpify es de diseño propio (ver el plan). Shopify conserva los eventos 1 año.

## 5. Customer (cliente)

- **Identidad:** `id`, `firstName`, `lastName`, `displayName`, `locale`, `note`, `tags`, `createdAt`, `updatedAt`, `verifiedEmail`, `state` (DECLINED, DISABLED, ENABLED, INVITED).
- **Contacto:** `defaultEmailAddress` (`emailAddress`, `marketingState`: INVALID, NOT_SUBSCRIBED, PENDING, SUBSCRIBED, UNSUBSCRIBED; `marketingOptInLevel`; `marketingUpdatedAt`) y `defaultPhoneNumber` (equivalente para SMS/WhatsApp).
- **Direcciones:** `defaultAddress`, `addressesV2` (`MailingAddress`).
- **Fiscal:** `taxExempt`, `taxExemptions`, `taxSettings`.
- **Cifras:** `numberOfOrders`, `amountSpent`, `lastOrder`, `lifetimeDuration`, `statistics`.
- **Relaciones:** `orders`, `events` (cronología del cliente), `metafields`, `paymentMethods`, `storeCreditAccounts`, `subscriptionContracts`, `companyContactProfiles`.
- `dataSaleOptOut` (RGPD/CCPA).

**MailingAddress:** `firstName`, `lastName`, `name`, `company`, `address1`, `address2`, `city`, `province`, `provinceCode`, `country`, `countryCodeV2`, `zip`, `phone`, `latitude`, `longitude`, `timeZone`.

## 6. Product, ProductVariant, opciones, inventario

**Product:** `title`, `handle`, `descriptionHtml`, `description`, `status` (ACTIVE, ARCHIVED, DRAFT, **UNLISTED**), `vendor`, `productType`, `category` (taxonomía de Shopify), `tags`, `seo { title, description }`, `templateSuffix`, `publishedAt`, `createdAt`, `updatedAt`, `options`, `variants`, `media`, `featuredMedia`, `collections`, `metafields`, `priceRangeV2`, `compareAtPriceRange`, `totalInventory`, `tracksInventory`, `hasOnlyDefaultVariant`, `hasOutOfStockVariants`, `isGiftCard`, `requiresSellingPlan`, `giftCardTemplateSuffix`, `onlineStoreUrl`.

**ProductOption:** `name`, `position`, `values` y `optionValues`. **ProductVariant:** `title`, `displayName`, `sku`, `barcode(s)`, `price`, `compareAtPrice`, `taxable`, `position`, `selectedOptions` (`name`/`value`), `inventoryPolicy` (CONTINUE = vender sin existencias, DENY), `inventoryQuantity`, `inventoryItem`, `media`, `metafields`, `unitPrice` / `unitPriceMeasurement`.

**InventoryItem:** `sku`, `tracked`, `requiresShipping`, `unitCost` (coste por artículo), `countryCodeOfOrigin`, `provinceCodeOfOrigin`, `harmonizedSystemCode`, `measurement` (peso), `inventoryLevels` (por sucursal/ubicación).

## 7. Collection y reglas automáticas

**Collection:** `title`, `handle`, `descriptionHtml`, `image`, `seo`, `sortOrder`, `templateSuffix`, `products`, `productsCount`, `metafields`, `sources`, `updatedAt`.
- `sortOrder` (CollectionSortOrder): ALPHA_ASC, ALPHA_DESC, BEST_SELLING, CREATED, CREATED_DESC, MANUAL, MOST_RELEVANT, PRICE_ASC, PRICE_DESC.
- **Regla** (`CollectionRule`): `column` + `relation` + `condition` (texto) + `conditionObject` (referencia a un metacampo, etc.). Una colección automática lleva además un conjunto de reglas con el indicador «cualquiera/todas» (`appliedDisjunctively`) **[no verificado en esta pasada]**.
- `column` (CollectionRuleColumn): IS_PRICE_REDUCED, PRODUCT_CATEGORY_ID, PRODUCT_CATEGORY_ID_WITH_DESCENDANTS, PRODUCT_METAFIELD_DEFINITION, PRODUCT_TAXONOMY_NODE_ID, TAG, TITLE, TYPE, VARIANT_COMPARE_AT_PRICE, VARIANT_INVENTORY, VARIANT_METAFIELD_DEFINITION, VARIANT_PRICE, VARIANT_TITLE, VARIANT_WEIGHT, VENDOR.
- `relation` (CollectionRuleRelation): CONTAINS, ENDS_WITH, EQUALS, GREATER_THAN, IS_NOT_SET, IS_SET, LESS_THAN, NOT_CONTAINS, NOT_EQUALS, STARTS_WITH.
- **Qué relación admite cada columna: [no verificado]** (el esquema no lo dice; la API rechaza combinaciones inválidas al crear). Propuesta razonable en el plan.

## 8. Metacampos y metaobjetos

**MetafieldDefinition:** `name`, `namespace`, `key`, `description`, `ownerType`, `type`, `validations` (`{name, type, value}`), `pinnedPosition`, `useAsCollectionCondition`, `access` (admin / tienda / cliente), `capabilities` (filtrar en admin, condición de colección, etc.), `constraints`, `metafieldsCount`, `validationStatus`.

**Metafield (valor):** `namespace`, `key`, `type`, `value` (**siempre texto serializado**), `jsonValue`, `ownerType`, `owner`, `definition`, `reference` / `references`, `compareDigest` (concurrencia optimista), `sizeInBytes`.

**MetafieldOwnerType** (25): API_PERMISSION, ARTICLE, BLOG, CARTTRANSFORM, COLLECTION, COMPANY, COMPANY_LOCATION, **CUSTOMER**, DELIVERY_CUSTOMIZATION, DISCOUNT, DRAFTORDER, FULFILLMENT_CONSTRAINT_RULE, GIFT_CARD_TRANSACTION, LOCATION, MARKET, **ORDER**, ORDER_ROUTING_LOCATION_RULE, PAGE, PAYMENT_CUSTOMIZATION, **PRODUCT**, **PRODUCTVARIANT**, SELLING_PLAN, SHOP, TRANSFER, VALIDATION.

**Tipos de metacampo** (de `metafieldDefinitionTypes` + conocimiento previo [no verificado el listado completo]): texto (`single_line_text_field`, `multi_line_text_field`, `rich_text_field`), números (`number_integer`, `number_decimal`, `rating`), `boolean`, `date`, `date_time`, `color`, `url`, `link`, `json`, `id`, `money`, medidas (`dimension`, `volume`, `weight`), `file_reference`, referencias (`product_reference`, `variant_reference`, `collection_reference`, `customer_reference`, `company_reference`, `order_reference`, `page_reference`, `metaobject_reference`, `mixed_reference`) y la versión lista de cada uno (`list.<tipo>`). Validaciones por tipo: p. ej. `min`/`max`, `regex`, `choices`, `max_length`, y `list.min`/`list.max` en las listas.

**MetaobjectDefinition:** `type` (identificador único, ej. `cart_upsell`), `name`, `description`, `displayNameKey`, `fieldDefinitions` (`key`, `name`, `description`, `required`, `type`, `validations`), `access` (admin y tienda), `capabilities` (`publishable` = activo/borrador, `translatable`, `renderable` = SEO, `onlineStore` = publicar como páginas web, `analyticsQueryable`), `metaobjectsCount`.

**Metaobject:** `type`, `handle`, `displayName`, `fields` (`key`, `type`, `value`), `values` (JSON), `capabilities` (estado), `definition`, `referencedBy`, `createdAt`, `updatedAt`.

## 9. DraftOrder (pedido preliminar)

`name`, `status` (OPEN, INVOICE_SENT, COMPLETED), `customer`, `email`, `phone`, `lineItems`, `appliedDiscount`, `shippingLine`, `billingAddress`, `shippingAddress`, `subtotalPriceSet`, `totalTaxSet`, `totalShippingPriceSet`, `totalPriceSet`, `currencyCode`, `taxesIncluded`, `taxExempt`, `tags`, `note2`, `invoiceUrl`, `invoiceSentAt`, `completedAt`, `order` (pedido resultante), `reserveInventoryUntil`, `ready`, `metafields`, `events`.

## 10. Lo que NO se ha extraído (fuera de alcance de Konpify)

Mercados y precios por moneda, traducciones, descuentos (motor), devoluciones (`Return`), órdenes de cumplimiento (`FulfillmentOrder`), empresas B2B, suscripciones y planes de venta, tarjetas regalo, publicaciones/canales (`Publication`), Shopify Payments (payouts, disputas), analítica (ShopifyQL: sesiones, tasa de conversión).

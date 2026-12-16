# MCP de Konpify

Servidor MCP (Model Context Protocol) para que **Claude opere una tienda de Konpify**: consultar productos, pedidos, clientes, descuentos y ventas, y hacer cambios con permiso.

- Endpoint: `https://konpify.vercel.app/api/mcp` (en local, `http://localhost:3080/api/mcp`).
- Transporte **Streamable HTTP sin estado**, con respuestas JSON (`@modelcontextprotocol/sdk`, `WebStandardStreamableHTTPServerTransport`). Cada petición crea su servidor y no guarda sesiones.
- Código: `src/app/api/mcp/route.ts`, `src/lib/mcp/` (`contexto.ts`, `confirmacion.ts`, `herramientas.ts`). Base de datos: `supabase/migrations/20261208130000_mcp.sql`.

## Conectarlo a Claude Code

1. En **Configuración › Claves de API › Crear clave**, elige **Asistente · solo consultar** o **Asistente · consultar y actuar**.
2. El diálogo enseña la clave **una sola vez** y el comando listo para copiar:

```bash
claude mcp add --transport http konpify https://konpify.vercel.app/api/mcp --header "Authorization: Bearer kp_mcp_…"
```

3. En Claude Code, `/mcp` muestra «konpify» conectado. Prueba: «¿cuánto he vendido esta semana en Konpify?».

La clave actúa **en nombre de quien la creó**. Guárdala solo en tu ordenador: no la subas a GitHub ni la pegues en un chat. Si se filtra, revócala en la misma pantalla.

## Seguridad

- **Claves propias** (`kp_mcp_…`, tipo `mcp` en `api_keys`). Konpify solo guarda su SHA-256. Solo el **dueño** las crea. No sirven en la API pública, y las de la API pública no sirven aquí.
- **Actúa como su creador**: cada llamada abre una transacción con el rol `authenticated` y el usuario dueño de la clave (`comoClave`). RLS y las comprobaciones de las funciones (miembro, dueño) deciden igual que en el panel. Si esa persona deja de ser miembro de la tienda, la clave deja de valer (`verificar_clave_mcp`).
- **Alcances**: `mcp:read` (solo herramientas de lectura) y `mcp:write` (también las de escritura). Con una clave de solo consultar, las herramientas de escritura ni siquiera aparecen en la lista.
- **Confirmación de lo delicado**: la primera llamada no cambia nada. Devuelve un `resumen` («precio 50,00 € → 55,00 €») y un código `confirmacion`. Claude tiene que enseñar el resumen al usuario y volver a llamar con el código **solo si el usuario dice que sí** (lo piden las instrucciones del servidor).
  - El código es un HMAC sin estado (`KONPIFY_CLAVE_MAESTRA`), atado a la herramienta, a sus argumentos exactos y a la clave MCP.
  - Caduca a los 10 minutos.
  - Si cambia cualquier argumento, deja de valer. Probado: con el código de «55,00 €» no se puede poner «0,01 €».
- **Auditoría**: cada escritura queda en `audit_log` como `mcp.<acción>` con la persona dueña de la clave como autora (`registrar_accion_mcp`). Los comentarios de pedido llevan el prefijo «[Asistente]».
- **Límite**: 120 peticiones por minuto y clave (en memoria por instancia, como la API pública).
- Anotaciones MCP: las de lectura van con `readOnlyHint` y las delicadas con `destructiveHint`, para que el cliente pida permiso antes de usarlas.

## Herramientas

Importes en céntimos (`*_cents`). Las fechas `desde`/`hasta` van en la zona horaria de la tienda.

| Herramienta | Alcance | Qué hace |
|---|---|---|
| `tienda` | lectura | Nombre, moneda, zona horaria, permisos de la conexión y recuentos |
| `buscar_productos` | lectura | Por título, handle o SKU y estado: precios, variantes y existencias |
| `ver_producto` | lectura | Producto por id o handle, con sus variantes (id, SKU, precio, existencias) |
| `existencias_bajas` | lectura | Variantes activas con existencias por debajo de un umbral |
| `buscar_pedidos` | lectura | Por número, email o cliente, estado de pago y preparación, y fechas |
| `ver_pedido` | lectura | Artículos, descuentos, envío, impuestos, totales, dirección y notas |
| `buscar_clientes` / `ver_cliente` | lectura | Ficha, gasto, pedidos y consentimiento de marketing |
| `listar_descuentos` | lectura | Estado, códigos, usos y resumen en español |
| `ver_tarifas_envio` | lectura | Tarifas de envío: id (el `shipping_rate_id` de la API), nombre, precio, países y compra mínima o máxima |
| `resumen_ventas` | lectura | Pedidos, subtotal, descuentos, envío, impuestos, total, reembolsado y los 5 productos más vendidos |
| `crear_descuento` | escritura | Por código o automático: importe en productos, en el pedido o envío gratis (compra X y llévate Y, desde el panel) |
| `cambiar_descuentos` | escritura | Activar o desactivar; **borrar pide confirmación** |
| `subir_imagen` | escritura | Imagen webp, png o jpg de hasta 2 MB en base64 → URL pública (ver abajo) |
| `importar_productos` | escritura · **confirmación** | CSV de Shopify, igual que Productos › Importar: la primera llamada enseña qué se crea, actualiza u omite |
| `ajustar_existencias` | escritura | Fija la cantidad disponible de una variante (ubicación principal) |
| `cambiar_precio` | escritura · **confirmación** | Precio y precio de comparación de una variante |
| `cambiar_estado_producto` | escritura · **confirmación** | Activo, borrador, oculto o archivado |
| `comentar_pedido` | escritura | Comentario interno en la cronología del pedido |
| `marcar_pedido_pagado` | escritura · **confirmación** | Registra un cobro manual |
| `listar_repartidores` | lectura | Repartidores con su estado, si ya han entrado en la app y sus entregas en curso |
| `ver_entregas_en_curso` | lectura | Pedidos con repartidor que aún no se han entregado: estado, repartidor y horas |
| `asignar_repartidor` | escritura · **confirmación** | Asigna o cambia el repartidor de un pedido a domicilio (por nombre o id). Le llega el aviso a su app |
| `desasignar_repartidor` | escritura · **confirmación** | Quita el repartidor de un pedido; el paso de entrega no cambia |

### `subir_imagen`

- La imagen se guarda en la base de datos de Konpify (tabla `uploaded_files`) y se sirve en `/api/medios/<id>.<ext>`, pública y con caché de un año. Esa URL no cambia: se usa en los productos, por ejemplo en la columna `Image Src` del CSV.
- Solo webp, png o jpg, comprobados por su cabecera (un SVG o un GIF se rechazan). Máximo 2 MB por imagen, 1000 imágenes y 200 MB por tienda.
- La misma imagen dos veces devuelve la misma URL (`ya_estaba: true`).
- El contenido viaja en base64 dentro de la conversación: cada 100 KB son unos 135.000 caracteres. Conviene subir webp ligeros (a 1000 px de ancho y calidad 80 suelen quedar en 50-150 KB).
- La URL usa el dominio con el que se conectó el MCP: conéctalo siempre a `https://konpify.vercel.app/api/mcp`, no a una vista previa.

### `importar_productos`

- Mismo formato y reglas que **Productos › Importar** (mismo código, en `src/lib/catalogo/importar.ts`).
- Primera llamada: no cambia nada y devuelve el resumen, hasta 100 productos con su acción (crear, actualizar u omitir), los errores por fila, los avisos y las columnas ignoradas, más el código de confirmación. El código está atado al CSV exacto y a `sobrescribir`: si cambia algo, hay que confirmar otra vez.
- Sin `sobrescribir`, un handle que ya existe se omite. Con él, se actualiza conservando los ids.
- Todo o nada: si un producto falla al guardarse, no se guarda ninguno. Los que tienen errores de formato se saltan y se avisa.
- Por el MCP, el CSV puede tener hasta unos 4 MB (el panel admite 5 MB).

Fuera a propósito (se hacen en el panel): reembolsos, cancelaciones, borrar productos o clientes, datos personales (RGPD), claves y miembros.

## Pruebas

- `tests/db/mcp.test.mts` (4 pruebas): alcances por tipo, la clave actúa como su creador, no se cruza con la API pública, solo el dueño las crea, revocar o dejar de ser miembro la invalida, y auditoría.
- Probado contra el servidor local el 2026-12-07:
  - `initialize`, `tools/list` (17 herramientas) y 401 sin clave;
  - las 6 lecturas principales;
  - crear un descuento y que rechace uno incompleto;
  - fijar existencias;
  - cambiar el precio en dos pasos, rechazando el código reutilizado con otro importe;
  - borrar un descuento con confirmación.
- `tests/imagen.test.mts` y `tests/db/archivos.test.mts`: tipo y medidas de png, jpg y webp, subida, repetición, rechazo de no imágenes y de quien no es de la tienda.
- Probado contra el servidor local el 2026-12-07 (bloque 3 de Banana's): `ver_tarifas_envio`, `subir_imagen` (la URL devuelve la imagen con caché de un año, la repetición da la misma URL y un SVG se rechaza) e `importar_productos` en dos pasos (cambiar `sobrescribir` invalida el código) creando un producto con dos variantes y la imagen subida.

## Pendiente

- **claude.ai y Claude Desktop** piden OAuth para los conectores remotos. Por ahora, con la cabecera `Authorization`, funciona en Claude Code y en los clientes que admiten cabeceras. El siguiente paso sería OAuth con Clerk.
- Herramientas para colecciones, borradores de pedido e informes del motor de Estadísticas.

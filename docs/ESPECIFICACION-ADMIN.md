# Especificación funcional del admin Shopify (solo lectura)

2026-11-29 ·

Tienda `drhpvw-01` («Heras | MERCADO CHINO»). Referencia para replicar partes del admin en una app académica (paleta negro, rojo y blanco). Todo se observó en solo lectura: no se guardó, creó ni editó nada. Lo no verificado figura como NO VISIBLE o SUPUESTO. Sin datos reales de clientes.

## MÓDULO: INICIO

### Pantalla: Inicio — ruta: `/`

**Estructura:** banda de métricas (Hoy · Todos los canales), saludo, campo de Sidekick (Recientes, «+», micrófono, voz) y tarjetas de recomendaciones y tareas.

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Sesiones | Métrica | — | 0 | Con minigráfico |
| Ventas totales | Métrica | — | 0 € |  |
| Pedidos | Métrica | — | 0 |  |
| Tasa de conversión | Métrica | — | — |  |
| Visitantes en vivo | Métrica | — | 0 |  |
| Tarjetas de recomendación | Tarjetas | — | Optimizar la tienda en España (0 de 7 tareas), método de pago de respaldo, puntos de retiro de Correos | Cada una con botón de acción |

**Acciones:** abrir cada tarjeta, escribir a Sidekick, cambiar rango o canal de las métricas (SUPUESTO).

**NO VISIBLE / SUPUESTOS:** selector de fechas, detalle de métricas y contenido interno de las tarjetas.

### Resumen de funciones

Métricas de ventas del día.

Lista de tareas de configuración.

Asistente Sidekick.

Recomendaciones.

## MÓDULO: PEDIDOS

### Pantalla: Lista de pedidos — ruta: `/orders`

**Estructura:** cabecera con «Exportar» y «Crear pedido» (primario); métricas de 30 días (Pedidos, Artículos pedidos, Reversiones de ventas, Pedidos preparados, Pedidos entregados); barra de vistas con buscador, filtros y selector de columnas; tabla o estado vacío «No se encontraron pedidos». Submenú: Borradores, Etiquetas de envío, Pedidos abandonados.

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Vista | Selector | — | Todos, «Solicitudes de devolución», vistas guardadas | Botón «Guardar» vista |
| Buscar y filtrar | Texto + filtros | — | NO VISIBLE |  |
| Columnas | — | — | SUPUESTO: nº pedido, fecha, cliente, canal, total, pago, preparación, artículos, entrega |  |

**Acciones:** Crear pedido, Exportar, guardar vista, borrar búsqueda y filtros. Acciones masivas: NO VISIBLE.

**Estados y validaciones:** estado vacío con filtros activos. Estados de pago y preparación: SUPUESTO.

**Relaciones con otras entidades:** Cliente, Productos (líneas), Borradores, Pedidos abandonados, Etiquetas de envío, Descuentos, Canales.

**NO VISIBLE / SUPUESTOS:** detalle de pedido (`/orders/<id>`, ruta SUPUESTO), Borradores, Etiquetas de envío, Pedidos abandonados.

### Pantalla: Crear pedido — ruta: `/draft_orders/new`

**Estructura:** bloques Cliente, Productos, Pago, Mercados; lateral con etiquetas.

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Cliente | Buscador / alta rápida | No (SUPUESTO) | «Busca o crea un cliente» |  |
| Productos | Botones | Sí, para calcular el total | «Agregar producto» / «Agregar artículo personalizado» |  |
| Subtotal | Moneda calculada | — | 0,00 € | Solo lectura |
| Descuento | Enlace | No | «Agregar descuento» |  |
| Envío | Enlace | No | «Agregar envío o entrega» |  |
| Impuesto estimado | Calculado | — | «No calculado» |  |
| Total | Moneda calculada | — | 0,00 € EUR |  |
| Mercados | Selector | — | España | Define la moneda |
| Etiquetas | Multiselección | No | «Busca o crea etiquetas» |  |

**Acciones:** agregar producto o artículo personalizado, descuento, envío, «Enviar factura», buscar o crear cliente. Guardar y cobrar: SUPUESTO.

**Estados y validaciones:** sin productos aparece «Agrega un producto para calcular el total y ver las opciones de pago». Otros estados del borrador: NO VISIBLE.

**Relaciones con otras entidades:** Cliente, Productos, Descuentos, Envío, Mercados, Impuestos; genera un pedido (SUPUESTO).

### Resumen de funciones

Listar pedidos con búsqueda y filtros.

Ver detalle y estados del pedido.

Crear pedido manual (cliente, productos, descuento, envío).

Vistas guardadas y columnas.

Enviar factura.

Exportar.

Borradores y pedidos abandonados.

Etiquetas de envío.

Métricas de 30 días.

## MÓDULO: PRODUCTOS

### Pantalla: Lista de productos — ruta: `/products`

**Estructura:** cabecera con «Ver como», «Importar», «Exportar», «Más acciones», «Agregar producto» (primario); métricas (tasa de ventas directas, días de inventario, análisis ABC, todas «Sin datos»); barra de vistas; tabla con casillas. Submenú: Colecciones, Inventario, Órdenes de compra, Transferencias, Tarjetas de regalo.

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Imagen | Miniatura | — | — |  |
| Producto | Texto (enlace) | — | — | Abre el editor |
| Estado | Etiqueta | — | Activo (Borrador, Archivado: SUPUESTO) |  |
| Inventario | Texto | — | «No se hace seguimiento del inventario» |  |
| Categoría | Texto | — | «Servicios empresariales», «Sin categoría» |  |
| Canales | Número | — | 3 |  |
| Tipo de producto | Texto | — | Vacío |  |
| Proveedor | Texto | — | «Mi tienda» |  |

**Acciones:** Agregar producto, Importar, Exportar, Ver como, Más acciones (NO VISIBLE), selección masiva, vistas guardadas.

**Estados y validaciones:** 9 productos, todos Activos.

**Relaciones con otras entidades:** Colecciones, Proveedor, Categoría, Canales, Inventario, Metacampos, Pedidos.

### Pantalla: Agregar producto — ruta: `/products/new`

**Estructura:** columna principal (Título, Descripción, Multimedia, Categoría, Precio, Inventario, Envío, Opciones, Metacampos, vista previa SEO) y lateral (Estado, Publicación, Organización, Plantilla de tema).

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Título | Texto | Sí (SUPUESTO) | — |  |
| Descripción | Texto enriquecido | No | Párrafo, negrita, cursiva, subrayado, color, alineación, enlace, imagen, vídeo, tabla, listas, HTML |  |
| Multimedia | Subida / selección | No | «Subir nuevo» / «Seleccionar existente» | Imágenes, vídeos, modelos 3D |
| Categoría | Selector | No | Taxonomía de Shopify | Determina impuestos y metacampos |
| Precio | Moneda (€) | Sí (SUPUESTO) | — | Despliega precio de comparación, unitario, cobrar impuesto (Sí), costo por artículo |
| Inventario con seguimiento | Interruptor | No | Cantidad por sucursal, SKU, código de barras, «Vender sin existencias» (Desactivado) |  |
| Envío | Interruptor | No | «Producto físico», paquete, peso, país de origen, código SA |  |
| Opciones | Acción | No | «Agrega opciones como talla o color» |  |
| Estado | Selector | Sí | Activo | Otros valores NO VISIBLE |
| Publicación | Canales | No | «Todos los canales» |  |
| Tipo, Proveedor | Selectores | No | Ninguna |  |
| Colecciones, Etiquetas | Multiselección | No | — |  |
| Plantilla de tema | Selector | No | «Producto predeterminado» |  |
| Metacampos | Campos | No | Entrega, Aviso, Subtítulo, Categorías, Qué incluye, Disclosures |  |

**Acciones:** guardar con barra contextual, Descartar, subir multimedia, añadir opciones, elegir canales.

**Estados y validaciones:** barra «Cambios no guardados | Descartar | Guardar». Validaciones concretas: SUPUESTO (título obligatorio).

**Relaciones con otras entidades:** Colecciones, Proveedor, Categoría, Canales, Inventario, Metacampos, Plantilla, SEO.

### Pantalla: Agregar colección — ruta: `/collections/new`

**Estructura:** migas «Colecciones / Agrega una colección»; imagen, título, «3 canales», plantilla «Colección predeterminada», descripción enriquecida, «Artículos de la colección (0)», bloque SEO con URL; lateral con tipo (Productos), «Agregar condición» y «Agregar productos».

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Imagen | Subida | No | — |  |
| Título | Texto | Sí (SUPUESTO) | — |  |
| Descripción | Texto enriquecido | No | — |  |
| Tipo de colección | Selector | Sí | Productos (manual o automática: SUPUESTO) |  |
| Condiciones | Reglas | No | Campo + operador + valor | Puede usar metacampos habilitados |
| Productos | Selector | No | «Agregar productos» | Asignación manual |
| SEO | Título, descripción, URL | No | «Editar» |  |

**Acciones:** agregar imagen, condición, productos, editar SEO, guardar con barra contextual.

**Estados y validaciones:** estado vacío con contador 0. Reglas de validación: NO VISIBLE.

**Relaciones con otras entidades:** Productos, Metacampos, Canales, Plantilla de tema.

**NO VISIBLE / SUPUESTOS:** la lista de colecciones (`/collections` redirige a la única, «Proveedores»); Transferencias (solo el nombre); Inventario, Órdenes de compra y Tarjetas de regalo (solo el nombre).

### Resumen de funciones

Listar y buscar productos.

Crear y editar producto (título, descripción, multimedia, precio).

Estado y publicación por canal.

Organización: tipo, proveedor, colecciones, etiquetas.

Inventario y envío.

Variantes y opciones.

Metacampos y SEO.

Colecciones manuales y por condiciones.

Importar y exportar.

Inventario, órdenes de compra, transferencias y tarjetas de regalo.

## MÓDULO: CLIENTES

### Pantalla: Lista de clientes — ruta: `/customers`

**Estructura:** cabecera, barra de vistas con buscador y tabla. Submenú: Segmentos, Empresas. Ejemplos con [nombre], [email], [dirección].

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Nombre del cliente | Texto | — | [nombre] |  |
| Nota | Texto | — | — |  |
| Suscripción por email | Etiqueta | — | Suscrito / No suscrito (SUPUESTO) |  |
| Ubicación | Texto | — | [ciudad, país] |  |
| Pedidos | Número | — | — |  |
| Importe gastado | Moneda | — | — |  |
| Fecha de actualización del cliente | Fecha | — | — |  |

**Acciones:** guardar vista, buscar y filtrar, seleccionar todos. Acciones masivas: NO VISIBLE.

**Estados y validaciones:** NO VISIBLE.

**Relaciones con otras entidades:** Pedidos, Direcciones, Segmentos, Marketing, Metacampos de cliente.

### Pantalla: Nuevo cliente — ruta: `/customers/new`

**Estructura:** «Descripción general del cliente», «Dirección predeterminada», «Información fiscal»; lateral con Notas y Etiquetas.

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Nombre, Apellido | Texto | No (SUPUESTO) | [nombre], [apellido] |  |
| Idioma | Selector | Sí | «Español [Predeterminado]» | Idioma de las notificaciones |
| Correo electrónico | Texto | Email o teléfono (SUPUESTO) | [email] |  |
| Número de teléfono | Prefijo + texto | Ídem | España (+34) |  |
| Acepta marketing por email / SMS / WhatsApp | Casillas | No | Desmarcadas, desactivadas sin contacto | Aviso de pedir permiso |
| Dirección predeterminada | Subformulario | No | «Agregar dirección» | [dirección] |
| Número de IVA | Texto | No | — | Un IVA válido aplica exención de cobro revertido |
| Notas | Texto | No | Privadas |  |
| Etiquetas | Multiselección | No | «Agregar etiquetas» |  |

**Acciones:** guardar con barra contextual, agregar dirección, notas, etiquetas.

**Estados y validaciones:** casillas de marketing habilitadas según el contacto (SUPUESTO); validación de email y teléfono (SUPUESTO).

**Relaciones con otras entidades:** Pedidos, Marketing, Dirección y fiscalidad, Segmentos, Empresas.

**NO VISIBLE / SUPUESTOS:** detalle de cliente existente, editor de segmentos (consulta tipo ShopifyQL, visto en una primera pasada), pantalla Empresas.

### Resumen de funciones

Listar y buscar clientes.

Alta de cliente con contacto, idioma y dirección.

Consentimientos de marketing.

Detalle del cliente e historial de pedidos.

Segmentos.

Datos fiscales (IVA).

Notas y etiquetas.

Importar y exportar.

## MÓDULO: CONFIGURACIÓN → DATOS PERSONALIZADOS

### Pantalla: Metacampos y metaobjetos — ruta: `/settings/custom_data`

**Estructura:** menú de configuración a la izquierda; sección «Definiciones de metacampos» (lista por entidad con contador) y «Definiciones de metaobjetos» (tabla con buscador, ordenar y «Agregar definición»).

**Campos / columnas / filtros:**

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Entidad | Fila enlace + contador | — | Productos 5, Pedidos 1, y 0 en Variantes, Colecciones, Clientes, Pedidos preliminares, Empresas, Sucursales de la empresa, Sucursales, Transferencias, Páginas, Blogs, Artículos del blog, Mercados, Tiendas | Contador = nº de definiciones |
| Definición de metaobjeto | Tabla | — | Nombre / Agregado por / Entradas | «Knowledge Base Facts», de Shopify, 11 entradas |

### Pantalla: Agregar definición de metacampo — ruta: `/settings/custom_data/product/metafields/create`

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Nombre | Texto | Sí | — | Genera identificador «espacio.clave» |
| Descripción | Texto | No | — |  |
| Tipo | Selector | Sí | Texto (una línea / multilínea), Entero, Decimal, Verdadero o falso, Fecha, referencias y otros | Visto con «Entero» |
| Uno / Lista | Selector | Sí | Un valor / Lista de valores |  |
| Validación | Según tipo | No | Entero: Mín., Máx., «Solo valores únicos» |  |
| Opciones | Interruptores | No | Filtrar productos en Admin API; usar como condición en colecciones; acceso API Storefront (activado); filtrar o agrupar en Informes |  |

**Estados y validaciones:** barra «Cambios no guardados | Descartar | Guardar»; se descartó.

### Pantalla: Detalle de definición de metaobjeto — ruta: `/settings/custom_data/metaobjects/<tipo>`

**Estructura:** cabecera con «Agregar entrada», «Ver 11 entradas» y «Más acciones» (solo «Eliminar metaobjeto»); bloques Nombre y Tipo (solo lectura), Descripción, Campos, Opciones del metaobjeto y Opciones del campo.

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| External ID | Identificación | No | — |  |
| Published | Verdadero o falso | Sí | — |  |
| Category, Source | Lista de opciones (texto) | No | — |  |
| Title | Texto de una línea | Sí | — | Nombre para mostrar |
| Value String | Texto multilínea | No | — |  |
| Value String List | Lista de texto | No | — |  |
| Value Boolean / Value Number | Verdadero o falso / Decimal | No | — |  |
| Value Reference / References | Texto (uno / lista) | No | — | Referencias tipo `shopify://shop/address` |
| Suggested… y Suggestion State | Igual que los anteriores | No | — |  |

**Opciones del metaobjeto (interruptores):** Estados activo y borrador, Traducciones, Publicar entradas como páginas web, Acceso a la API de tiendas online, Acceso a la API de cuentas de cliente, Filtrar o agrupar en Informes (todos apagados en esta definición). **Opciones del campo:** Nombre para mostrar (Title), Mostrar miniatura (Selección automática), Campos usados para filtrar.

### Pantalla: Agregar definición de metaobjeto — ruta: `/settings/custom_data/metaobjects/create`

| Nombre | Tipo | Obligatorio | Opciones/valores | Notas |
|---|---|---|---|---|
| Nombre | Texto | Sí | Ej. «Venta adicional en carrito», «Colores de tela» | Genera «Tipo» |
| Descripción | Acción | No | «Agregar descripción» |  |
| Campos | Lista ordenable | Sí (≥1) | Etiqueta + Uno/Lista + tipo de campo | «Agregar campo» |
| Opciones del metaobjeto | Interruptores | No | Por defecto: Estados activo y borrador ON, Traducciones ON, Publicar como páginas web OFF, API tiendas online ON, API cuentas de cliente OFF |  |
| Opciones del campo | Selectores | No | Nombre para mostrar (Generado automáticamente), Mostrar miniatura, Campos usados para filtrar |  |

### Pantallas: Lista de entradas y Agregar entrada — rutas: `/content/metaobjects/entries/<tipo>` y `.../new`

**Estructura:** lista con selector de definición, «Gestionar definición», «Agregar entrada», buscador, columnas y 11 filas (Nombre para mostrar, External ID, Published, Category, Source, Value Boolean, Value Number, Value Reference…). El formulario tiene un campo por fila («+ Agregar» o conmutador Falso/Verdadero) y, a un lado, el identificador automático.

**Estados y validaciones:** Published y Title obligatorios.

**Relaciones con otras entidades:** los metacampos cuelgan de entidades (Producto, Pedido…). Una referencia a metaobjeto es SUPUESTO. Las entradas se publican como páginas web o por API según los interruptores.

**NO VISIBLE / SUPUESTOS:** detalle de metacampos ya existentes (5 en Productos, 1 en Pedidos), edición de una entrada, estados activo/borrador, límites de campos y caracteres.

### Resumen de funciones

Definir metacampos por entidad (nombre, tipo, uno/lista, validación).

Definir metaobjetos con campos tipados.

Crear y editar entradas.

Acceso a la API de tiendas online y de cuentas de cliente.

Filtros en colecciones, Admin API e Informes.

Estados activo/borrador.

Traducciones.

Publicar entradas como páginas web.

Referencias entre objetos.

## MÓDULO: MENÚ GENERAL Y PATRONES DE DISEÑO

### Pantalla: Barra lateral global — ruta: todas

**Estructura (de arriba abajo):** buscador global (⌘K); Inicio; Pedidos (Borradores, Etiquetas de envío, Pedidos abandonados); Productos (Colecciones, Inventario, Órdenes de compra, Transferencias, Tarjetas de regalo); Clientes (Segmentos, Empresas); Crecimiento; Descuentos; Contenido (Metaobjetos, Archivos, Menús, Artículos del blog); Mercados; Finanzas; Informes y estadísticas; Canales de ventas (Tienda online, Point of Sale); Apps; pie con Configuración, selector de tienda y campana de notificaciones.

**Configuración (menú propio):** General, Plan, Facturación, Usuarios, Pagos, Pago, Cuentas de cliente, Envío y entrega, Impuestos y aranceles, Sucursales, Apps, Canales de ventas, Dominios, Eventos del cliente, Notificaciones, Metacampos y metaobjetos, Idiomas, Privacidad del cliente, Políticas. No se entró en Plan, Facturación, Usuarios, Pagos, Apps ni Dominios.

### Patrones de diseño (sin colores exactos)

**Barra superior de página:** botón atrás, icono y título o migas; una sola acción primaria oscura a la derecha y el resto secundarias.

**Barra lateral:** fondo oscuro con texto claro, elemento activo resaltado y submenús bajo el activo. En Configuración se sustituye por un menú propio con buscador y botón de volver.

**Listas:** métricas arriba, barra de vistas con buscador, filtros y columnas, tabla con casillas y estado vacío con «Borrar búsqueda y filtros».

**Formularios:** columna principal en tarjetas y columna lateral con estado y organización; interruptores para opciones binarias.

**Cambios no guardados:** barra contextual con «Descartar» y «Guardar».

**Estados:** insignias en pastilla (Activo, Verdadero/Falso).

**Sidekick:** campo flotante inferior con «+», micrófono y voz.

**Acciones destructivas:** «Eliminar» en rojo dentro de «Más acciones».

**NO VISIBLE / SUPUESTOS:** contenido de Crecimiento, Descuentos, Mercados, Finanzas, Informes, Tienda online y POS; menús de Sidekick; comportamiento móvil.

### Resumen de funciones

Navegación principal con submenús.

Buscador global.

Patrón lista → detalle → edición.

Barra contextual de guardado.

Estados vacíos.

Vistas guardadas y selector de columnas.

Menú de Configuración independiente.

Notificaciones y selector de tienda.

Asistente Sidekick.

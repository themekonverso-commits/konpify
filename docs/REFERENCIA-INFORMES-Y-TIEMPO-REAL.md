# Informes, estadísticas y vista en tiempo real del admin de referencia

Observado el **2026-11-29** en el admin de una tienda real del usuario (Vertecare), en **solo lectura**
desde Chrome: páginas, textos de la interfaz y peticiones de red. No se cambió nada en la tienda.

Sirve para replicar la **función y la estructura** en Konpify. No se copia código, textos ni marca:
los nombres de métricas e informes son vocabulario de negocio genérico, y las definiciones de Konpify
se redactan con palabras propias. Los datos de la tienda observada no se guardan aquí.

---

## 1. Arquitectura observada

| Pieza | Cómo funciona |
|---|---|
| Lenguaje de consulta | **Todo informe y toda tarjeta es una consulta ShopifyQL**: `FROM <dataset> SHOW <métricas> WHERE … GROUP BY <dimensiones> WITH TOTALS SINCE <inicio> UNTIL <fin> ORDER BY … LIMIT … VISUALIZE <métrica> TYPE <tipo>`. La consulta completa viaja en la URL del informe (`?ql=`) |
| Ejemplo | «Ventas totales por producto»: `FROM sales SHOW net_items_sold, gross_sales, discounts, sales_reversals, net_sales, taxes, total_sales WHERE product_title IS NOT NULL GROUP BY product_title, product_vendor, product_type WITH TOTALS SINCE startOfDay(-30d) UNTIL today ORDER BY total_sales DESC LIMIT 1000 VISUALIZE total_sales TYPE horizontal_bar` |
| API | Una sola operación (`AnalyticsShopifyQlQuery`, POST) ejecuta cualquier consulta. El panel se define con `MetricDashboardByAdminSurfaceQuery` (superficie `ANALYTICS`) |
| Tiempo real | **Sondeo**, no conexión permanente: cada tarjeta vuelve a lanzar su consulta más o menos **cada 10 s** (≈10 consultas cada 20 s) |
| Definiciones | Cada métrica muestra al pasar el ratón un título, una explicación y, cuando es un cálculo, su **fórmula** (p. ej. «Tasa de conversión = sesiones que completaron el pago / sesiones») |

**Consecuencia para Konpify:** el corazón es un **motor de consultas declarativo** (conjunto de datos +
métricas + dimensiones + filtros + rango + comparación + visualización) que compila a SQL seguro.
El panel, los informes y el tiempo real son vistas de ese mismo motor.

---

## 2. «Informes y estadísticas» (panel)

**Controles de cabecera:** rango de fechas, comparación, moneda, «Se actualizó hoy a las HH:MM»,
«Nueva exploración» y la opción de personalizar el panel.

- **Rango de fechas:** Hoy · Ayer · Últimos (submenú: días, semanas, meses) · Periodo hasta la fecha
  (semana, mes, trimestre, año) · campañas de temporada (BFCM) · Trimestres · Rango personalizado.
  Calendario de dos meses con campos «desde → hasta», y Cancelar / Aplicar.
- **Comparación:** Sin comparación · Periodo anterior (se muestra como «Ayer» si el rango es «Hoy») ·
  Año anterior · Año anterior (mismo día de la semana) · Personalizado.

**Tarjetas, en orden** (definición resumida con palabras propias; fórmula cuando la hay):

| # | Tarjeta | Qué mide | Fórmula / forma |
|---|---|---|---|
| 1 | Ventas brutas | Ingresos antes de descuentos y devoluciones | KPI + minigráfica |
| 2 | Tasa de clientes habituales | % de clientes con pedido que ya habían comprado | clientes habituales / clientes |
| 3 | Pedidos preparados | Pedidos marcados como preparados | KPI + minigráfica |
| 4 | Pedidos | Pedidos de todos los canales | KPI + minigráfica |
| 5 | Ventas totales a lo largo del tiempo | Lo gastado: subtotal, impuestos, envío, reversiones, descuentos, cargos | ventas netas + cargos adicionales + aranceles + envío + impuestos. **Línea con periodo de comparación punteado** |
| 6 | Desglose de ventas totales | Cascada contable | Ventas brutas, Descuentos, Reversiones de ventas, **Ventas netas**, Cargos de envío, Cargos por devolución, Impuestos, **Ventas totales**, con su variación |
| 7 | Sesiones a lo largo del tiempo | Sesiones en la tienda online | Línea |
| 8 | Ventas totales por canal de ventas | Ventas totales por canal | Barras horizontales |
| 9 | Valor medio del pedido a lo largo del tiempo | Valor medio teniendo en cuenta descuentos | (ventas brutas − descuentos) / pedidos. Línea |
| 10 | Tasa de conversión a lo largo del tiempo | % de sesiones que terminan en compra | sesiones que completaron el pago / sesiones |
| 11 | Ventas totales por producto | Ranking de productos | Barras horizontales |
| 12 | Desglose de la tasa de conversión | Embudo | sesiones → con carrito → llegaron al pago → completaron el pago |
| 13 | Sesiones por tipo de dispositivo | Móvil / escritorio / tableta | Barras o anillo |
| 14 | Sesiones por ubicación | País · región · ciudad | Barras horizontales |
| 15 | Ventas totales por referente social | Ventas de redes sociales por red | Barras |
| 16 | Sesiones por fuente social | Sesiones de redes sociales por red | Barras |
| 17 | Sesiones por página de destino | Primera página de la visita (tipo · ruta) | Barras |
| 18 | Rendimiento por canal de marketing | Ventas, sesiones, gasto y ROAS por canal (atribución último clic no directo) | Tabla |
| 19 | Análisis de cohorte de clientes | Recompra por mes de primera compra | Tabla de cohortes Mes 0…Mes N |

Cada gráfica tiene «Ver datos» (tabla paginada del mismo gráfico) y navegación por teclado.

---

## 3. Informes

**Lista:** buscador, columnas Nombre · Categoría · Última visualización · Creado por, orden, fijar
(alfiler), paginación de 50 (atajos J/K). **≈194 informes** predefinidos en 14 categorías:

| Categoría | Nº | Ejemplos |
|---|---|---|
| Adquisición | 6 | Sesiones a lo largo del tiempo; por fuente social; por referente; por ubicación; Visitantes a lo largo del tiempo; **Visitantes ahora mismo** |
| Clientes | 11 | RFM (análisis y lista); cohortes; de una sola compra; habituales; nuevos a lo largo del tiempo; nuevos vs habituales; por ubicación; niveles de gasto previstos; tasa de habituales; ventas de clientes nuevos |
| Comportamiento | 16 | Búsquedas (por consulta, sin clics, sin resultados); desglose y tasa de conversión; conversión en el pago; tasa de rebote; sesiones por página de destino y por dispositivo; recomendaciones |
| Finanzas | ~41 | Resumen de finanzas; desglose de ventas totales y de beneficio bruto; impuestos; ventas brutas/netas/totales por pedido; descuentos, envío y reversiones por pedido; coste de bienes; pagos (por pasarela, forma de pago…); disputas y contracargos; tarjetas regalo y crédito en tienda |
| Fraude | 9 | Canceladas por fraude; contracargos; pagos de alto riesgo; tasa de aceptación |
| Inventario | 20 | Ajustes por cantidad; análisis ABC; días de inventario restante; % vendido; tasa de ventas directas; instantánea y valor a fin de mes; vendido diariamente por producto; órdenes de compra y transferencias |
| Margen de beneficios | 3 | Beneficio bruto por producto, por variante y por sucursal |
| Marketing | 8 | Rendimiento por canal y por campaña; ventas por ruta de canales; mediana de puntos de contacto y de tiempo hasta la compra |
| Pedidos | 25 | Artículos comprados juntos; artículos pedidos a lo largo del tiempo; artículos y cantidad revertidos; pedidos preparados y entregados; tiempos pedido→envío→entrega; entrega a tiempo; zonas con más pedidos; principales productos devueltos |
| Rendimiento | 9 | Core Web Vitals (CLS, INP, LCP) a lo largo del tiempo, por tipo de página y por URL |
| Ventas | 36 | Ventas totales/brutas/netas a lo largo del tiempo y por canal, producto, variante, proveedor, referente, moneda, ubicación de facturación, código de descuento, cliente; valor medio del pedido; patrones semanales; clientes nuevos vs habituales; reversiones; suscripciones; paquetes |
| Ventas en tienda física | 8 | POS por miembro del equipo, producto, proveedor, tipo, variante y sucursal |

**Pantalla de un informe:**
- Cabecera: migas, nombre, «Se actualizó…», **Activar actualización automática**, **Más acciones**
  (Exportar, Imprimir, Eliminar), Anotaciones, mostrar/ocultar Controles.
- Mismos controles de fecha, comparación y moneda que el panel.
- **Editor de la consulta** plegable con resumen («119,84 € Ventas totales · 6 métricas») y una caja
  para refinar la consulta en lenguaje natural (asistente).
- **Visualización** + **tabla** con fila «Resumen» (totales), columnas ordenables y selector de columnas.
- **Panel de controles**: modo Libre / Cohortes; Métricas (+); Dimensiones (+); Visualización
  (tipo + «Elementos mostrados» ±); Filtros (+).
- **Tipos de visualización (~20):** mapa de burbujas, mapa de árbol, cascada, mapa de calor de
  calendario, proyección solar, burbujas, dispersión, radar, barras y líneas, línea, áreas, vertical
  simple/apilado/agrupado, horizontal simple/apilado/agrupado, lista por métrica, lista por dimensión,
  mostrar métrica (KPI), con buscador, orden y modo «Recomendado».

---

## 4. Vista en tiempo real

Página propia con **panel de tarjetas a la izquierda** y **globo 3D de puntos a la derecha**.

| Tarjeta | Ventana | Qué mide |
|---|---|---|
| Visitantes ahora mismo | **Últimos 5 minutos** | Personas navegando en la tienda online |
| Ventas totales | **Desde la medianoche** | Misma fórmula que el panel, con minigráfica |
| Sesiones | Hoy | Sesiones, con minigráfica |
| Pedidos | Hoy | Pedidos de todos los canales, con minigráfica |
| Comportamiento de clientes | **Últimos 10 minutos** | Tres columnas: **Carritos activos** (sesiones con artículos en el carrito), **En el pago** (llegaron a la página de pago), **Compras realizadas** (completaron el pago) |
| Sesiones por ubicación | Hoy | País · región · ciudad, barras |
| Clientes nuevos vs habituales | Hoy | Número de cada uno |
| Ventas totales por producto | Hoy | Ranking |

**Mapa:** globo terráqueo de puntos que gira; marcadores de **Pedidos** y de **Visitantes en este
momento** con leyenda; buscador de ubicación; mostrar/ocultar; **cambiar a vista de mapa plano**;
pantalla completa; acercar y alejar. En Konpify irá **en rojo de marca, no en azul**.

**Actualización:** sondeo de cada tarjeta cada ~10 s.

---

## 5. Qué necesita Konpify para replicarlo

| Hace falta | Estado en Konpify | Qué falta |
|---|---|---|
| Sesiones con dispositivo, referente, UTM, página de destino | Sí (bloque 8) | Clasificar el referente (social, buscador, directo, email) y guardar la página de destino tipada |
| **Ubicación de la sesión** | No | País, región, ciudad y coordenadas **aproximadas** derivadas al vuelo de las cabeceras de geolocalización del alojamiento (Vercel), **sin guardar la IP** |
| Carrito activo / en el pago / compra | Parcial (`reached_cart`, `reached_checkout`, `order_id`) | Evento `cart_updated` con nº de artículos y `last_seen_at` por fase; ventanas de 5 y 10 min |
| Ventas por canal, producto, variante, proveedor, descuento, cliente, ubicación | Datos en pedidos | Motor de consultas |
| Pedidos preparados, tiempos de preparación | Sí (bloque 7) | Motor de consultas |
| Clientes nuevos / habituales, cohortes, RFM | Datos en pedidos y clientes | Motor de consultas |
| Inventario (ajustes, días restantes, vendido por día) | `inventory_adjustments` | Motor de consultas |
| Descuentos, cargos, aranceles | Descuentos: no existen aún | Se muestran a 0 hasta que existan |
| POS, fraude, pagos/disputas, Shop Pay, Core Web Vitals, suscripciones, paquetes, búsquedas | No existen en Konpify | **Fuera de alcance** (ver el plan) |

---

## 6. Plan de réplica (aprobado el 2026-11-29)

### Decisiones

1. **Motor de consultas propio y declarativo**, no un lenguaje de texto. Un informe es un objeto:
   `{ conjunto, métricas[], dimensiones[], filtros[], rango, comparación, orden, límite, visualización }`.
   Se valida con Zod contra un **registro cerrado** de métricas y dimensiones por conjunto de datos y
   se compila a SQL con parámetros (nunca se concatena texto del usuario). Viaja en la URL igual que
   en la referencia. Un lenguaje tipo texto se puede añadir encima más adelante.
2. **Conjuntos de datos:** `ventas` (líneas de pedido), `pedidos`, `sesiones`, `clientes`, `inventario`.
   Cada métrica lleva nombre, explicación propia y fórmula visible, como en la referencia.
3. **Ubicación sin IP:** país, región, ciudad y coordenadas redondeadas a 1 decimal (~10 km), leídas
   de las cabeceras de geolocalización del alojamiento en cada evento. La IP no se guarda en ningún
   sitio. En local no hay cabeceras: la ubicación queda «Desconocida» (o simulada en la tienda de
   ejemplo). Sigue haciendo falta el consentimiento de la tienda (ya obligatorio en `POST /events`).
4. **Tiempo real por sondeo cada 10 s**, como la referencia. Supabase Realtime se puede añadir
   cuando exista el proyecto, sin cambiar las pantallas.
5. **Globo:** librería `cobe` (MIT, ~5 KB, WebGL, globo de puntos con marcadores) en **rojo de marca**
   (puntos de tierra en rojo suave, marcadores de visitantes en `#DE2A2A`, pedidos en tinta).
   Mapa plano alternativo en SVG propio. Sin teselas ni servicios externos.
6. **Alcance:** de los ≈194 informes, se replican **los ≈70 cuyos datos existen en Konpify** (Ventas,
   Pedidos, Clientes, Adquisición, Comportamiento, Inventario, Margen, Finanzas básicas y Marketing por
   canal). Quedan fuera POS, fraude, pagos y disputas de pasarela, Shop Pay, Core Web Vitals,
   suscripciones, paquetes, búsquedas internas y agentes de IA, porque Konpify no tiene esos datos.

### Fases (con confirmación entre fases)

| Fase | Qué entrega |
|---|---|
| A · Datos de sesión (**hecha el 2026-11-29**) | Migración: ubicación aproximada, fuente clasificada (social, buscador, email, directo, referente), página de destino tipada, evento `cart_updated` y vistas de producto. `POST /events` ampliado y la tienda de ejemplo enviando eventos de carrito y pago. Pruebas de privacidad (sin IP en ninguna tabla) |
| B · Motor de consultas (**hecha el 2026-11-29**, ver `docs/INFORMES.md`) | Registro de conjuntos, métricas (con fórmula) y dimensiones; compilador a SQL con periodo de comparación y totales; pruebas de cada métrica contra datos sembrados |
| C · Pantalla de informe (**hecha el 2026-11-29**) | Rango de fechas con todos los atajos y calendario doble, comparación (4 modos), editor de controles (métricas, dimensiones, filtros, visualización, elementos mostrados), tabla con «Resumen» y columnas ordenables, exportar CSV, imprimir, actualización automática. Visualizaciones: línea, áreas, barras verticales y horizontales (simple, apilada, agrupada), KPI, lista por métrica y por dimensión, tabla |
| D · Catálogo (**hecha el 2026-11-29**) | Lista de informes con buscador, categorías, última visualización, fijar y paginación; los ≈70 informes predefinidos; guardar informes propios |
| E · Panel de estadísticas (**hecha el 2026-11-29**) | Las 19 tarjetas con su definición y fórmula al pasar el ratón, «Ver datos» en cada gráfica, cohortes y desglose de ventas |
| F · Tiempo real (**hecha el 2026-11-29**) | Tarjetas (visitantes 5 min, ventas desde medianoche, sesiones y pedidos de hoy, carritos activos / en el pago / compras en 10 min, ubicación, nuevos vs habituales, productos), globo rojo con marcadores, mapa plano, buscador de ubicación, pantalla completa y sondeo de 10 s |
| G · Visualizaciones avanzadas (**hecha el 2026-11-29**) | Mapa de calor de calendario, cascada, mapa de árbol, dispersión, embudo y RFM (conjunto «Clientes RFM», cuadrícula de 8 segmentos y lista) |

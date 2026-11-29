# Motor de informes (Estadísticas · fase B)

Plan completo en `docs/REFERENCIA-INFORMES-Y-TIEMPO-REAL.md`. Código en `src/lib/informes/`:

| Archivo | Qué hace |
|---|---|
| `registro.ts` | Registro **cerrado** de conjuntos de datos, métricas (nombre, explicación, fórmula, formato y SQL) y dimensiones (SQL, etiquetas de los códigos y texto del valor vacío) |
| `motor.ts` | Valida el informe (Zod), lo compila a SQL con parámetros, lo ejecuta (actual + comparación + totales) y rellena los huecos de tiempo. Puro: recibe un `Ejecutor` |
| `servidor.ts` | Lo ejecuta para la tienda activa, como el usuario de la sesión (RLS) |

Rutas: `POST /api/panel/informes` (cuerpo: el informe en JSON) y **Estadísticas › Informes** (`/estadisticas/informes`), un banco de pruebas con todo en la URL. La pantalla de informe completa es la fase C.

## Un informe

```json
{
  "conjunto": "ventas",
  "metricas": ["ventas_totales", "pedidos"],
  "dimensiones": ["dia"],
  "filtros": [{ "dimension": "canal", "operador": "es", "valores": ["web"] }],
  "desde": "2026-11-01", "hasta": "2026-11-30",
  "comparar": "periodo_anterior",
  "orden": { "campo": "ventas_totales", "dir": "desc" },
  "limite": 100
}
```

- `comparar`: `no`, `periodo_anterior` (mismos días justo antes), `ano_anterior` (el 29 de febrero pasa al 28) o `{ "desde", "hasta" }`.
- Operadores de filtro: `es`, `no_es`, `contiene`, `no_contiene` (sin comodines: `%` y `_` se buscan literalmente), `vacio`, `no_vacio`.
- Límites: hasta 15 métricas, 3 dimensiones (una de tiempo como mucho), 10 filtros, 2 años de rango (31 días por horas) y 1.000 filas.
- Las fechas son días de calendario en la zona horaria de la tienda.

## Reglas del motor

- **Seguridad**: solo se aceptan identificadores del registro; los valores van siempre como parámetros (`$5`, `$6`…; los filtros de lista como JSON). Además corre como el usuario: RLS impide ver otra tienda aunque se pida su id (probado).
- **Totales** con su propia consulta: no dependen del límite de filas.
- **Sin datos**: una suma o un recuento vale 0; una media o un cociente vale «—» (`esCociente`).
- **Series de tiempo** (una sola dimensión de tiempo): se rellenan todas las cubetas del periodo con 0 y la comparación se alinea **por posición** (el día 1 con el día 1). Con más dimensiones, se alinea por posición de la cubeta y el resto de valores.
- **Ventas** es un libro de movimientos, como en la referencia: una fila por artículo (fecha del pedido), otra por pedido con envío e impuestos, y otra por reembolso (negativa, en su fecha). Fuera los pedidos de prueba y los cancelados. Con precios con IVA incluido, las ventas brutas incluyen el IVA (Konpify no reparte el impuesto por artículo) y `Ventas totales` solo suma los impuestos que se añaden al precio. El coste es el **actual** de la variante (no se guarda el coste en el momento de la venta).
- **Una sola definición de ventas en todo el panel** (desde la fase E): Inicio, Estadísticas, Vista en tiempo real e Informes usan este motor. Un pedido cuenta el día que se hace aunque esté pendiente de pago (filtra por `estado_pago` si quieres solo lo pagado). Antes el Inicio contaba lo cobrado y las cifras no coincidían.

Pruebas: `tests/informes.test.mts` (validación, parámetros, periodos, cubetas, etiquetas) y `tests/db/informes.test.mts` (cada métrica contra datos sembrados, filtros, series con comparación, límite y aislamiento entre tiendas).

## Pantalla de informe (fase C)

**Estadísticas › Informes** (`/estadisticas/informes`). Piezas en `src/components/informes/` y lógica pura en `src/lib/informes/vista.ts` (probada en `tests/vista.test.mts`):

| Pieza | Qué hace |
|---|---|
| `pantalla-informe.tsx` | Estado del informe en la URL (`?q=` = JSON en base64url, se puede guardar o compartir), carga con `POST /api/panel/informes` (cancela la petición anterior), tabla ordenable con fila «Resumen» y variación, exportar CSV, imprimir y «Actualizar cada minuto» (pausado con la pestaña oculta) |
| `selector-fechas.tsx` | 13 atajos (los relativos, como «Últimos 30 días», se recalculan cada día desde el «hoy» de la tienda) y calendario doble con selección de dos clics; días futuros desactivados |
| `selector-comparacion.tsx` | Sin comparación, periodo anterior, año anterior o personalizado |
| `editor.tsx` | Hoja lateral que aplica al momento: conjunto, métricas (añadir con buscador, ordenar, quitar), hasta 3 dimensiones (una de tiempo), filtros (valores por etiqueta o texto), visualización y qué mostrar |
| `grafica.tsx` | Línea, áreas, barras verticales y horizontales (simples, agrupadas o apiladas), cifras destacadas y listas, sin librerías |

Reglas de la gráfica (guía de dataviz):

- **Un solo eje**: solo entran las métricas con la unidad Y el tipo de la primera (sumas con sumas, medias con medias); las demás se quedan en la tabla y se dice. Con dos dimensiones, la primera métrica repartida por la segunda: las 6 mayores y «Otros» (solo si se puede sumar).
- **Paleta categórica** validada con el script de dataviz sobre blanco (pasa todas las comprobaciones; tres tonos por debajo de 3:1, así que siempre hay leyenda y tabla): `#de2a2a #2a78d6 #1baf7a #eda100 #6250d6 #e87ba4 #008300`. El rojo de marca va primero; el orden es fijo.
- La comparación se dibuja solo con una serie (punteada en `#ee8f8f`); en barras, como barra al lado.
- El 0 siempre dentro del eje (las devoluciones son negativas). Si la primera dimensión es de tiempo, el eje sale completo aunque haya horas o días sin datos (`ejeTiempo` del resultado).
- Los textos de fechas se construyen a mano (`textoRango`): `Intl.formatRange` da espacios distintos en Node y en el navegador y rompía la hidratación.
- El catálogo que recibe el navegador (`catalogo()`) no lleva SQL; las fechas viven en `fechas.ts` para que la pantalla no arrastre el registro. Comprobado en el build: ningún archivo del navegador contiene SQL.

CSV (`csvDeResultado`): `;`, coma decimal, BOM, importes en unidades y porcentajes en tanto por cien, resumen primero y una columna «· comparación» por métrica; las celdas que empiezan por `=` se neutralizan.

## Lista de informes y guardados (fase D)

- **Estadísticas › Informes** (`/estadisticas/informes`): todos los informes en una tabla con chincheta para fijar, nombre y descripción, categoría, «Última visualización» (ordenable) y «Creado por» (Konpify, Tú o Tu equipo). Pestañas: Todos, Fijados, Personalizados y las 8 categorías. Buscador sin tildes ni mayúsculas. 25 por página. Los fijados van siempre arriba. Todo en la URL (`?buscar=`, `?cat=`, `?orden=vista`, `?p=`), renderizado en el servidor.
- **82 informes predefinidos** en `src/lib/informes/predefinidos.ts` (Ventas 19, Finanzas 11, Pedidos 15, Clientes 9, Adquisición 11, Comportamiento 8, Marketing 4, Inventario 5). Una prueba los valida todos contra el motor.
- **Un informe** vive en `/estadisticas/informes/{id}`: el id de un predefinido, el uuid de uno guardado o `nuevo`. `?q=` lleva los cambios sin guardar (así se pueden compartir).
- **Guardar** (`src/lib/informes/acciones.ts`, `components/informes/acciones-informe.tsx`): un predefinido o uno nuevo se guarda «como» uno propio del equipo; uno propio se guarda encima, cambia de nombre o se elimina (con confirmación). La definición se valida contra el registro antes de entrar en la base de datos. «Cambios sin guardar» compara el estado con lo guardado.
- **Base de datos** (`20261129210000_informes_guardados.sql`): `saved_reports` (de la tienda; cualquier miembro lee, crea, edita y borra; `created_by` lo pone la base de datos y no se puede fingir; definición jsonb de 16 KB como mucho) y `report_preferences` (de cada persona: fijado y última visualización; solo se escriben con `fijar_informe` y `registrar_vista_informe`, que comprueban la tienda y que el informe guardado exista). Al borrar un informe se borran sus preferencias. Pruebas en `tests/db/informes-guardados.test.mts`.

## Panel de estadísticas (fase E)

**Estadísticas** (`/estadisticas`): las 19 tarjetas de la referencia sobre el mismo motor, con rango y comparación en la URL (`?r=ult30` o `?r=AAAA-MM-DD_AAAA-MM-DD`; `?c=periodo_anterior|ano_anterior|no|AAAA-MM-DD_AAAA-MM-DD`).

- Definiciones en `src/lib/informes/panel-tarjetas.ts` (puro, probado en `tests/panel.test.mts`); carga en `panel.ts`: una transacción como el usuario y **un punto de guardado por tarjeta** (si una falla, las demás siguen). Pintado en `components/estadisticas/`.
- Formas: cifra con minigráfica (4), línea con comparación (4), lista con barras (7), desglose contable (ventas brutas → netas → totales, con variación), embudo de conversión, rendimiento por canal y cohortes.
- Cada tarjeta: ⓘ con explicación y fórmula, «Ver datos» (la misma información en tabla) y «Ver informe» (el predefinido con el mismo rango y comparación).
- Métricas nuevas en Ventas: `clientes`, `clientes_habituales`, `tasa_clientes_habituales`, `impuestos_anadidos`; dimensiones `fuente` y `nombre_fuente` de la venta (la sesión que terminó en el pedido, por `storefront_sessions.order_id`; la rellena el checkout del bloque 6, así que hoy salen «Sin sesión medida»).
- **Cohortes** (`cohortes.ts`): cohorte = mes del primer pedido válido del cliente en la zona de la tienda; cada celda, la parte de la cohorte que compró ese mes (Mes 0 = 100 %), hasta 12 meses y sin rellenar meses futuros. Color: rojo de marca mezclado con blanco del 12 % al 85 % y texto siempre oscuro (contraste ≥ 4,8:1 medido en todo el tramo).
- «Rendimiento por canal de marketing»: sesiones, compras, conversión y ventas atribuidas por tipo de fuente. **Sin gasto ni ROAS**: Konpify no conoce lo invertido en anuncios.
- Las dimensiones de país muestran el nombre en español («España»), también en los informes.

## Vista en tiempo real (fase F)

**Estadísticas › Vista en tiempo real** (`/estadisticas/en-vivo`): tarjetas a la izquierda y mapa a la derecha (fijo al bajar). Sondeo cada 10 s, pausado con la pestaña oculta. Datos en `datosEnVivo` (`servidor.ts`): sesiones, comportamiento y puntos del mapa de `en_vivo_panel`; ventas, pedidos, minigráficas por hora (00–23 en la zona de la tienda), clientes nuevos y habituales y ventas por producto de hoy, del motor.

- **Globo** (`components/estadisticas/mapa-vivo.tsx`, librería `cobe` 2.0.1, MIT, WebGL): globo claro en rosa suave, visitantes de los últimos 5 min en `#DE2A2A` y pedidos de hoy en tinta, que gira despacio (quieto con «reducir movimiento») y se arrastra. cobe envuelve el canvas en un div propio: por eso el canvas se crea y se destruye a mano y React solo pinta el contenedor (si no, al cambiar a «Plano» fallaba con «not a child of this node»). cobe ya multiplica el tamaño por `devicePixelRatio` y el tamaño solo se actualiza al redimensionar: hacerlo en cada fotograma dejaba la animación en 1 fps. Comprobado a 61 fps con Chromium sin ventana.
- **Mapa plano**: SVG propio con la rejilla de 3.829 puntos de `src/lib/analitica/mapa-mundo.json` (generada una vez con `node scripts/analitica/generar-mapa.mts` y `dotted-map`, solo de desarrollo). Proyección equirectangular con la transformación ajustada a los pins de la propia librería (`x = 0,5·lng + 89`, `y = −0,5·lat + 40`, error 0). `tests/mapa.test.mts` comprueba que Madrid, Bogotá, Sídney, Nueva York y Ciudad de México caen sobre tierra.
- Controles: globo o plano, buscador de ubicación (una entrada por ciudad, sin tildes; gira o encuadra hasta ella), acercar y alejar, ocultar y pantalla completa. Lista equivalente para lectores de pantalla.
- **Pedidos en el mapa** (migración `20261129220000_en_vivo_pedidos.sql`, `puntos_pedidos`): un pedido de hoy se sitúa donde estaba la sesión que lo hizo; sin cancelados ni pruebas. Hoy no sale ninguno: el enlace sesión → pedido lo hace el checkout (bloque 6).

## Visualizaciones avanzadas y RFM (fase G)

Seis visualizaciones más en el editor del informe (`TIPOS_VISTA`). La geometría y los requisitos son funciones puras en `src/lib/informes/avanzadas.ts` (pruebas en `tests/avanzadas.test.mts`); los componentes, en `src/components/informes/avanzadas.tsx`. Sin librerías. Si el informe no encaja con la visualización, la pantalla dice qué falta y, cuando se puede, ofrece el cambio con un botón («Agrupar por día», «Quitar dimensiones», «Abrir el análisis RFM»…) (`requisitoVista`).

| Visualización | Necesita | Cómo se dibuja |
|---|---|---|
| Mapa de calor de calendario | Solo la dimensión Día | Semanas de lunes a domingo; rampa roja de 5 pasos hasta el máximo; el cero en gris aparte; mejor día y leyenda. Un primer mes de menos de 3 semanas no lleva etiqueta (pisaría la siguiente) |
| Mapa de árbol | Una dimensión que no sea de tiempo; la primera métrica, una suma | Algoritmo *squarified*; como mucho 20 casillas (el resto en «Otros», gris); tonos de una rampa ordinal por tamaño (redundante con el área: la identidad la llevan las etiquetas). Valores ≤ 0 fuera, con aviso |
| Dispersión | Una dimensión y dos métricas (X la primera, Y la segunda) | Un punto por valor, el más cercano al puntero con su globo; nombre en los 3 de más Y |
| Cascada | Sin dimensiones; métricas de la misma unidad | La primera y los subtotales (`ventas_netas`, `ventas_totales`) desde cero; el resto sobre el acumulado. `descuentos` resta aunque sea positivo. Un subtotal que no cuadra se dibuja con su valor (nunca se maquilla). Total rojo, suma azul y resta ámbar, con leyenda y cifra en cada barra |
| Embudo | Sin dimensiones; misma unidad | Cada paso con su parte del primero y lo que pasa al siguiente |
| Cuadrícula RFM | Conjunto «Clientes RFM» con R y FM; la primera métrica, una suma | 8 segmentos (rectángulos de la cuadrícula R × FM) con su total, su parte y qué hacer con cada uno |

Colores validados con el validador de dataviz: rampa secuencial `#fbe3e3 #f6b3b3 #ec7676 #de2a2a #a81c1c` (luminosidad monótona), rampa ordinal `#ec7676 #de2a2a #a81c1c #6f1111` (todas las comprobaciones en verde; el paso claro supera 2:1), cascada `#de2a2a #2a78d6 #eda100` (el ámbar queda por debajo de 3:1 sobre blanco: por eso lleva cifras y leyenda). Texto en tinta sobre los pasos claros y en blanco sobre los oscuros (`textoSobre`).

**Clientes RFM** (conjunto `rfm`): clientes con pedidos válidos medidos hasta el final del periodo. La fila es el cliente y su fecha la de su último pedido. R por días desde ese pedido (≤ 30 → 5, ≤ 90 → 4, ≤ 180 → 3, ≤ 365 → 2, más → 1), F por número de pedidos (1, 2, 3, 4-5, 6+) y M por percentil de gasto (neto de reembolsos) con rango medio (si todos gastan lo mismo, 3). R y F con umbrales fijos porque los percentiles engañan en tiendas pequeñas (si todos compran hoy, la mitad saldría con recencia 1). FM = media redondeada de F y M. La regla de segmentos está dos veces (SQL `REGLA_SEGMENTO_RFM` y `segmentoRfm` para la cuadrícula) y una prueba comprueba los 25 cruces.

El panel de estadísticas usa la misma cascada y el mismo embudo. Informes predefinidos nuevos (91 en total): calendarios de ventas, pedidos y sesiones; reparto de las ventas por producto; unidades frente a ventas y margen frente a ventas por producto; análisis RFM, clientes por segmento RFM y lista RFM; el resumen financiero pasa a cascada y el embudo de conversión a embudo.

## Catálogo (generado del registro)

### Ventas (`ventas`)

Lo vendido por artículo, con envío, impuestos y devoluciones en la fecha en que ocurren.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Ventas brutas (`ventas_brutas`) | Σ precio × cantidad | Precio por cantidad de cada artículo, tal como se cobró. Si los precios incluyen IVA, lo incluyen. |
| Descuentos (`descuentos`) | 0 | Konpify aún no tiene descuentos: siempre 0. |
| Devoluciones (`devoluciones`) | − Σ reembolsos | Importe reembolsado, en negativo y en la fecha del reembolso. |
| Ventas netas (`ventas_netas`) | Ventas brutas − Descuentos + Devoluciones | Ventas brutas menos descuentos y devoluciones. |
| Gastos de envío (`envio`) | Σ envío | Lo cobrado por el envío. |
| Impuestos (`impuestos`) | Σ impuestos | Todos los impuestos de los pedidos, también los incluidos en el precio. |
| Ventas totales (`ventas_totales`) | Ventas netas + Gastos de envío + Impuestos no incluidos | Lo que pagan los clientes: ventas netas más envío y los impuestos que se suman al precio. |
| Pedidos (`pedidos`) | Número de pedidos | Pedidos distintos con ventas en el periodo. |
| Artículos vendidos (`articulos_vendidos`) | Σ cantidad | Unidades vendidas. |
| Valor medio del pedido (`valor_medio_pedido`) | (Ventas brutas − Descuentos) ÷ Pedidos | Ventas brutas menos descuentos, entre el número de pedidos. |
| Coste de los productos (`coste`) | Σ coste × cantidad | Coste actual de la variante por la cantidad vendida. Solo artículos con coste. |
| Beneficio bruto (`margen_bruto`) | Ventas con coste − Coste | Ventas de los artículos con coste menos su coste. |
| Margen bruto (`margen_porcentaje`) | Beneficio bruto ÷ Ventas con coste | Beneficio bruto sobre las ventas de los artículos con coste. |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), Producto (`producto`), Variante (`variante`), SKU (`sku`), Proveedor (`proveedor`), Tipo de producto (`tipo_producto`), Canal de ventas (`canal`), Estado del pago (`estado_pago`), País de envío (`pais_envio`), Tipo de cliente (`tipo_cliente`).

### Pedidos (`pedidos`)

Un registro por pedido (sin los de prueba), en la fecha del pedido.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Pedidos (`pedidos`) | Número de pedidos − Cancelados | Pedidos no cancelados. |
| Pedidos cancelados (`pedidos_cancelados`) | Número de pedidos cancelados | Pedidos cancelados. |
| Tasa de cancelación (`tasa_cancelacion`) | Pedidos cancelados ÷ Todos los pedidos | Parte de los pedidos que se cancelaron. |
| Pedidos preparados (`pedidos_preparados`) | Número de pedidos preparados | Pedidos no cancelados con todo preparado. |
| Artículos pedidos (`articulos_pedidos`) | Σ cantidad | Unidades de los pedidos no cancelados. |
| Artículos por pedido (`articulos_por_pedido`) | Artículos pedidos ÷ Pedidos | Unidades medias por pedido no cancelado. |
| Importe medio del pedido (`valor_medio_pedido`) | Σ total ÷ Pedidos | Total medio de los pedidos no cancelados. |
| Tiempo medio de preparación (`horas_hasta_preparar`) | Media de (preparado − pedido) | Horas desde el pedido hasta su primera preparación. |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), Estado del pago (`estado_pago`), Estado de la preparación (`estado_preparacion`), Canal de ventas (`canal`), País de envío (`pais_envio`), Tipo de cliente (`tipo_cliente`), Cancelado (`cancelado`).

### Sesiones (`sesiones`)

Visitas a la tienda de quienes aceptaron la medición, en la fecha en que empiezan.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Sesiones (`sesiones`) | Número de sesiones | Visitas a la tienda. |
| Páginas vistas (`paginas_vistas`) | Σ páginas vistas | Páginas vistas en todas las sesiones. |
| Páginas por sesión (`paginas_por_sesion`) | Páginas vistas ÷ Sesiones | Páginas vistas de media en cada sesión. |
| Vistas de producto (`vistas_producto`) | Σ vistas de producto | Fichas de producto vistas. |
| Tasa de rebote (`tasa_rebote`) | Sesiones de 1 página ÷ Sesiones | Sesiones que vieron una sola página y no hicieron nada más. |
| Sesiones con carrito (`sesiones_con_carrito`) | Número de sesiones con carrito | Sesiones que añadieron algo al carrito o lo abrieron. |
| Sesiones que llegaron al pago (`sesiones_en_pago`) | Número de sesiones en el pago | Sesiones que entraron en la página de pago. |
| Sesiones con compra (`sesiones_con_compra`) | Número de sesiones con pedido | Sesiones que terminaron en un pedido. |
| Tasa de carrito (`tasa_carrito`) | Sesiones con carrito ÷ Sesiones | Parte de las sesiones que llegaron al carrito. |
| Tasa de llegada al pago (`tasa_pago`) | Sesiones en el pago ÷ Sesiones | Parte de las sesiones que llegaron al pago. |
| Tasa de conversión (`tasa_conversion`) | Sesiones con compra ÷ Sesiones | Parte de las sesiones que terminaron en un pedido. |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), Tipo de fuente (`fuente`), Fuente (`nombre_fuente`), Página de destino (`pagina_destino`), Tipo de página de destino (`tipo_pagina_destino`), Dispositivo (`dispositivo`), País (`pais`), Región (`region`), Ciudad (`ciudad`), UTM source (`utm_source`), UTM medium (`utm_medium`), UTM campaign (`utm_campaign`).

### Clientes (`clientes`)

Clientes por fecha de alta, con sus pedidos y gasto acumulados hasta hoy.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Clientes nuevos (`clientes`) | Número de clientes | Clientes dados de alta en el periodo. |
| Clientes con pedidos (`clientes_con_pedido`) | Clientes con 1 pedido o más | De esos clientes, los que han hecho al menos un pedido. |
| Clientes que repiten (`clientes_recurrentes`) | Clientes con 2 pedidos o más | Clientes con dos pedidos o más. |
| Tasa de repetición (`tasa_repeticion`) | Clientes que repiten ÷ Clientes con pedidos | De los clientes con pedidos, los que repiten. |
| Gasto total (`gasto_total`) | Σ gasto | Lo gastado por esos clientes hasta hoy. |
| Gasto medio por cliente (`gasto_medio`) | Gasto total ÷ Clientes con pedidos | Gasto medio de los clientes con pedidos. |
| Suscritos al email (`suscritos_email`) | Clientes suscritos | Clientes que aceptan recibir email de marketing. |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), País (`pais`), Marketing por email (`estado_email`), Idioma (`idioma`).

### Inventario (`inventario`)

Movimientos de existencias: ajustes manuales, ventas y reposiciones.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Movimientos (`movimientos`) | Número de ajustes | Ajustes de existencias. |
| Cambio neto (`unidades_netas`) | Σ cambio | Unidades que entran menos las que salen. |
| Entradas (`entradas`) | Σ cambios positivos | Unidades que entran. |
| Salidas (`salidas`) | Σ cambios negativos (en positivo) | Unidades que salen. |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), Motivo (`motivo`), Producto (`producto`), Variante (`variante`), SKU (`sku`), Ubicación (`ubicacion`).

### Clientes RFM (`rfm`)

Clientes por recencia, frecuencia y valor de sus compras, medidos hasta el final del periodo.

| Métrica | Fórmula | Qué es |
|---|---|---|
| Clientes (`clientes`) | Número de clientes | Clientes con su último pedido en el periodo. |
| Pedidos (`pedidos`) | Σ pedidos por cliente | Pedidos válidos de esos clientes hasta el final del periodo. |
| Gasto (`gasto`) | Σ (total de sus pedidos − reembolsos) | Lo que han pagado esos clientes hasta el final del periodo, menos reembolsos. |
| Gasto medio por cliente (`gasto_medio`) | Gasto ÷ Clientes | Gasto entre clientes. |
| Pedidos por cliente (`pedidos_medios`) | Pedidos ÷ Clientes | Pedidos entre clientes. |
| Días desde el último pedido (`dias_desde_ultimo`) | Media de (final del periodo − último pedido) | Días entre el último pedido y el final del periodo (media si hay varios clientes). |

**Dimensiones:** Hora (`hora`), Día (`dia`), Semana (`semana`), Mes (`mes`), Trimestre (`trimestre`), Año (`ano`), Hora del día (`hora_del_dia`), Día de la semana (`dia_de_la_semana`), Segmento RFM (`segmento`), Cliente (`cliente`), Recencia (R) (`r`), Frecuencia (F) (`f`), Valor (M) (`m`), Frecuencia y valor (FM) (`fm`), Puntuación RFM (`puntuacion`).

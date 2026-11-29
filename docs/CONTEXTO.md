# KONPIFY: contexto del proyecto (traspaso a Claude Code)

> Estado: **fase de planificación. Todavía NO se ha construido nada.** Este archivo sirve para continuar en Claude Code. Léelo entero antes de proponer o escribir código. Idioma de trabajo: español (tuteo, directo, sin relleno).

## 1. Quién y qué

- Usuario: Stiven (Konverso™), colombiano, vive en España. Stack habitual: Next.js 15, TypeScript, Tailwind, shadcn/ui, Supabase, Vercel, Stripe, Resend.
- **Konpify** es un proyecto **académico, no comercial**: un motor de comercio *headless* propio que replica **algunas** funciones del admin de Shopify. No es un clon completo de Shopify.
- Importante: **no se hace ingeniería inversa del backend de Shopify** (no hay acceso a su código). Se construye un motor propio y se usa de referencia (a) la interfaz del admin, documentada en `especificacion-admin-shopify.md`, y (b) el esquema público de la Admin API de Shopify para el modelo de datos.

## 2. Objetivo

Una aplicación (backend + panel de administración) que se conecta con **tiendas web hechas aparte con código**, alojadas en repositorios de GitHub. Lo que se configura en Konpify (productos, metacampos…) se refleja en esas tiendas por API. **No hay editor de temas.** El dominio queda fuera: cada tienda trae el suyo.

## 3. Alcance (lo que el usuario pidió)

1. **Inicio (dashboard):** ventas totales, número de pedidos, tasa de conversión.
2. **Pedidos:** lista de todos los pedidos. Detalle de cada uno: número de pedido, qué compró, subtotal, total, cronología, y todos los datos del cliente (nombre, dirección de envío, dirección de facturación y cualquier dato dejado en la tienda).
3. **Productos:** crear, editar, eliminar. Campos: nombre, descripción, imágenes, precio, precio de comparación, inventario y "todas las funciones de Shopify dentro del producto" (variantes, SEO, estado, etiquetas, etc.). Submenú **Colecciones**.
4. **Clientes:** lista con nombre, pedidos, importe gastado, como en Shopify.
5. **Configuración → Datos personalizados:** **metacampos y metaobjetos**. Se crean en la app y aparecen en la configuración de los productos, y se enlazan con la tienda externa.
6. **Pasarela de pago:** pegar las credenciales de **Stripe** dentro de la app y que cobre.
7. **Diseño:** replicar la estructura y los patrones del admin de Shopify, pero con **paleta negra, roja y blanca** (no los colores de Shopify).
8. **Logo/icono:** desde el 2026-11-29, la bolsa **roja** con la "K" blanca que adjuntó el usuario (sustituye a la bolsa negra con la K roja). Fondo, humo y marca de agua quitados con `scripts/marca/limpiar-logo.py`.

Fuera de alcance por ahora: dominios, temas, editor de temas, descuentos, marketing, informes, POS.

## 4. Arquitectura acordada (propuesta, el usuario la entendió y dio su visto bueno)

- **Konpify** expone una **API** y genera una **clave de API por tienda**.
- La tienda (repo en GitHub, desplegada en Vercel) guarda la URL de Konpify y su clave en **variables de entorno**, nunca en el código.
- **Dos tipos de clave:** una de *lectura* para la tienda (productos, colecciones, metacampos) y una de *administración* que nunca sale del servidor.
- Las **claves de Stripe** se guardan **cifradas en el servidor** de Konpify; la tienda nunca las ve. El pedido se confirma con el **webhook de Stripe**, no con la redirección del navegador.
- La tienda envía los pedidos a Konpify por API. Aparecen en el panel.
- **Actualización "automática":** la tienda revalida los datos cada pocos segundos o Konpify avisa con un *webhook* cuando algo cambia.
- **Metacampos:** la API los devuelve junto a cada producto. La tienda usa un **componente genérico** que recorre los metacampos y los pinta según su tipo, así los campos nuevos aparecen sin tocar código.

### Stack recomendado

- Base de datos y auth: **Supabase (Postgres)**.
- Backend: API en **Next.js** (route handlers).
- Panel de administración: **Next.js + shadcn/ui** en la misma app.
- Tienda de ejemplo: proyecto **aparte** que consume la API pública.
- Pagos: **Stripe Checkout**.

### Decisión pendiente

¿Construir **desde cero** o partir de **Medusa** (motor headless open source, MIT)? Recomendación dada: **desde cero**, porque el objetivo es académico y el alcance es pequeño. **El usuario aún no ha confirmado.**

## 5. Estado de las fuentes de información

- `especificacion-admin-shopify.md`: documentación del admin de Shopify hecha con Claude en Chrome, en **solo lectura**, sobre la tienda `drhpvw-01`. Es el documento fuente del diseño y los campos de la interfaz.
- **Huecos conocidos**, porque esa tienda no tiene datos:
  - Detalle de un pedido, incluida la cronología.
  - Detalle de un cliente.
  - Números reales del dashboard y selector de fechas.
  - Condiciones de las colecciones automáticas.
  - Acciones masivas.
  - Estados de pago, de preparación y de producto (están como "SUPUESTO").
- **Cómo cubrir los huecos:**
  1. Extraer el **esquema de la Admin API de Shopify** (tipos `Order`, `Customer`, `Product`, `Collection` con sus reglas, `Metafield*`, `Metaobject*`, estados y eventos de la cronología). Es la fuente preferida para el modelo de datos.
  2. Opcional, para el diseño de las pantallas de detalle: una tienda de desarrollo con pedidos y clientes de prueba y repetir solo esos módulos con la extensión.

## 6. Siguientes pasos (en orden, sin saltarse ninguno)

1. Confirmar con el usuario: **desde cero vs. Medusa**.
2. Extraer el esquema de la Admin API de Shopify y cubrir los huecos de la sección 5.
3. Diseñar el **modelo de datos** (tablas de Postgres) y la **API** (endpoints públicos y privados, claves, webhooks). Mostrarlo al usuario antes de escribir código.
4. Escribir el **plan de construcción por bloques**, con confirmación entre bloques. Orden sugerido: base de datos y auth, productos y colecciones, metacampos y metaobjetos, pedidos y clientes, Stripe y webhooks, dashboard, tienda de ejemplo.
5. Recortar el logo y montar el sistema visual (negro, rojo y blanco).
6. Solo entonces, construir.

## 7. Reglas de trabajo con este usuario

- Toma posición y di qué harías tú y por qué. Si una idea es débil o está mal planteada, dilo antes de ejecutarla.
- Respuestas directas, sin introducciones. En construcciones largas, avanza por bloques y pide confirmación entre bloques.
- No inventes datos presentados como reales. Si falta un dato, déjalo como marcador visible.
- No expongas contraseñas, tokens ni claves en ningún entregable. Las claves van en variables de entorno.
- Aviso legal: el proyecto es académico. No copies código, textos ni marca de Shopify. Replicar la funcionalidad y la estructura es válido. Si en algún momento se plantea un uso comercial, hay que revisarlo aparte.

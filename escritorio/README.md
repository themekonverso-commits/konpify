# Konpify para Mac y Windows

App de escritorio (Electron 45) que abre el panel alojado (`https://konpify.vercel.app`) en una ventana propia. El panel, el inicio de sesión (Clerk) y los datos viven en el servidor: la app no guarda nada de la tienda. Proyecto aparte de la web, con su propio `package.json` (npm, no pnpm) y fuera de `tsconfig` y `eslint`.

## Qué hace

- **Ventana segura**: `contextIsolation`, `sandbox` y sin Node en la página. Deniega todos los permisos del navegador (cámara, ubicación…) salvo copiar al portapapeles.
- **Navegación vigilada**: dentro de la ventana solo se abren el panel y el inicio de sesión (Clerk y Google). Cualquier otro enlace se abre en el navegador del sistema.
- **Inicio de sesión con Clerk**: email y contraseña, y también Google. La app se presenta como Chrome normal (sin «Electron/…» en el agente de usuario), porque Google bloquea los navegadores integrados. Comprobado el 2026-12-07: la pantalla de Google carga sin bloqueo.
- **Recuerda** el tamaño y la posición de la ventana (`ventana.json` en la carpeta de datos de la app). Solo deja abrir una instancia. Menús en español.
- **Sin conexión**: página propia con «Reintentar», que vuelve sola cuando hay red.
- **Actualizaciones** (`src/actualizaciones.cjs`, `electron-updater`): las busca al abrir la app y cada 6 horas, y desde el menú «Buscar actualizaciones…».
  - **Windows**: se descarga sola y pregunta «Reiniciar ahora / Al cerrar».
  - **Mac**: sin firma de Apple, macOS no deja instalar en segundo plano. La app avisa y abre la página de descarga. Con firma, `MAC_FIRMADA = true`.

## Desarrollo

```bash
cd escritorio && npm install
npm run inicio:local   # contra http://localhost:3080 (pnpm dev en la raíz)
npm run inicio         # contra producción
npm run build:mac      # dmg + zip en dist/ (arm64 y x64), sin firma
```

`KONPIFY_URL` solo se respeta sin empaquetar: la app instalada siempre abre producción.

## Avisos de pedidos

- El panel (`src/components/panel/avisador-pedidos.tsx`) consulta cada 10 s `/api/panel/avisos` y, cuando entra un pedido por la tienda (web o API), suena el sonido de la tienda (el MP3 que suba el dueño en Configuración › Notificaciones, o `public/sonidos/pedido.mp3`) y avisa.
- En la app, el panel usa el puente de `src/preload.cjs` (`window.konpifyEscritorio`, solo `notificar` y `contador`). El proceso principal comprueba que la llamada viene del panel y valida los datos: notificación nativa sin sonido del sistema (suena el del panel), que al pulsarla abre el pedido, y número en el Dock (Mac) o marca en la barra de tareas (Windows).
- La ventana no se frena en segundo plano (`backgroundThrottling: false`) y el sonido no necesita un clic previo (`autoplayPolicy`).
- Al cerrar la ventana, la app sigue abierta para seguir avisando: en Mac en el Dock y en Windows junto al reloj (bandeja, con «Abrir», «Ver pedidos» y «Salir»). La primera vez lo explica con una notificación. «Salir» (⌘Q) la cierra del todo.
- Menú: «Abrir al iniciar el Mac / Windows».
- Probado el 2026-12-07 contra una página local con el mismo puente: sonido sin clic, contador en el Dock, cerrar oculta la ventana, el Dock la reabre y «Salir» cierra.

## Publicar una versión

Las actualizaciones se descargan de las releases del repositorio **público** `themekonverso-commits/konpify`, con etiquetas `escritorio-vX.Y.Z` (`tagNamePrefix` en `package.json`). La app no lleva tokens.

1. Sube `version` en `escritorio/package.json` (p. ej. `0.2.0`) y haz commit.
2. Crea la etiqueta `escritorio-v0.2.0` y súbela.
3. El flujo `.github/workflows/escritorio.yml` construye Mac (dmg y zip, arm64 y x64) y Windows (instalador NSIS x64) y los publica en la release de esa etiqueta, con los `latest*.yml` que leen las apps instaladas. Usa el `GITHUB_TOKEN` del flujo: no hace falta configurar ningún secreto.

## Firma (pendiente de decidir)

- **Mac**: sin un Apple Developer ID (99 $/año), al abrir la app por primera vez macOS avisa de que es de un desarrollador no identificado. Se abre con clic derecho › Abrir. Las actualizaciones no se instalan solas.
- **Windows**: sin certificado de firma, SmartScreen avisa al instalar («Más información › Ejecutar de todas formas»). Las actualizaciones sí funcionan.

## Firma en Mac (sin certificado de Apple)

Sin Apple Developer ID, `scripts/firmar-adhoc.cjs` (afterPack) firma la app ad hoc entera. Sin eso,
macOS dice que la app descargada está «dañada» y no deja abrirla. Con la firma ad hoc, la primera vez
sale «no se puede verificar el desarrollador» y se abre en Ajustes del Sistema › Privacidad y
seguridad › Abrir igualmente. Con certificado de Apple se sustituye por la firma y notarización reales.

## Iniciar sesión con Google

Google no deja iniciar sesión dentro de navegadores integrados. La app corta la navegación a
`accounts.google.com` y abre el navegador del sistema en `/acceso/escritorio?reto=…` (también con el
botón «Iniciar sesión en el navegador» de /acceso y /registro). Tras entrar, la página devuelve la
sesión con `konpify://acceso?codigo=…` (protocolo registrado en `build.protocols` y con
`setAsDefaultProtocolClient`) y la ventana la canjea en `/acceso/escritorio/canjear`. El código solo
sirve con el verificador que guarda la app en memoria (PKCE): si la app se cierra a medias, hay que
volver a pulsar el botón.

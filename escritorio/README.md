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

## Publicar una versión

Las actualizaciones se descargan de un **repositorio público solo para instaladores**, `themekonverso-commits/konpify-escritorio`. El código sigue en el repositorio privado, y la app no lleva tokens.

1. Sube `version` en `escritorio/package.json` (p. ej. `0.2.0`) y haz commit.
2. Crea la etiqueta `escritorio-v0.2.0` y súbela.
3. El flujo `.github/workflows/escritorio.yml` construye Mac (dmg y zip, arm64 y x64) y Windows (instalador NSIS x64) y los publica como release en `konpify-escritorio`, con los `latest*.yml` que leen las apps instaladas.

**Configuración inicial (la hace el dueño de la cuenta de GitHub):**

- Crear el repositorio público `konpify-escritorio`, vacío.
- Crear un token *fine-grained* con «Contents: Read and write» solo sobre ese repositorio.
- Guardarlo como secreto `RELEASES_TOKEN` en el repositorio `konpify`.

## Firma (pendiente de decidir)

- **Mac**: sin un Apple Developer ID (99 $/año), al abrir la app por primera vez macOS avisa de que es de un desarrollador no identificado. Se abre con clic derecho › Abrir. Las actualizaciones no se instalan solas.
- **Windows**: sin certificado de firma, SmartScreen avisa al instalar («Más información › Ejecutar de todas formas»). Las actualizaciones sí funcionan.

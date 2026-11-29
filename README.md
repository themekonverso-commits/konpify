# Konpify

Motor de comercio *headless* propio (proyecto académico, no comercial): panel de administración inspirado en la estructura del admin de Shopify, con paleta negro, rojo y blanco, y una API para tiendas externas hechas con código.

## Arrancar

```bash
pnpm install
cp .env.example .env.local   # y rellena Supabase, o activa KONPIFY_VISTA_PREVIA=1 en desarrollo
pnpm dev --port 3080
```

Abre http://localhost:3080. Sin Supabase y sin vista previa, el panel manda a `/acceso`, que explica el motivo.

## Documentación

- `CLAUDE.md`: reglas del proyecto, comandos y estado por bloques.
- `docs/MODELO-DATOS-Y-API.md`: modelo de datos, API, seguridad y plan de construcción.

## Aviso

Proyecto académico. No contiene código, textos ni marca de Shopify: se replica la funcionalidad y la estructura de su panel como referencia de diseño.

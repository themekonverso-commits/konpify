import type { NextConfig } from "next";

// La vista previa sin autenticación solo existe en desarrollo. Si alguien la
// activa en un build o en Vercel, el build se detiene aquí.
if (process.env.NODE_ENV === "production" && process.env.KONPIFY_VISTA_PREVIA) {
  throw new Error(
    "KONPIFY_VISTA_PREVIA está definida en un build de producción. Quítala: la vista previa sin autenticación solo vale en desarrollo.",
  );
}

const nextConfig: NextConfig = {
  // Permite compilar en otra carpeta sin pisar el `.next` del servidor de desarrollo.
  distDir: process.env.KONPIFY_DIST_DIR || ".next",
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // El indicador de desarrollo tapaba «Configuración» en la barra lateral.
  devIndicators: false,
  // Una página que solo hace redirect rompe el prerender con Cache Components: se redirige aquí.
  async redirects() {
    return [{ source: "/contenido", destination: "/contenido/metacampos", permanent: false }];
  },
  experimental: {
    // Importar productos sube un CSV de hasta 5 MB (más el margen de multipart).
    serverActions: { bodySizeLimit: "6mb" },
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;

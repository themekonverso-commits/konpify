import { manejadorLectura, preflight } from "@/lib/api/http";
import { comoApi } from "@/lib/db/contextos";

/** GET /api/storefront/v1/shop — datos básicos de la tienda. */
export const GET = manejadorLectura<Record<string, never>>(async (ctx) => {
  const [t] = await comoApi(ctx.tienda, (tx) =>
    tx<{ name: string; slug: string; currency: string; locale: string; timezone: string; taxes_included: boolean }[]>`
      select name, slug, currency, locale, timezone, taxes_included from public.stores`,
  );
  return { shop: t };
});

export const OPTIONS = preflight;

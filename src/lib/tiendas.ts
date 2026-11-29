import "server-only";

import { cookies } from "next/headers";
import { cache } from "react";
import { comoUsuario } from "@/lib/db/sesion";

export const COOKIE_TIENDA = "konpify_tienda";

export type Tienda = {
  id: string;
  name: string;
  slug: string;
  currency: string;
  locale: string;
  timezone: string;
  order_prefix: string;
  taxes_included: boolean;
  allowed_origins: string[];
  public_domain: string | null;
  role: "owner" | "staff";
};

/** Tiendas a las que pertenece el usuario (RLS ya filtra). */
export const misTiendas = cache(async (): Promise<Tienda[]> => {
  return comoUsuario(async (tx) => {
    return tx<Tienda[]>`
      select s.id, s.name, s.slug, s.currency, s.locale, s.timezone, s.order_prefix,
             s.taxes_included, s.allowed_origins, s.public_domain, m.role
      from public.stores s
      join public.store_members m on m.store_id = s.id and m.user_id = (select auth.uid())
      order by s.created_at
    `;
  });
});

/**
 * Tienda con la que se trabaja: la de la cookie si el usuario sigue siendo
 * miembro; si no, la primera. `null` si no tiene ninguna.
 * La cookie solo elige entre las tiendas propias: no da acceso a nada.
 */
export const tiendaActiva = cache(async (): Promise<Tienda | null> => {
  const [tiendas, almacen] = await Promise.all([misTiendas(), cookies()]);
  const elegida = almacen.get(COOKIE_TIENDA)?.value;
  return tiendas.find((t) => t.id === elegida) ?? tiendas[0] ?? null;
});

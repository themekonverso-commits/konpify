/**
 * Análisis de cohortes de clientes (fase E, tarjeta 19).
 *
 * Cohorte = mes del PRIMER pedido válido del cliente (sin pedidos de prueba ni cancelados), en la
 * zona horaria de la tienda. Para cada cohorte y cada mes posterior (Mes 0, Mes 1…) cuenta cuántos
 * de sus clientes compraron ese mes. El Mes 0 es siempre el 100 %. Los meses que aún no han llegado
 * no se rellenan. Pedidos sin cliente no cuentan.
 *
 * SQL fijo con parámetros ($1 tienda, $2 zona, $3 primer día, $4 último día); corre como el usuario
 * (RLS), igual que el motor.
 */
import type { Ejecutor } from "./motor.ts";

export type Cohorte = { mes: string; clientes: number; meses: { k: number; clientes: number; tasa: number }[] };
export type ResultadoCohortes = { cohortes: Cohorte[]; maxMeses: number };

export const MAX_MESES_COHORTE = 12;

const SQL = `
  with pedidos as (
    select o.customer_id, date_trunc('month', o.processed_at at time zone $2)::date as mes
    from public.orders o
    where o.store_id = $1 and not o.test and o.cancelled_at is null and o.customer_id is not null
  ),
  primero as (select customer_id, min(mes) as cohorte from pedidos group by customer_id),
  actividad as (
    select distinct p.customer_id, f.cohorte,
      ((extract(year from p.mes) - extract(year from f.cohorte)) * 12 + extract(month from p.mes) - extract(month from f.cohorte))::int as k
    from pedidos p join primero f using (customer_id)
  )
  select to_char(cohorte, 'YYYY-MM') as cohorte, k, count(*)::int as clientes
  from actividad
  where cohorte >= date_trunc('month', $3::date) and cohorte <= date_trunc('month', $4::date)
    and k < ${MAX_MESES_COHORTE}
    and k <= ((extract(year from $4::date) - extract(year from cohorte)) * 12 + extract(month from $4::date) - extract(month from cohorte))
  group by 1, 2
  order by 1, 2`;

export async function cohortes(periodo: { desde: string; hasta: string }, contexto: { tienda: string; zona: string }, ejecutor: Ejecutor): Promise<ResultadoCohortes> {
  const filas = await ejecutor(SQL, [contexto.tienda, contexto.zona, periodo.desde, periodo.hasta]);
  const porMes = new Map<string, Map<number, number>>();
  for (const f of filas) {
    const mes = String(f.cohorte);
    const m = porMes.get(mes) ?? new Map<number, number>();
    m.set(Number(f.k), Number(f.clientes));
    porMes.set(mes, m);
  }
  const [ah, mh] = periodo.hasta.split("-").map(Number);
  let maxMeses = 0;
  const lista: Cohorte[] = [...porMes.entries()].map(([mes, m]) => {
    const total = m.get(0) ?? 0;
    const [a, mm] = mes.split("-").map(Number);
    // Meses ya transcurridos desde la cohorte hasta el final del periodo (incluido el Mes 0).
    const transcurridos = Math.min(MAX_MESES_COHORTE, (ah - a) * 12 + (mh - mm) + 1);
    maxMeses = Math.max(maxMeses, transcurridos);
    return {
      mes,
      clientes: total,
      meses: Array.from({ length: transcurridos }, (_, k) => {
        const c = m.get(k) ?? 0;
        return { k, clientes: c, tasa: total ? c / total : 0 };
      }),
    };
  });
  return { cohortes: lista, maxMeses };
}

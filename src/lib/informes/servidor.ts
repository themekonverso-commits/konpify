import "server-only";

import { comoUsuario } from "@/lib/db/sesion";
import { tiendaActiva } from "@/lib/tiendas";
import { ejecutar, esquemaConsulta, type Resultado } from "./motor";

export type RespuestaInforme = { ok: true; resultado: Resultado } | { ok: false; error: string };

/**
 * Ejecuta un informe para la tienda activa, como el usuario de la sesión (RLS).
 * La entrada se valida contra el registro cerrado antes de tocar la base de datos.
 */
export async function ejecutarInforme(entrada: unknown): Promise<RespuestaInforme> {
  const tienda = await tiendaActiva();
  if (!tienda) return { ok: false, error: "Primero crea una tienda." };
  const c = esquemaConsulta.safeParse(entrada);
  if (!c.success) return { ok: false, error: c.error.issues[0]?.message ?? "Informe no válido." };
  const resultado = await comoUsuario((tx) =>
    // Las consultas de un informe van en serie dentro de la misma transacción.
    ejecutar(c.data, { tienda: tienda.id, zona: tienda.timezone }, async (sql, parametros) => [...(await tx.unsafe(sql, parametros as never[]))]),
  );
  return { ok: true, resultado };
}

/**
 * Datos de la vista en tiempo real. Las sesiones, el comportamiento y los puntos del mapa salen de
 * `en_vivo_panel`; las ventas, los pedidos, las minigráficas por hora, los clientes nuevos frente a
 * los habituales y los productos de hoy, del motor (la misma definición que el inicio y los informes).
 */
export async function datosEnVivo(tienda: { id: string; timezone: string }) {
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: tienda.timezone });
  const ctx = { tienda: tienda.id, zona: tienda.timezone };
  return comoUsuario(async (tx) => {
    const ejecutor = async (sql: string, p: unknown[]) => [...(await tx.unsafe(sql, p as never[]))];
    const motor = (c: Record<string, unknown>) => ejecutar(esquemaConsulta.parse({ desde: hoy, hasta: hoy, comparar: "no", ...c }), ctx, ejecutor);
    const [{ r }] = await tx<{ r: { hoy: { ventas_cents: number; pedidos: number } } & Record<string, unknown> }[]>`select public.en_vivo_panel(${tienda.id}) as r`;
    const ventas = await motor({ conjunto: "ventas", metricas: ["ventas_totales", "pedidos"], dimensiones: ["hora"] });
    const sesiones = await motor({ conjunto: "sesiones", metricas: ["sesiones"], dimensiones: ["hora"] });
    const clientes = await motor({ conjunto: "ventas", metricas: ["clientes"], dimensiones: ["tipo_cliente"] });
    const productos = await motor({
      conjunto: "ventas",
      metricas: ["ventas_totales", "articulos_vendidos"],
      dimensiones: ["producto"],
      filtros: [{ dimension: "producto", operador: "no_vacio" }],
      orden: { campo: "ventas_totales", dir: "desc" },
      limite: 5,
    });
    r.hoy = { ...r.hoy, ventas_cents: ventas.totales[0] ?? 0, pedidos: ventas.totales[1] ?? 0 };
    const porTipo = new Map(clientes.filas.map((f) => [f.dimensiones[0].valor, f.valores[0] ?? 0]));
    return {
      ...r,
      // Minigráficas: un valor por hora del día (00:00–23:00) en la zona de la tienda.
      horas: {
        ventas: ventas.filas.map((f) => f.valores[0] ?? 0),
        pedidos: ventas.filas.map((f) => f.valores[1] ?? 0),
        sesiones: sesiones.filas.map((f) => f.valores[0] ?? 0),
      },
      clientes: { nuevos: porTipo.get("nuevo") ?? 0, habituales: porTipo.get("habitual") ?? 0 },
      productos: productos.filas.map((f) => ({ nombre: f.dimensiones[0].etiqueta, ventas_cents: f.valores[0] ?? 0, unidades: f.valores[1] ?? 0 })),
    };
  });
}

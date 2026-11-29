import "server-only";

import { comoUsuario } from "@/lib/db/sesion";
import { TARJETAS, type FormaTarjeta } from "./panel-tarjetas";
import { cohortes, type ResultadoCohortes } from "./cohortes";
import { ejecutar, esquemaConsulta, type Resultado } from "./motor";
import { predefinido } from "./predefinidos";
import { CONJUNTOS } from "./registro";
import { codificar, consultaDe, esquemaEstado, type EstadoInforme, type Rango } from "./vista";

export { leerPeriodo, TARJETAS } from "./panel-tarjetas";

/**
 * Panel de estadísticas (fase E): 19 tarjetas, todas sobre el motor de informes (las mismas cifras
 * que los informes) salvo las cohortes, que tienen su propia consulta. Cada tarjeta lleva su
 * definición y fórmula, y un enlace a su informe completo con el mismo rango.
 */

export type DatosTarjeta = {
  id: string;
  titulo: string;
  forma: FormaTarjeta;
  ancho: 1 | 2 | 4;
  explicacion: string;
  formula: string | null;
  vacio: string | null;
  enlace: string | null;
  resultado: Resultado | null;
  /** Solo «canales»: ventas por fuente, para cruzarlas con las sesiones. */
  ventasPorFuente?: Resultado | null;
  cohortes?: ResultadoCohortes;
  error?: string;
};

/** Ejecuta todas las tarjetas en una sola transacción como el usuario (RLS). */
export async function cargarPanel(
  tienda: { id: string; timezone: string },
  rango: Rango,
  comparar: EstadoInforme["comparar"],
  hoy: string,
): Promise<DatosTarjeta[]> {
  return comoUsuario(async (tx) => {
    const ctx = { tienda: tienda.id, zona: tienda.timezone };

    const salida: DatosTarjeta[] = [];
    for (const t of TARJETAS) {
      const estado = esquemaEstado.parse({
        conjunto: t.conjunto,
        metricas: t.metricas.length ? t.metricas : ["ventas_totales"],
        dimensiones: t.dimensiones ?? [],
        filtros: t.filtros ?? [],
        rango,
        comparar,
        orden: t.orden,
      });
      const principal = t.metricas[0] ? (CONJUNTOS[t.conjunto].metricas as Record<string, { descripcion: string; formula: string }>)[t.metricas[0]] : null;
      const base = predefinido(t.informe ?? "");
      const enlace = base ? `/estadisticas/informes/${base.id}?q=${codificar({ ...base.estado, rango, comparar })}` : null;
      const tarjeta: DatosTarjeta = {
        id: t.id,
        titulo: t.titulo,
        forma: t.forma,
        ancho: t.ancho,
        explicacion: t.explicacion ?? principal?.descripcion ?? "",
        formula: t.formula ?? principal?.formula ?? null,
        vacio: t.vacio ?? null,
        enlace,
        resultado: null,
      };
      try {
        // Cada tarjeta en su punto de guardado: si una falla, las demás siguen.
        await tx.savepoint(async (sp) => {
          const ejecutor = async (sql: string, p: unknown[]) => [...(await sp.unsafe(sql, p as never[]))];
          const correr = async (e: EstadoInforme, limite?: number) => {
            const c = esquemaConsulta.parse({
              ...consultaDe(e, hoy),
              ...(limite ? { limite } : {}),
            });
            return ejecutar(c, ctx, ejecutor);
          };
          if (t.forma === "cohortes") {
            // Las cohortes miran meses enteros: desde el mes de inicio del rango hasta su final.
            const { desde, hasta } = consultaDe(estado, hoy) as {
              desde: string;
              hasta: string;
            };
            tarjeta.cohortes = await cohortes({ desde, hasta }, ctx, ejecutor);
          } else {
            tarjeta.resultado = await correr(estado, t.limite);
            if (t.forma === "canales") {
              tarjeta.ventasPorFuente = await correr({
                ...estado,
                conjunto: "ventas",
                metricas: ["ventas_totales", "pedidos"],
                dimensiones: ["fuente"],
                filtros: [],
                orden: undefined,
              });
            }
          }
        });
      } catch (e) {
        tarjeta.error = e instanceof Error && e.name === "ZodError" ? "Tarjeta mal definida." : "No se pudo cargar.";
      }
      salida.push(tarjeta);
    }
    return salida;
  });
}

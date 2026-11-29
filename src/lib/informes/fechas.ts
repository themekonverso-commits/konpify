/**
 * Fechas de los informes: días de calendario «AAAA-MM-DD» sin zona (la zona la aplica el SQL).
 * Sin dependencias: lo usan el motor (servidor) y la pantalla (navegador).
 */
import type { TipoTiempo } from "./registro.ts";

const ms = (f: string) => Date.parse(`${f}T00:00:00Z`);
const aFecha = (t: number) => new Date(t).toISOString().slice(0, 10);
export const diasEntre = (a: string, b: string) => Math.round((ms(b) - ms(a)) / 86_400_000);
export const sumarDias = (f: string, n: number) => aFecha(ms(f) + n * 86_400_000);

function restarAno(f: string) {
  const [a, m, d] = f.split("-").map(Number);
  // 29 de febrero → 28 de febrero del año anterior.
  const ultimo = new Date(Date.UTC(a - 1, m, 0)).getUTCDate();
  return `${a - 1}-${String(m).padStart(2, "0")}-${String(Math.min(d, ultimo)).padStart(2, "0")}`;
}

export function periodoComparacion(c: { desde: string; hasta: string; comparar: "no" | "periodo_anterior" | "ano_anterior" | { desde: string; hasta: string } }): { desde: string; hasta: string } | null {
  if (c.comparar === "no") return null;
  if (typeof c.comparar === "object") return c.comparar;
  if (c.comparar === "ano_anterior") return { desde: restarAno(c.desde), hasta: restarAno(c.hasta) };
  const hasta = sumarDias(c.desde, -1);
  return { desde: sumarDias(hasta, -diasEntre(c.desde, c.hasta)), hasta };
}

/** Todos los valores de una dimensión de tiempo en un periodo, en orden (los mismos textos que da el SQL). */
export function cubetas(tipo: TipoTiempo, desde: string, hasta: string): string[] {
  const r: string[] = [];
  if (tipo === "hora_del_dia") return Array.from({ length: 24 }, (_, h) => String(h).padStart(2, "0"));
  if (tipo === "dia_de_la_semana") return ["1", "2", "3", "4", "5", "6", "7"];
  if (tipo === "dia" || tipo === "hora") {
    for (let f = desde; f <= hasta; f = sumarDias(f, 1)) {
      if (tipo === "dia") r.push(f);
      else for (let h = 0; h < 24; h++) r.push(`${f}T${String(h).padStart(2, "0")}:00`);
    }
    return r;
  }
  if (tipo === "semana") {
    const dow = (new Date(ms(desde)).getUTCDay() + 6) % 7; // lunes = 0
    for (let f = sumarDias(desde, -dow); f <= hasta; f = sumarDias(f, 7)) r.push(f);
    return r;
  }
  const [a0, m0] = desde.split("-").map(Number);
  const [a1, m1] = hasta.split("-").map(Number);
  if (tipo === "ano") {
    for (let a = a0; a <= a1; a++) r.push(String(a));
    return r;
  }
  if (tipo === "trimestre") {
    for (let i = a0 * 4 + Math.floor((m0 - 1) / 3); i <= a1 * 4 + Math.floor((m1 - 1) / 3); i++) r.push(`${Math.floor(i / 4)}-T${(i % 4) + 1}`);
    return r;
  }
  for (let i = a0 * 12 + m0 - 1; i <= a1 * 12 + m1 - 1; i++) r.push(`${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`);
  return r;
}


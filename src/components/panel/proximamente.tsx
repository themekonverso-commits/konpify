import type { ReactNode } from "react";

/**
 * Hueco honesto para una sección que aún no existe: dice en qué bloque se
 * construye y qué tendrá. Nada de datos de mentira.
 */
export function Proximamente({
  bloque,
  titulo,
  incluira,
  icono,
}: {
  bloque: string;
  titulo: string;
  incluira: string[];
  icono?: ReactNode;
}) {
  return (
    <section className="rounded-xl border bg-card p-6 shadow-xs md:p-8">
      <div className="flex flex-col items-start gap-4 md:flex-row md:gap-6">
        {icono && (
          <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-rojo-suave text-rojo-texto [&_svg]:size-5">
            {icono}
          </div>
        )}
        <div className="min-w-0">
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-rojo-texto">
            Bloque {bloque} · pendiente
          </p>
          <h2 className="mt-1.5 text-base font-semibold text-foreground">{titulo}</h2>
          <ul className="mt-3 grid gap-1.5 text-sm text-muted-foreground">
            {incluira.map((punto) => (
              <li key={punto} className="flex gap-2">
                <span aria-hidden className="mt-2 size-1 shrink-0 rounded-full bg-muted-foreground/60" />
                {punto}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}

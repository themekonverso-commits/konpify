import { LogoKonpify } from "@/components/marca/logo";

/** Fondo negro con el logo, común a entrar y crear cuenta. */
export function MarcoAcceso({ children }: { children: React.ReactNode }) {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-6 bg-sidebar px-4 py-10">
      <div className="flex items-center gap-2.5">
        <LogoKonpify tamano={36} />
        <span className="text-lg font-semibold tracking-tight text-white">Konpify</span>
      </div>
      {children}
    </main>
  );
}

/** Hueco del formulario mientras carga Clerk (evita que la página salte). */
export function EsqueletoClerk() {
  return <div aria-hidden className="h-[420px] w-full max-w-[400px] animate-pulse rounded-2xl bg-white/5" />;
}

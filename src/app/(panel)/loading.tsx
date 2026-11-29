export default function Cargando() {
  return (
    <div aria-busy="true" aria-label="Cargando" className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <div className="h-7 w-40 animate-pulse rounded-md bg-muted" />
      <div className="mt-6 h-40 animate-pulse rounded-xl bg-card shadow-xs" />
      <div className="mt-4 h-64 animate-pulse rounded-xl bg-card shadow-xs" />
    </div>
  );
}

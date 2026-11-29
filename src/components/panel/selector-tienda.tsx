import { misTiendas, tiendaActiva } from "@/lib/tiendas";
import { SelectorTiendaCliente } from "./selector-tienda-cliente";

/** Lee la sesión y la base de datos: va dentro de un <Suspense>. */
export async function SelectorTienda() {
  const [tiendas, activa] = await Promise.all([misTiendas(), tiendaActiva()]);
  return (
    <SelectorTiendaCliente
      tiendas={tiendas.map((t) => ({ id: t.id, nombre: t.name }))}
      activa={activa ? { id: activa.id, nombre: activa.name } : null}
    />
  );
}

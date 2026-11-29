import type { Metadata } from "next";
import { Pagina } from "@/components/panel/pagina";
import { FormNuevaTienda } from "./form-nueva-tienda";

export const metadata: Metadata = { title: "Crear tienda" };

export default function NuevaTienda() {
  return (
    <Pagina
      titulo="Crear tienda"
      descripcion="Cada tienda tiene su catálogo, sus pedidos, sus clientes y sus claves de API."
    >
      <FormNuevaTienda />
    </Pagina>
  );
}

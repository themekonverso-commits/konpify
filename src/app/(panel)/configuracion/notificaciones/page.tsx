import type { Metadata } from "next";
import { Pagina } from "@/components/panel/pagina";
import { AjustesNotificaciones } from "./ajustes";

export const metadata: Metadata = { title: "Notificaciones" };

export default function Notificaciones() {
  return (
    <Pagina titulo="Notificaciones" descripcion="Un sonido y un aviso cada vez que entra un pedido de tu tienda. Se ajusta en cada ordenador.">
      <AjustesNotificaciones />
    </Pagina>
  );
}

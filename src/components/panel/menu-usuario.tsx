import { usuarioActual } from "@/lib/auth/sesion";
import { MenuUsuarioCliente } from "./menu-usuario-cliente";

/** Lee la sesión: debe ir dentro de un <Suspense>. Si no hay sesión, redirige a /acceso. */
export async function MenuUsuario() {
  const usuario = await usuarioActual();
  return <MenuUsuarioCliente email={usuario.email} vistaPrevia={usuario.vistaPrevia} />;
}

export function MenuUsuarioEsqueleto() {
  return <span aria-hidden className="block size-8 animate-pulse rounded-full bg-sidebar-accent" />;
}

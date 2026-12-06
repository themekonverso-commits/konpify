import "server-only";

import { auth, currentUser } from "@clerk/nextjs/server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { comoServicio } from "@/lib/db/contextos";
import { clerkConfigurado, vistaPreviaActiva } from "@/lib/entorno";

const ID_VISTA_PREVIA = "00000000-0000-4000-8000-000000000001";

export type UsuarioPanel = {
  /** uuid interno (auth.users): el que usan RLS, miembros y auditoría. */
  id: string;
  email: string;
  vistaPrevia: boolean;
};

/**
 * Capa de acceso: la comprobación real de la sesión. Úsala en cada página
 * con datos, cada Server Action y cada Route Handler del panel.
 * Devuelve solo lo que necesita la interfaz (nada del token).
 *
 * Con Cache Components, quien la llame debe estar dentro de un <Suspense>.
 */
export const usuarioActual = cache(async (): Promise<UsuarioPanel> => {
  // Leer las cookies primero hace que esta función sea siempre de petición:
  // nunca se prerenderiza (ni se congela una redirección) durante el build.
  await cookies();

  if (vistaPreviaActiva()) {
    // Mismo id que el usuario sembrado en supabase/local/10_semilla_desarrollo.sql.
    return { id: ID_VISTA_PREVIA, email: "vista-previa@konpify.local", vistaPrevia: true };
  }
  if (!clerkConfigurado()) redirect("/acceso");

  const { userId } = await auth();
  if (!userId) redirect("/acceso");

  const vinculado = await usuarioVinculado(userId);
  if (vinculado) return { ...vinculado, vistaPrevia: false };

  // Primera vez que esta cuenta de Clerk entra: se pide su correo a Clerk y se
  // crea (o se recupera por correo) el usuario interno.
  const perfil = await currentUser();
  if (!perfil) redirect("/acceso");
  const email = perfil.primaryEmailAddress?.emailAddress ?? perfil.emailAddresses[0]?.emailAddress ?? "";
  const id = await comoServicio(async (tx) => {
    const [fila] = await tx<{ id: string }[]>`select privado.vincular_usuario_clerk(${userId}, ${email}) as id`;
    return fila.id;
  });
  return { id, email, vistaPrevia: false };
});

async function usuarioVinculado(clerkId: string): Promise<{ id: string; email: string } | null> {
  return comoServicio(async (tx) => {
    const [fila] = await tx<{ id: string; email: string | null }[]>`
      select u.user_id as id, a.email
      from privado.usuarios_clerk u join auth.users a on a.id = u.user_id
      where u.clerk_id = ${clerkId}`;
    return fila ? { id: fila.id, email: fila.email ?? "" } : null;
  });
}

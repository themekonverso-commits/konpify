"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { configSupabase, destinoSeguro, vistaPreviaActiva } from "@/lib/entorno";
import { crearClienteServidor } from "@/lib/supabase/servidor";

export type EstadoAcceso = { error?: string; email?: string };

const esquemaAcceso = z.object({
  email: z.email({ error: "Escribe un email válido." }),
  password: z.string().min(1, { error: "Escribe tu contraseña." }),
  siguiente: z.string().optional(),
});

export async function iniciarSesion(
  _anterior: EstadoAcceso,
  formulario: FormData,
): Promise<EstadoAcceso> {
  const datos = esquemaAcceso.safeParse({
    email: String(formulario.get("email") ?? "").trim(),
    password: String(formulario.get("password") ?? ""),
    siguiente: formulario.get("siguiente") ?? undefined,
  });
  const email = String(formulario.get("email") ?? "").trim();

  if (!datos.success) {
    return { error: datos.error.issues[0]?.message ?? "Revisa los datos.", email };
  }
  if (!configSupabase()) {
    return {
      error: "Supabase todavía no está configurado, así que no se puede iniciar sesión.",
      email,
    };
  }

  const supabase = await crearClienteServidor();
  const { error } = await supabase.auth.signInWithPassword({
    email: datos.data.email,
    password: datos.data.password,
  });

  if (error) {
    // Mensaje genérico: no revela si el email existe.
    const limite = error.status === 429;
    return {
      error: limite
        ? "Demasiados intentos. Espera un momento y vuelve a probar."
        : "Email o contraseña incorrectos.",
      email,
    };
  }

  redirect(destinoSeguro(datos.data.siguiente));
}

export async function cerrarSesion() {
  if (!vistaPreviaActiva() && configSupabase()) {
    const supabase = await crearClienteServidor();
    await supabase.auth.signOut();
  }
  redirect("/acceso");
}

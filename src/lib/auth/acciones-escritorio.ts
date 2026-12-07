"use server";

import { auth } from "@clerk/nextjs/server";
import { crearCodigoEscritorio, ErrorAccesoEscritorio } from "./escritorio";

/** Desde el navegador, ya con la sesión abierta: código de un solo uso para pasársela a la app. */
export async function codigoParaEscritorio(reto: string): Promise<{ codigo?: string; error?: string }> {
  const { userId } = await auth();
  if (!userId) return { error: "Primero inicia sesión." };
  try {
    return { codigo: await crearCodigoEscritorio(userId, reto) };
  } catch (error) {
    if (error instanceof ErrorAccesoEscritorio) return { error: error.message };
    return { error: "No se pudo conectar la app. Inténtalo de nuevo." };
  }
}

import type { Metadata } from "next";
import { MarcoAcceso } from "@/components/auth/marco-acceso";
import { CanjearEscritorio } from "./canjear";

export const metadata: Metadata = { title: "Entrando en Konpify" };

/** Dentro de la app de escritorio, al volver del navegador: abre la sesión con el ticket. */
export default function Canjear() {
  return (
    <MarcoAcceso>
      <CanjearEscritorio />
    </MarcoAcceso>
  );
}

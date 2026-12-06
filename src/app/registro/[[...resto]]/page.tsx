import { SignUp } from "@clerk/nextjs";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { EsqueletoClerk, MarcoAcceso } from "@/components/auth/marco-acceso";
import { clerkConfigurado } from "@/lib/entorno";

export const metadata: Metadata = { title: "Crear cuenta" };

export default function Registro() {
  if (!clerkConfigurado()) redirect("/acceso");
  return (
    <MarcoAcceso>
      <Suspense fallback={<EsqueletoClerk />}>
          <SignUp path="/registro" routing="path" signInUrl="/acceso" />
        </Suspense>
    </MarcoAcceso>
  );
}

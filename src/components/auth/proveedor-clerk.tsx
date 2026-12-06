import { ClerkProvider } from "@clerk/nextjs";
import { clerkEsES } from "@/i18n/clerk/es-ES";
import { clerkConfigurado } from "@/lib/entorno";

/**
 * Proveedor de Clerk para todo el panel (toda la app es privada).
 * Sin claves de Clerk (vista previa en desarrollo) no se monta.
 */
export function ProveedorClerk({ children }: { children: React.ReactNode }) {
  if (!clerkConfigurado()) return <>{children}</>;
  return (
    <ClerkProvider
      localization={clerkEsES}
      signInUrl="/acceso"
      signUpUrl="/registro"
      signInFallbackRedirectUrl="/"
      signUpFallbackRedirectUrl="/"
      appearance={{
        variables: {
          colorPrimary: "#de2a2a",
          colorPrimaryForeground: "#ffffff",
          colorForeground: "#111111",
          colorBackground: "#ffffff",
          colorInput: "#ffffff",
          colorInputForeground: "#111111",
          colorDanger: "#b41e1e",
          borderRadius: "0.625rem",
          fontFamily: "var(--font-inter)",
          fontFamilyButtons: "var(--font-inter)",
        },
        elements: {
          formButtonPrimary: { minHeight: "40px", fontWeight: 600 },
          socialButtonsBlockButton: { minHeight: "40px" },
          formFieldInput: { minHeight: "40px" },
        },
      }}
    >
      {children}
    </ClerkProvider>
  );
}

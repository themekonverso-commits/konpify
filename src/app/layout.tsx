import type { Metadata } from "next";
import { Inter, JetBrains_Mono } from "next/font/google";
import { ProveedorClerk } from "@/components/auth/proveedor-clerk";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import "./globals.css";

const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
});

const jetbrains = JetBrains_Mono({
  variable: "--font-jetbrains",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: {
    default: "Konpify",
    template: "%s · Konpify",
  },
  description: "Panel de administración de Konpify.",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" className={`${inter.variable} ${jetbrains.variable} h-full`}>
      <body className="min-h-full">
        <ProveedorClerk>
          <TooltipProvider delayDuration={300}>{children}</TooltipProvider>
          <Toaster theme="light" position="bottom-center" />
        </ProveedorClerk>
      </body>
    </html>
  );
}

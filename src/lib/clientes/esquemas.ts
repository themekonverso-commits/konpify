import { z } from "zod";

const texto = (max: number) => z.string().trim().max(max);

/** «612 34 56 78» con prefijo «+34» → «+34612345678». Vacío → null. */
export function normalizarTelefono(prefijo: string, numero: string): string | null {
  const digitos = numero.replace(/[^\d+]/g, "");
  if (!digitos) return null;
  const completo = digitos.startsWith("+") ? digitos : `${prefijo}${digitos.replace(/^0+/, "")}`;
  return completo;
}

export const PREFIJOS = [
  { codigo: "+34", pais: "España" },
  { codigo: "+57", pais: "Colombia" },
  { codigo: "+52", pais: "México" },
  { codigo: "+54", pais: "Argentina" },
  { codigo: "+56", pais: "Chile" },
  { codigo: "+51", pais: "Perú" },
  { codigo: "+351", pais: "Portugal" },
  { codigo: "+33", pais: "Francia" },
  { codigo: "+44", pais: "Reino Unido" },
  { codigo: "+1", pais: "EE. UU." },
] as const;

export const PAISES: Record<string, string> = {
  ES: "España",
  PT: "Portugal",
  FR: "Francia",
  IT: "Italia",
  DE: "Alemania",
  CO: "Colombia",
  MX: "México",
  AR: "Argentina",
  CL: "Chile",
  PE: "Perú",
  GB: "Reino Unido",
  US: "Estados Unidos",
};

export const esquemaDireccion = z.object({
  nombre: texto(100),
  apellido: texto(100),
  empresa: texto(255),
  direccion1: texto(255).min(1, { error: "La dirección necesita la calle." }),
  direccion2: texto(255),
  ciudad: texto(120).min(1, { error: "La dirección necesita la ciudad." }),
  provincia: texto(120),
  codigoPostal: texto(20),
  pais: z.string().regex(/^[A-Z]{2}$/, { error: "País no válido." }),
});

export const esquemaCliente = z
  .object({
    id: z.uuid().optional(),
    nombre: texto(100),
    apellido: texto(100),
    email: z.union([z.literal(""), z.email({ error: "Email no válido." }).max(254)]),
    prefijo: z.string().regex(/^\+\d{1,4}$/),
    telefono: texto(30),
    idioma: z.enum(["es-ES", "es-CO", "es-MX", "es-AR", "es-CL", "es-PE", "en-GB", "en-US"]),
    nota: texto(5000),
    etiquetas: z.array(texto(255).min(1)).max(250),
    exentoImpuestos: z.boolean(),
    iva: texto(32),
    marketingEmail: z.boolean(),
    marketingSms: z.boolean(),
    marketingWhatsapp: z.boolean(),
    conDireccion: z.boolean(),
    direccion: esquemaDireccion.optional(),
    metacampos: z.record(z.uuid(), z.string().max(65535)),
  })
  .superRefine((c, ctx) => {
    const telefono = normalizarTelefono(c.prefijo, c.telefono);
    if (!c.email && !telefono) ctx.addIssue({ code: "custom", message: "El cliente necesita un email o un teléfono." });
    if (telefono && !/^\+[1-9]\d{6,14}$/.test(telefono)) ctx.addIssue({ code: "custom", message: "El teléfono no es válido." });
    if (c.marketingEmail && !c.email) ctx.addIssue({ code: "custom", message: "Sin email no puede aceptar marketing por email." });
    if ((c.marketingSms || c.marketingWhatsapp) && !telefono) {
      ctx.addIssue({ code: "custom", message: "Sin teléfono no puede aceptar marketing por SMS o WhatsApp." });
    }
    if (c.conDireccion && !c.direccion) ctx.addIssue({ code: "custom", message: "Completa la dirección." });
  });

export type ClienteEntrada = z.infer<typeof esquemaCliente>;
export type DireccionEntrada = z.infer<typeof esquemaDireccion>;

import "server-only";

import { z } from "zod";
import { ErrorApi } from "@/lib/api/http";
import { telefonoE164 } from "./telefono";

/** Cliente y dirección que manda la tienda en POST /orders y POST /checkouts. */

const texto = (max: number, campo: string) =>
  z.string({ error: `Falta ${campo}.` }).trim().min(1, { error: `Falta ${campo}.` }).max(max, { error: `${campo} es demasiado largo.` });

export const esquemaClienteApi = z.object({
  name: texto(200, "customer.name"),
  phone: texto(30, "customer.phone"),
  email: z.email({ error: "customer.email no es válido." }).max(254).optional(),
});

export const esquemaDireccionApi = z.object({
  name: texto(200, "shipping_address.name"),
  address1: texto(255, "shipping_address.address1"),
  address2: z.string().trim().max(255).optional(),
  zip: texto(20, "shipping_address.zip"),
  city: texto(100, "shipping_address.city"),
  province: z.string().trim().max(100).optional(),
  country: z.string().regex(/^[A-Za-z]{2}$/, { error: "shipping_address.country tiene que ser un código ISO de 2 letras." }),
  phone: texto(30, "shipping_address.phone"),
});

type Cliente = z.infer<typeof esquemaClienteApi>;
type Direccion = z.infer<typeof esquemaDireccionApi>;

/** Pasa los teléfonos a formato internacional (con el país de la dirección) o responde 422. */
export function normalizarCliente(cliente: Cliente | undefined, direccion: Direccion | undefined, pais: string | null) {
  const tel = (valor: string, campo: string) => {
    const t = telefonoE164(valor, pais);
    if (!t) throw new ErrorApi(422, "datos_no_validos", `${campo} no es un teléfono válido: usa el prefijo internacional (+34 600 000 000).`);
    return t;
  };
  return {
    customer: cliente ? { name: cliente.name, phone: tel(cliente.phone, "customer.phone"), email: cliente.email?.toLowerCase() ?? null } : null,
    shipping_address: direccion
      ? { ...direccion, country: direccion.country.toUpperCase(), phone: tel(direccion.phone, "shipping_address.phone") }
      : null,
  };
}

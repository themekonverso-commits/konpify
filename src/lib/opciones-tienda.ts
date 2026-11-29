/** Valores admitidos en la configuración general de una tienda. */

export const MONEDAS = ["EUR", "USD", "COP", "MXN", "ARS", "CLP", "PEN", "GBP"] as const;

export const ZONAS = [
  "Europe/Madrid",
  "Atlantic/Canary",
  "America/Bogota",
  "America/Mexico_City",
  "America/Argentina/Buenos_Aires",
  "America/Santiago",
  "America/Lima",
  "Europe/London",
] as const;

export const IDIOMAS = ["es-ES", "es-CO", "es-MX", "es-AR", "es-CL", "es-PE", "en-GB", "en-US"] as const;

export const NOMBRE_MONEDA: Record<(typeof MONEDAS)[number], string> = {
  EUR: "Euro (EUR)",
  USD: "Dólar estadounidense (USD)",
  COP: "Peso colombiano (COP)",
  MXN: "Peso mexicano (MXN)",
  ARS: "Peso argentino (ARS)",
  CLP: "Peso chileno (CLP)",
  PEN: "Sol peruano (PEN)",
  GBP: "Libra esterlina (GBP)",
};

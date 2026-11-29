/**
 * Clasificación de las sesiones de la tienda (fase A de Estadísticas).
 * Funciones puras: se prueban sin base de datos (tests/clasificar.test.mts).
 *
 * Privacidad: de la petición solo se leen las cabeceras de geolocalización del alojamiento
 * (país, región, ciudad y coordenadas). La IP no se lee ni se guarda. Las coordenadas se
 * redondean a 1 decimal (~10 km) antes de salir de aquí.
 */

export type TipoFuente = "direct" | "search" | "social" | "email" | "referral" | "paid";
export type TipoPagina = "home" | "product" | "collection" | "search" | "cart" | "page" | "other";
export type Utm = { source?: string; medium?: string; campaign?: string };
export type Ubicacion = { pais: string; region: string | null; ciudad: string | null; lat: number | null; lon: number | null };

/** Dominio sin «www.», «m.» ni «l.» delante, en minúsculas. */
function dominioBase(host: string) {
  return host.toLowerCase().replace(/^(www|m|l|lm|mobile)\./, "");
}

const BUSCADORES: Record<string, string> = {
  google: "Google",
  bing: "Bing",
  yahoo: "Yahoo",
  duckduckgo: "DuckDuckGo",
  ecosia: "Ecosia",
  yandex: "Yandex",
  baidu: "Baidu",
  brave: "Brave",
  qwant: "Qwant",
  startpage: "Startpage",
};

const REDES: Record<string, string> = {
  "facebook.com": "Facebook",
  "fb.com": "Facebook",
  "fb.me": "Facebook",
  "instagram.com": "Instagram",
  "tiktok.com": "TikTok",
  "youtube.com": "YouTube",
  "youtu.be": "YouTube",
  "x.com": "X",
  "twitter.com": "X",
  "t.co": "X",
  "pinterest.com": "Pinterest",
  "pin.it": "Pinterest",
  "linkedin.com": "LinkedIn",
  "lnkd.in": "LinkedIn",
  "reddit.com": "Reddit",
  "threads.net": "Threads",
  "whatsapp.com": "WhatsApp",
  "wa.me": "WhatsApp",
  "t.me": "Telegram",
  "telegram.org": "Telegram",
  "snapchat.com": "Snapchat",
};

const CORREO: Record<string, string> = {
  "mail.google.com": "Gmail",
  "outlook.live.com": "Outlook",
  "outlook.office.com": "Outlook",
  "mail.yahoo.com": "Yahoo Mail",
  "mail.proton.me": "Proton Mail",
};

/** Nombre legible a partir de un valor de utm_source («ig», «facebook», «newsletter»). */
const ALIAS_UTM: Record<string, string> = { ig: "Instagram", fb: "Facebook", tt: "TikTok", yt: "YouTube", wa: "WhatsApp" };

function nombreDeRed(host: string): string | null {
  const base = dominioBase(host);
  for (const [dominio, nombre] of Object.entries(REDES)) {
    if (base === dominio || base.endsWith(`.${dominio}`)) return nombre;
  }
  return null;
}

function nombreDeBuscador(host: string): string | null {
  const partes = dominioBase(host).split(".");
  // google.es, google.com.mx, search.yahoo.com, duckduckgo.com…
  for (const p of partes) if (BUSCADORES[p]) return BUSCADORES[p];
  return null;
}

function capitalizar(t: string) {
  return t ? t[0].toUpperCase() + t.slice(1) : t;
}

/**
 * Fuente de la sesión, en este orden (el mismo criterio que usan los paneles de analítica):
 * 1. utm_medium de pago (cpc, ppc, paid…) → de pago.
 * 2. utm_medium email / utm_source de correo → email.
 * 3. utm_medium social o utm_source de una red → redes.
 * 4. Referente: buscador → buscador; red → redes; correo web → email; otro dominio → referente.
 * 5. Sin referente ni UTM, o el propio dominio de la tienda → directo.
 */
export function clasificarFuente(referente: string | null, utm: Utm | undefined, dominiosTienda: string[] = []): { tipo: TipoFuente; nombre: string | null } {
  const medio = utm?.medium?.toLowerCase().trim() ?? "";
  const origen = utm?.source?.toLowerCase().trim() ?? "";
  const nombreUtm = origen ? (ALIAS_UTM[origen] ?? nombreDeRed(`${origen}.com`) ?? nombreDeBuscador(`${origen}.com`) ?? capitalizar(origen)).slice(0, 100) : null;

  if (/^(cpc|ppc|cpm|cpv|paid|paid[_-]?social|paidsearch|paid[_-]?search|display|ads?)$/.test(medio)) return { tipo: "paid", nombre: nombreUtm };
  if (/^(e-?mail|newsletter)$/.test(medio) || /^(newsletter|klaviyo|mailchimp|brevo|e-?mail)$/.test(origen)) return { tipo: "email", nombre: nombreUtm };
  if (/^(social|social[_-]?media|sm|organic[_-]?social)$/.test(medio) || (origen && nombreDeRed(`${origen}.com`)) || ALIAS_UTM[origen]) {
    return { tipo: "social", nombre: nombreUtm };
  }

  if (referente) {
    const host = referente.toLowerCase();
    const propio = dominiosTienda.map((d) => dominioBase(d));
    if (propio.includes(dominioBase(host))) return { tipo: "direct", nombre: null };
    const correo = Object.entries(CORREO).find(([d]) => host === d || host.endsWith(`.${d}`));
    if (correo) return { tipo: "email", nombre: correo[1] };
    const buscador = nombreDeBuscador(host);
    if (buscador) return { tipo: "search", nombre: buscador };
    const red = nombreDeRed(host);
    if (red) return { tipo: "social", nombre: red };
    return { tipo: "referral", nombre: dominioBase(host).slice(0, 100) };
  }

  if (nombreUtm) return { tipo: "referral", nombre: nombreUtm };
  return { tipo: "direct", nombre: null };
}

/** Tipo de página a partir de la ruta (rutas en español y en inglés, que son las habituales). */
export function clasificarPagina(ruta: string): TipoPagina {
  const r = ruta.split(/[?#]/)[0].toLowerCase().replace(/\/+$/, "") || "/";
  if (r === "/" || /^\/[a-z]{2}(-[a-z]{2})?$/.test(r)) return "home";
  if (/\/(productos?|products?|p)\/[^/]+/.test(r)) return "product";
  if (/\/(colecciones|collections?|categorias|categories|c)(\/|$)/.test(r)) return "collection";
  if (/\/(buscar|busqueda|search)(\/|$)/.test(r)) return "search";
  if (/\/(carrito|cart|cesta)(\/|$)/.test(r)) return "cart";
  return "page";
}

type Cabeceras = { get(nombre: string): string | null };

function decodificar(v: string | null): string | null {
  if (!v) return null;
  try {
    return decodeURIComponent(v).trim().slice(0, 100) || null;
  } catch {
    return v.trim().slice(0, 100) || null;
  }
}

function coordenada(v: string | null, max: number): number | null {
  if (v === null || v.trim() === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > max) return null;
  return Math.round(n * 10) / 10;
}

/**
 * Ubicación aproximada desde las cabeceras de Vercel (x-vercel-ip-country, -country-region,
 * -city, -latitude y -longitude). Nunca lee x-forwarded-for ni otra cabecera con la IP.
 *
 * `simulada` (solo fuera de producción) acepta la cabecera `x-konpify-geo` con el mismo
 * formato en JSON, para que el simulador de tráfico pueda mandar ciudades en local.
 */
export function ubicacionDesdeCabeceras(h: Cabeceras, { simulada = false } = {}): Ubicacion | null {
  if (simulada) {
    const raw = h.get("x-konpify-geo");
    if (raw) {
      try {
        const g = JSON.parse(raw) as Record<string, unknown>;
        const pais = typeof g.pais === "string" && /^[A-Za-z]{2}$/.test(g.pais) ? g.pais.toUpperCase() : null;
        if (pais) {
          const lat = typeof g.lat === "number" ? coordenada(String(g.lat), 90) : null;
          const lon = typeof g.lon === "number" ? coordenada(String(g.lon), 180) : null;
          return {
            pais,
            region: typeof g.region === "string" ? g.region.slice(0, 100) : null,
            ciudad: typeof g.ciudad === "string" ? g.ciudad.slice(0, 100) : null,
            lat: lat !== null && lon !== null ? lat : null,
            lon: lat !== null && lon !== null ? lon : null,
          };
        }
      } catch {
        // Cabecera mal formada: se ignora.
      }
    }
  }

  const pais = h.get("x-vercel-ip-country");
  if (!pais || !/^[A-Za-z]{2}$/.test(pais)) return null;
  const lat = coordenada(h.get("x-vercel-ip-latitude"), 90);
  const lon = coordenada(h.get("x-vercel-ip-longitude"), 180);
  return {
    pais: pais.toUpperCase(),
    region: decodificar(h.get("x-vercel-ip-country-region")),
    ciudad: decodificar(h.get("x-vercel-ip-city")),
    lat: lat !== null && lon !== null ? lat : null,
    lon: lat !== null && lon !== null ? lon : null,
  };
}

/** Nombres para el panel. */
export const NOMBRE_FUENTE: Record<TipoFuente, string> = {
  direct: "Directo",
  search: "Buscador",
  social: "Redes sociales",
  email: "Email",
  referral: "Referente",
  paid: "De pago",
};

export const NOMBRE_PAGINA: Record<TipoPagina, string> = {
  home: "Inicio",
  product: "Producto",
  collection: "Colección",
  search: "Búsqueda",
  cart: "Carrito",
  page: "Página",
  other: "Otra",
};

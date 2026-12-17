/**
 * Enciende el reparto en una tienda REAL de producción: repartidores, ajustes y clave «App de reparto».
 * Se puede lanzar varias veces: solo crea o corrige lo que falte. No crea pedidos ni toca nada más.
 *
 *   node scripts/reparto/alta-tienda.mts --tienda banana-s --ensayo     # solo enseña lo que haría
 *   node scripts/reparto/alta-tienda.mts --tienda banana-s              # lo hace
 *
 * Los repartidores, los ajustes y la app de Clerk están en REPARTO, abajo. Actúa como el dueño de la tienda,
 * con las mismas funciones que usa el panel. La clave se guarda en ~/.config/konpify/<tienda>-reparto-app (600)
 * y nunca se imprime. El webhook hacia la app se crea en el panel (su secreto se cifra con la clave maestra,
 * que solo vive en Vercel).
 */
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

const REPARTO = {
  "banana-s": {
    repartidores: [
      { nombre: "Stiven", email: "jhoinerbedoya11@gmail.com", telefono: "+34623296771", vehiculo: "moto" },
      { nombre: "Anderson", email: "ajcastillo0898@gmail.com", telefono: "+34634855997", vehiculo: "moto" },
      { nombre: "Daniel", email: "apontecortesdaniel@gmail.com", telefono: "+34664764294", vehiculo: "moto" },
    ],
    listoAl: "aceptar",
    // Lo que gana el repartidor por cada pedido entregado (céntimos).
    pagoEntregaCents: 299,
    // Portal exacto según CartoCiudad (IGN). No se enseña al cliente.
    salida: { texto: "Calle Relampaguito 8 · banana's", lat: 37.398943, lng: -5.960995 },
    clerk: "https://informed-stud-809.clerk.accounts.dev",
    origenes: ["https://bananas-reparto.vercel.app"],
  },
} as const;

const RAIZ = new URL("../../", import.meta.url).pathname;
const env = Object.fromEntries(
  readFileSync(join(RAIZ, ".env.produccion.local"), "utf8").split("\n").flatMap((l) => {
    const m = l.match(/^([A-Z0-9_]+)=(.*)$/);
    return m ? [[m[1], m[2].replace(/^"(.*)"$/, "$1")]] : [];
  }),
);
const opcion = (n: string) => (process.argv.includes(n) ? process.argv[process.argv.indexOf(n) + 1] : null);
const slug = opcion("--tienda");
const ensayo = process.argv.includes("--ensayo");
const conf = slug ? REPARTO[slug as keyof typeof REPARTO] : undefined;
if (!slug || !conf) throw new Error(`Usa --tienda ${Object.keys(REPARTO).join(" | ")}`);
const ARCHIVO_CLAVE = join(homedir(), ".config", "konpify", `${slug}-reparto-app`);
const sql = postgres(env.DATABASE_URL_UNPOOLED || env.DATABASE_URL, { max: 1, prepare: false, onnotice: () => {} });

class Ensayo extends Error {}

try {
  const [t] = await sql<{ id: string; name: string; dueno: string }[]>`
    select s.id, s.name, m.user_id as dueno from public.stores s join public.store_members m on m.store_id = s.id and m.role = 'owner'
    where s.slug = ${slug} limit 1`;
  if (!t) throw new Error(`No existe la tienda ${slug}.`);
  const hecho: string[] = [];

  await sql
    .begin(async (tx) => {
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: t.dueno, role: "authenticated" })}, true)`;
      await tx`set local role authenticated`;

      for (const r of conf.repartidores) {
        const [c] = await tx<{ id: string; name: string; phone: string | null; vehicle: string; active: boolean }[]>`
          select id, name, phone, vehicle, active from public.couriers where store_id = ${t.id} and lower(email) = ${r.email}`;
        if (c && c.name === r.nombre && c.phone === r.telefono && c.vehicle === r.vehiculo && c.active) {
          hecho.push(`= ${r.nombre} <${r.email}> ya estaba`);
          continue;
        }
        await tx`select public.guardar_repartidor(${t.id}, ${c?.id ?? null}, ${r.nombre}, ${r.telefono}, ${r.email}, ${r.vehiculo}, true)`;
        hecho.push(`${c ? "~" : "+"} ${r.nombre} <${r.email}> · ${r.vehiculo}`);
      }

      await tx`select public.guardar_ajustes_reparto(${t.id}, ${conf.listoAl}, ${conf.clerk}, ${`${conf.clerk}/.well-known/jwks.json`},
        ${[...conf.origenes]}::text[], ${conf.salida.texto}, ${conf.salida.lat}, ${conf.salida.lng})`;
      await tx`select public.guardar_pago_repartidor(${t.id}, ${conf.pagoEntregaCents})`;
      hecho.push(`pago por entrega: ${(conf.pagoEntregaCents / 100).toFixed(2).replace(".", ",")} €`);
      hecho.push(`ajustes: listo al ${conf.listoAl} · salida «${conf.salida.texto}» · Clerk ${conf.clerk} · orígenes ${conf.origenes.join(", ")}`);

      const [k] = await tx<{ id: string }[]>`select id from public.api_keys where store_id = ${t.id} and name = 'App de reparto' and revoked_at is null`;
      if (k && existsSync(ARCHIVO_CLAVE)) hecho.push("clave «App de reparto»: ya existía");
      else if (ensayo) hecho.push("clave «App de reparto»: se crearía");
      else {
        if (k) await tx`select public.revocar_clave_api(${k.id})`;
        const clave = `kp_srv_${randomBytes(32).toString("base64url")}`;
        await tx`select public.crear_clave_api(${t.id}, 'server_reparto', 'App de reparto', ${clave.slice(0, 13)}, ${createHash("sha256").update(clave).digest("hex")})`;
        writeFileSync(ARCHIVO_CLAVE, clave, { mode: 0o600 });
        chmodSync(ARCHIVO_CLAVE, 0o600);
        hecho.push(`clave «App de reparto»: nueva, guardada en ${ARCHIVO_CLAVE.replace(homedir(), "~")}`);
      }
      if (ensayo) throw new Ensayo();
    })
    .catch((e) => {
      if (!(e instanceof Ensayo)) throw e;
    });

  console.log(`${ensayo ? "ENSAYO (no se ha guardado nada)" : "Hecho"} · tienda ${t.name}`);
  for (const h of hecho) console.log(`  ${h}`);
  const rep = await sql<{ name: string; email: string; vinculado: boolean }[]>`
    select name, email, clerk_user_id is not null as vinculado from public.couriers where store_id = ${t.id} order by created_at`;
  console.log(`  repartidores en la tienda: ${rep.map((r) => `${r.name}${r.vinculado ? " (ya entró)" : ""}`).join(", ") || "ninguno"}`);
} finally {
  await sql.end();
}

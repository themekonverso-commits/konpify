/**
 * Recorrido completo de la API de reparto contra el Konpify LOCAL (pnpm dev, PGlite).
 *
 *   node scripts/reparto/recorrido-local.mts --preparar   # una vez: crea la clave de prueba y la variable
 *   node scripts/reparto/recorrido-local.mts              # con `pnpm dev --port 3080` encendido
 *
 * Prepara una tienda «pruebas-reparto» con dos repartidores y tres pedidos, y hace por HTTP lo que hará la
 * app: vincular, ver la bandeja, aceptar, ordenar la ruta, iniciarla, llegar, cobrar y entregar, más los
 * casos que tienen que fallar. Los tokens los firma una clave de prueba guardada fuera del repositorio; su
 * parte pública va en KONPIFY_REPARTO_JWKS_PRUEBA, que Konpify solo lee fuera de producción.
 *
 * Nunca se conecta a producción: exige 127.0.0.1 y la base local.
 */
import assert from "node:assert/strict";
import { createHash, createSign, generateKeyPairSync, randomBytes, randomUUID, createPrivateKey, createPublicKey } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import postgres from "postgres";

const BASE = process.env.KONPIFY_LOCAL ?? "http://localhost:3080";
const DB = "postgres://postgres:postgres@127.0.0.1:54329/postgres";
const CLAVE_PEM = join(homedir(), ".config", "konpify", "reparto-prueba-local.pem");
const EMISOR = "https://clerk.prueba-reparto.test";
const ORIGEN_APP = "http://localhost:3100";
if (!/^http:\/\/(localhost|127\.0\.0\.1):\d+$/.test(BASE)) throw new Error("Este recorrido solo se lanza contra Konpify local.");

if (process.argv.includes("--preparar")) {
  if (!existsSync(CLAVE_PEM)) {
    mkdirSync(join(homedir(), ".config", "konpify"), { recursive: true });
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    writeFileSync(CLAVE_PEM, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
    chmodSync(CLAVE_PEM, 0o600);
  }
  const publica = createPublicKey(createPrivateKey(readFileSync(CLAVE_PEM))).export({ format: "jwk" });
  const linea = `KONPIFY_REPARTO_JWKS_PRUEBA='${JSON.stringify({ keys: [{ ...publica, kid: "prueba-local", use: "sig", alg: "RS256" }] })}'`;
  const env = existsSync(".env.local") ? readFileSync(".env.local", "utf8") : "";
  if (env.includes("KONPIFY_REPARTO_JWKS_PRUEBA=")) console.log("✓ .env.local ya tiene KONPIFY_REPARTO_JWKS_PRUEBA");
  else {
    appendFileSync(".env.local", `${env.endsWith("\n") || env === "" ? "" : "\n"}# Solo desarrollo: clave pública de prueba de la API de reparto (scripts/reparto/recorrido-local.mts)\n${linea}\n`);
    console.log("✓ KONPIFY_REPARTO_JWKS_PRUEBA añadida a .env.local (clave pública). Reinicia pnpm dev.");
  }
  process.exit(0);
}

if (!existsSync(CLAVE_PEM)) throw new Error("Falta la clave de prueba. Lanza antes: node scripts/reparto/recorrido-local.mts --preparar");
const privada = createPrivateKey(readFileSync(CLAVE_PEM));
const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
function token(sub: string, email: string, extra: Record<string, unknown> = {}) {
  const ahora = Math.floor(Date.now() / 1000);
  const cuerpo = `${b64({ alg: "RS256", kid: "prueba-local", typ: "JWT" })}.${b64({ iss: EMISOR, sub, azp: ORIGEN_APP, iat: ahora, nbf: ahora - 5, exp: ahora + 600, email, email_verified: true, ...extra })}`;
  return `${cuerpo}.${createSign("RSA-SHA256").update(cuerpo).sign(privada).toString("base64url")}`;
}

// --- Datos de prueba, directos en la base local --------------------------------------------------
const marca = Date.now().toString(36);
const CLAVE_API = `kp_srv_${randomBytes(32).toString("base64url")}`;
const sql = postgres(DB, { max: 1, prepare: false, onnotice: () => {} });
const USUARIO = "00000000-0000-4000-8000-000000000001";

const datos = await sql.begin(async (tx) => {
  await tx`insert into auth.users (id, email) values (${USUARIO}, 'vista-previa@konpify.local') on conflict do nothing`;
  await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: USUARIO, role: "authenticated" })}, true)`;
  await tx`set local role authenticated`;
  let [t] = await tx<{ id: string }[]>`select s.id from public.stores s join public.store_members m on m.store_id = s.id where m.user_id = ${USUARIO} and s.name = 'pruebas-reparto'`;
  if (!t) [t] = await tx<{ id: string }[]>`select public.crear_tienda('pruebas-reparto', ${"pruebas-reparto-" + marca}) as id`;
  const tienda = t.id;
  let [v] = await tx<{ id: string }[]>`select v.id from public.product_variants v where v.store_id = ${tienda} limit 1`;
  if (!v) {
    const [p] = await tx<{ id: string }[]>`insert into public.products (store_id, title, handle, status) values (${tienda}, 'Vaso de prueba', 'vaso-de-prueba', 'active') returning id`;
    [v] = await tx<{ id: string }[]>`insert into public.product_variants (store_id, product_id, price_cents) values (${tienda}, ${p.id}, 750) returning id`;
    const [u] = await tx<{ id: string }[]>`select id from public.inventory_locations where store_id = ${tienda} limit 1`;
    await tx`select public.ajustar_inventario(${v.id}, ${u.id}, 9999, 'initial')`;
  }
  let [tarifa] = await tx<{ id: string }[]>`select id from public.shipping_rates where store_id = ${tienda} and name = 'Domicilio'`;
  if (!tarifa) [tarifa] = await tx<{ id: string }[]>`insert into public.shipping_rates (store_id, name, price_cents, country_codes) values (${tienda}, 'Domicilio', 0, '{ES}') returning id`;
  const [paco] = await tx<{ id: string }[]>`select public.guardar_repartidor(${tienda}, null, ${"Paco " + marca}, '600111222', ${`paco-${marca}@prueba.test`}, 'moto', true) as id`;
  const [marta] = await tx<{ id: string }[]>`select public.guardar_repartidor(${tienda}, null, ${"Marta " + marca}, null, ${`marta-${marca}@prueba.test`}, 'moto', true) as id`;
  await tx`select public.guardar_ajustes_reparto(${tienda}, 'aceptar', ${EMISOR}, ${EMISOR + "/.well-known/jwks.json"}, ${[ORIGEN_APP]}::text[], 'Cocina de pruebas', 37.4005, -5.9605)`;
  for (const k of await tx<{ id: string }[]>`select id from public.api_keys where store_id = ${tienda} and name = 'Recorrido local' and revoked_at is null`) {
    await tx`select public.revocar_clave_api(${k.id})`;
  }
  await tx`select public.crear_clave_api(${tienda}, 'server_reparto', 'Recorrido local', ${CLAVE_API.slice(0, 13)}, ${createHash("sha256").update(CLAVE_API).digest("hex")})`;
  const pedido = async (calle: string, pagado: boolean) => {
    const envio = { first_name: "Cliente", last_name: "De Prueba", address1: calle, address2: "Piso 1", city: "Sevilla", zip: "41003", country_code: "ES" };
    const [o] = await tx<{ id: string }[]>`select public.crear_pedido_manual(${tienda}, ${JSON.stringify([{ variant_id: v.id, quantity: 2 }])}::text::jsonb, ${tarifa.id}, null, null, '+34600000000', ${JSON.stringify(envio)}::text::jsonb, ${pagado}, 'Vaso 1: prueba', '{test}') as id`;
    return o.id;
  };
  const pedidos = [await pedido("Calle Feria 12", false), await pedido("Calle Sierpes 40", true), await pedido("Calle Betis 5", true)];
  const entregas: string[] = [];
  for (const p of pedidos) entregas.push((await tx<{ id: string }[]>`select public.reparto_asignar(${p}, ${paco.id}) as id`)[0].id);
  return { tienda, paco: paco.id, marta: marta.id, pedidos, entregas };
});
await sql.end();

// --- Por HTTP, como la app -------------------------------------------------------------------------
const tPaco = token(`user_paco_${marca}`, `paco-${marca}@prueba.test`);
const tMarta = token(`user_marta_${marca}`, `marta-${marca}@prueba.test`);
type R = { estado: number; j: any }; // eslint-disable-line @typescript-eslint/no-explicit-any
async function api(metodo: string, ruta: string, opciones: { tok?: string | null; cuerpo?: unknown; idem?: string | null; clave?: string } = {}): Promise<R> {
  const cabeceras: Record<string, string> = { Authorization: `Bearer ${opciones.clave ?? CLAVE_API}` };
  if (opciones.tok !== null) cabeceras["X-Courier-Token"] = opciones.tok ?? tPaco;
  if (metodo !== "GET" && opciones.idem !== null) cabeceras["Idempotency-Key"] = opciones.idem ?? randomUUID();
  if (opciones.cuerpo !== undefined) cabeceras["Content-Type"] = "application/json";
  const r = await fetch(`${BASE}/api/v1/reparto${ruta}`, { method: metodo, headers: cabeceras, body: opciones.cuerpo === undefined ? undefined : JSON.stringify(opciones.cuerpo) });
  return { estado: r.status, j: await r.json().catch(() => null) };
}
let n = 0;
function paso(texto: string, r: R, estado: number, codigo?: string) {
  n++;
  assert.equal(r.estado, estado, `${texto}: esperaba ${estado} y llegó ${r.estado} ${JSON.stringify(r.j)}`);
  if (codigo) assert.equal(r.j?.error?.codigo, codigo, `${texto}: código ${r.j?.error?.codigo}`);
  console.log(`  ✓ ${String(n).padStart(2)} ${texto} → ${r.estado}${codigo ? ` ${codigo}` : ""}`);
}
const [e1, e2, e3] = datos.entregas;

console.log(`\nRecorrido de reparto contra ${BASE}\n`);
paso("sin clave de API", await api("GET", "/yo", { clave: "nada" }), 401, "clave_requerida");
paso("sin sesión del repartidor", await api("GET", "/yo", { tok: null }), 401, "sesion_requerida");
paso("token manipulado", await api("GET", "/yo", { tok: tPaco.slice(0, -6) + "AAAAAA" }), 401, "sesion_no_valida");
paso("token de otra aplicación", await api("GET", "/yo", { tok: token("user_x", "x@prueba.test", { iss: "https://otra.test" }) }), 401, "sesion_no_valida");
paso("token desde un origen no autorizado", await api("GET", "/yo", { tok: token("user_x", "x@prueba.test", { azp: "https://malo.test" }) }), 401, "sesion_no_valida");
paso("antes de vincular no es repartidor", await api("GET", "/yo"), 403, "no_eres_repartidor");
paso("alguien que no es repartidor no se vincula", await api("POST", "/vincular", { tok: token("user_nadie", "nadie@prueba.test"), idem: null }), 403, "no_eres_repartidor");
paso("email sin verificar no vincula", await api("POST", "/vincular", { tok: token(`user_paco_${marca}`, `paco-${marca}@prueba.test`, { email_verified: false }), idem: null }), 403, "no_eres_repartidor");

let r = await api("POST", "/vincular", { idem: null });
paso("Paco se vincula por su email", r, 200);
assert.equal(r.j.courier.id, datos.paco);
paso("Marta se vincula", await api("POST", "/vincular", { tok: tMarta, idem: null }), 200);
r = await api("GET", "/yo");
paso("yo", r, 200);
assert.equal(r.j.store.start.label, "Cocina de pruebas");

r = await api("GET", "/entregas");
paso("bandeja: tres entregas asignadas", r, 200);
assert.equal(r.j.deliveries.length, 3);
assert.ok(r.j.deliveries.every((d: any) => d.status === "asignada" && !d.details_visible && !("customer" in d) && !("address" in d))); // eslint-disable-line @typescript-eslint/no-explicit-any
assert.ok(!JSON.stringify(r.j).includes("Feria"), "antes de aceptar no puede salir la dirección");
const cobrar = r.j.deliveries.find((d: any) => d.id === e1); // eslint-disable-line @typescript-eslint/no-explicit-any
assert.equal(cobrar.payment.to_collect_cents, 1500);
paso("Marta no ve las entregas de Paco", (r = await api("GET", "/entregas", { tok: tMarta })), 200);
assert.equal(r.j.deliveries.length, 0);
paso("Marta no puede leer una entrega de Paco", await api("GET", `/entregas/${e1}`, { tok: tMarta }), 403, "no_es_tu_entrega");
paso("Marta no puede aceptar una entrega de Paco", await api("POST", `/entregas/${e1}/aceptar`, { tok: tMarta }), 403, "no_es_tu_entrega");

paso("escribir sin Idempotency-Key", await api("POST", `/entregas/${e1}/aceptar`, { idem: null }), 400, "idempotencia_requerida");
paso("entregar antes de aceptar", await api("POST", `/entregas/${e1}/entregar`), 409, "transicion_no_valida");
paso("acción que no existe", await api("POST", `/entregas/${e1}/volar`), 404, "no_encontrado");

const idemAceptar = randomUUID();
r = await api("POST", `/entregas/${e1}/aceptar`, { idem: idemAceptar });
paso("aceptar la primera", r, 200);
assert.equal(r.j.delivery.status, "aceptada");
assert.equal(r.j.delivery.customer.name, "Cliente De Prueba");
assert.equal(r.j.delivery.address.address1, "Calle Feria 12");
const repetida = await api("POST", `/entregas/${e1}/aceptar`, { idem: idemAceptar });
paso("reenviar la misma petición devuelve lo mismo", repetida, 200);
assert.deepEqual(repetida.j, r.j);
paso("la misma clave para otra acción", await api("POST", `/entregas/${e2}/aceptar`, { idem: idemAceptar }), 422, "idempotencia_reutilizada");
paso("aceptar la segunda", await api("POST", `/entregas/${e2}/aceptar`), 200);
paso("rechazar sin motivo", await api("POST", `/entregas/${e3}/rechazar`, { cuerpo: {} }), 422, "datos_no_validos");
paso("rechazar la tercera con motivo", (r = await api("POST", `/entregas/${e3}/rechazar`, { cuerpo: { motivo: "No me cabe en la moto" } })), 200);
assert.equal(r.j.delivery.status, "rechazada");

r = await api("GET", "/ruta");
paso("mi ruta: dos paradas en borrador", r, 200);
assert.equal(r.j.route.status, "borrador");
assert.deepEqual(r.j.route.stops.map((s: any) => s.id), [e1, e2]); // eslint-disable-line @typescript-eslint/no-explicit-any
const ruta = r.j.route.id;
paso("reordenar con paradas de menos", await api("PUT", "/ruta/orden", { cuerpo: { route_id: ruta, delivery_ids: [e2] } }), 422, "datos_no_validos");
paso("Marta no reordena la ruta de Paco", await api("PUT", "/ruta/orden", { tok: tMarta, cuerpo: { route_id: ruta, delivery_ids: [e2, e1] } }), 403, "no_es_tu_entrega");
r = await api("PUT", "/ruta/orden", { cuerpo: { route_id: ruta, delivery_ids: [e2, e1] } });
paso("reordenar: la segunda va primero", r, 200);
assert.deepEqual(r.j.route.stops.map((s: any) => s.id), [e2, e1]); // eslint-disable-line @typescript-eslint/no-explicit-any

r = await api("POST", "/ruta/iniciar", { cuerpo: { route_id: ruta } });
paso("iniciar ruta: las dos salen", r, 200);
assert.equal(r.j.started, 2);
assert.equal(r.j.route.status, "en_curso");

paso("llegar a la del pedido pagado", await api("POST", `/entregas/${e2}/llegar`), 200);
paso("un pedido pagado no admite cobro", await api("POST", `/entregas/${e2}/cobrar`, { cuerpo: { metodo: "datafono" } }), 409, "transicion_no_valida");
paso("entregar el pedido pagado", (r = await api("POST", `/entregas/${e2}/entregar`)), 200);
assert.equal(r.j.delivery.status, "entregada");

paso("llegar a la de efectivo", await api("POST", `/entregas/${e1}/llegar`), 200);
paso("entregar sin registrar el cobro", await api("POST", `/entregas/${e1}/entregar`), 422, "cobro_pendiente");
paso("cobrar con un método que no existe", await api("POST", `/entregas/${e1}/cobrar`, { cuerpo: { metodo: "bizum" } }), 422, "datos_no_validos");
paso("cobrar un importe que no es el total", await api("POST", `/entregas/${e1}/cobrar`, { cuerpo: { metodo: "efectivo", importe_cents: 100 } }), 422, "datos_no_validos");
r = await api("POST", `/entregas/${e1}/cobrar`, { cuerpo: { metodo: "efectivo", importe_cents: 1500 } });
paso("cobrado en efectivo", r, 200);
assert.equal(r.j.delivery.payment.paid, true);
assert.equal(r.j.delivery.payment.collected_method, "efectivo");
paso("entregar", (r = await api("POST", `/entregas/${e1}/entregar`)), 200);

r = await api("GET", "/ruta");
paso("la ruta se ha cerrado sola", r, 200);
assert.equal(r.j.route, null);
r = await api("GET", "/entregas?estado=hoy");
paso("las de hoy: dos entregadas", r, 200);
assert.deepEqual(r.j.deliveries.map((d: any) => d.status).sort(), ["entregada", "entregada"]); // eslint-disable-line @typescript-eslint/no-explicit-any
paso("filtro que no existe", await api("GET", "/entregas?estado=todas"), 422, "datos_no_validos");

// Lo que quedó en los pedidos: es lo que ve el cliente en la página de seguimiento.
// PGlite admite una sola conexión y Next la suelta a los 20 s sin uso: se reintenta.
async function leerFinal() {
  for (let intento = 0; ; intento++) {
    const ver = postgres(DB, { max: 1, prepare: false, onnotice: () => {} });
    try {
      const filas = await ver<{ id: string; delivery_status: string | null; financial_status: string }[]>`select id, delivery_status, financial_status from public.orders where id in ${ver(datos.pedidos)}`;
      const sucesos = await ver<{ kind: string }[]>`select kind from public.events where subject_id = ${datos.pedidos[0]} order by id`;
      return { filas, sucesos };
    } catch (error) {
      if (intento >= 8) throw error;
      await new Promise((r) => setTimeout(r, 5000));
    } finally {
      await ver.end({ timeout: 1 }).catch(() => null);
    }
  }
}
const { filas, sucesos } = await leerFinal();
const de = (id: string) => filas.find((f) => f.id === id)!;
assert.deepEqual([de(datos.pedidos[0]).delivery_status, de(datos.pedidos[0]).financial_status], ["delivered", "paid"]);
assert.equal(de(datos.pedidos[1]).delivery_status, "delivered");
assert.equal(de(datos.pedidos[2]).delivery_status, null, "el pedido rechazado no cambia de paso");
console.log(`\n  Pedido en efectivo: ${sucesos.map((s) => s.kind).join(" → ")}`);
console.log(`\n✓ ${n} comprobaciones. Recorrido completo.\n`);

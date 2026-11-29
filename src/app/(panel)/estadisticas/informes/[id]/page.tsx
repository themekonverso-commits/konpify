import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Pagina } from "@/components/panel/pagina";
import { SinTienda } from "@/components/panel/sin-tienda";
import type { InformeAbierto } from "@/components/informes/acciones-informe";
import { PantallaInforme } from "@/components/informes/pantalla-informe";
import { comoUsuario } from "@/lib/db/sesion";
import { predefinido } from "@/lib/informes/predefinidos";
import { catalogo } from "@/lib/informes/registro";
import { ejecutarInforme } from "@/lib/informes/servidor";
import { consultaDe, decodificar, esquemaEstado, estadoInicial, type EstadoInforme } from "@/lib/informes/vista";
import { tiendaActiva } from "@/lib/tiendas";

type Props = { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> };

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  return { title: predefinido(id)?.nombre ?? (id === "nuevo" ? "Informe nuevo" : "Informe") };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export default function Informe(props: Props) {
  return (
    <Suspense fallback={<div className="mx-auto mt-8 h-[560px] w-full max-w-[1280px] animate-pulse rounded-xl bg-card px-8 shadow-xs" />}>
      <Contenido {...props} />
    </Suspense>
  );
}

/** Un informe: predefinido (por su id), guardado (por su uuid) o nuevo. `?q=` lleva los cambios sin guardar. */
async function Contenido({ params, searchParams }: Props) {
  const tienda = await tiendaActiva();
  if (!tienda) {
    return (
      <Pagina titulo="Informe">
        <SinTienda />
      </Pagina>
    );
  }
  const { id } = await params;
  const sp = await searchParams;

  let informe: InformeAbierto;
  let guardado: EstadoInforme;
  const p = predefinido(id);
  if (p) {
    informe = { clave: p.id, nombre: p.nombre, descripcion: p.descripcion, tipo: "predefinido" };
    guardado = p.estado;
  } else if (id === "nuevo") {
    informe = { clave: null, nombre: "Informe nuevo", descripcion: "Elige qué medir, cómo agruparlo y con qué comparar.", tipo: "nuevo" };
    guardado = estadoInicial();
  } else if (UUID.test(id)) {
    const [g] = await comoUsuario((tx) => tx<{ name: string; description: string; definition: unknown }[]>`
      select name, description, definition from public.saved_reports where id = ${id} and store_id = ${tienda.id}`);
    if (!g) notFound();
    informe = { clave: id, nombre: g.name, descripcion: g.description, tipo: "propio" };
    // Si una versión futura cambia el formato, el informe abre con lo que se pueda leer.
    const d = esquemaEstado.safeParse(g.definition);
    guardado = d.success ? d.data : estadoInicial();
  } else {
    notFound();
  }

  const estado = typeof sp.q === "string" ? decodificar(sp.q) : guardado;
  // «Hoy» es el día de calendario de la tienda: los atajos («Últimos 30 días») se calculan desde aquí.
  const hoy = new Date().toLocaleDateString("sv-SE", { timeZone: tienda.timezone });
  const r = await ejecutarInforme(consultaDe(estado, hoy));

  return (
    <Pagina titulo={informe.nombre} descripcion={informe.descripcion || undefined} className="max-w-[1280px]">
      <PantallaInforme
        informe={informe}
        guardado={guardado}
        inicial={estado}
        resultadoInicial={r.ok ? r.resultado : null}
        errorInicial={r.ok ? null : r.error}
        hoy={hoy}
        catalogo={catalogo()}
        moneda={tienda.currency}
        idioma={tienda.locale}
      />
    </Pagina>
  );
}

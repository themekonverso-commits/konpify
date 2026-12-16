"use client";

import { BellRingIcon, XIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { METODO_PAGO } from "@/lib/pedidos/estados";
import { Button } from "@/components/ui/button";
import { formatoDinero } from "@/lib/catalogo/formato";
import {
  CLAVE_PERMISO_DESCARTADO,
  EVENTO_AVISOS,
  guardarPendientes,
  leerPendientes,
  leerPreferencias,
  puenteEscritorio,
  reproducirSonido,
  usarSonidoDeTienda,
  type PreferenciasAvisos,
} from "@/lib/avisos/preferencias";

type Pedido = { id: string; nombre: string; total_cents: number; moneda: string; prueba: boolean; metodo_pago?: string | null; cliente: string | null; creado: string };
type Incidencia = { id: string; tipo: string; mensaje: string; pedido: string; nombre: string };
type Respuesta = { tienda: string; ahora: string; sonido: string | null; pedidos: Pedido[]; incidencias?: Incidencia[]; locale: string };

const INTERVALO = 10_000;
const PREFIJO = /^\(\d+\)\s/;

const MAX_ESPERA = 60_000;

/**
 * Avisa de cada pedido nuevo que entra por la tienda (web o API): sonido, notificación del sistema,
 * un aviso en el panel y el contador en la pestaña (y en el icono de la app de escritorio).
 * Con varias pestañas abiertas solo una consulta y suena (Web Locks).
 */
export function AvisadorPedidos() {
  const router = useRouter();
  const pathname = usePathname();
  const [bloqueado, setBloqueado] = useState(false);
  const [ofrecerPermiso, setOfrecerPermiso] = useState(false);
  const routerRef = useRef(router);
  useEffect(() => {
    routerRef.current = router;
  }, [router]);

  // Al mirar los pedidos, el contador vuelve a cero.
  useEffect(() => {
    if (pathname.startsWith("/pedidos")) guardarPendientes(0);
  }, [pathname]);

  // Contador en el título de la pestaña y en el icono de la app (todas las pestañas).
  useEffect(() => {
    const titulo = document.querySelector("title");
    const pintar = () => {
      let n = leerPendientes();
      // Si ya se está mirando la lista de pedidos, el pedido nuevo cuenta como visto y la lista se actualiza.
      if (n > 0 && location.pathname.startsWith("/pedidos") && document.visibilityState === "visible") {
        routerRef.current.refresh();
        localStorage.setItem("konpify:avisos-pendientes", "0");
        n = 0;
      }
      const base = document.title.replace(PREFIJO, "");
      const nuevo = n > 0 ? `(${n}) ${base}` : base;
      if (document.title !== nuevo) document.title = nuevo;
      puenteEscritorio()?.contador(n);
    };
    pintar();
    const obs = titulo ? new MutationObserver(pintar) : null;
    if (titulo) obs?.observe(titulo, { childList: true, characterData: true, subtree: true });
    window.addEventListener(EVENTO_AVISOS, pintar);
    window.addEventListener("storage", pintar);
    document.addEventListener("visibilitychange", pintar);
    return () => {
      obs?.disconnect();
      window.removeEventListener(EVENTO_AVISOS, pintar);
      window.removeEventListener("storage", pintar);
      document.removeEventListener("visibilitychange", pintar);
    };
  }, []);

  // En el navegador, ofrecer activar los avisos si aún no se ha decidido el permiso.
  useEffect(() => {
    const revisar = () => {
      const p = leerPreferencias();
      setOfrecerPermiso(
        !puenteEscritorio() &&
          p.notificaciones &&
          "Notification" in window &&
          Notification.permission === "default" &&
          localStorage.getItem(CLAVE_PERMISO_DESCARTADO) !== "1",
      );
    };
    revisar();
    window.addEventListener(EVENTO_AVISOS, revisar);
    return () => window.removeEventListener(EVENTO_AVISOS, revisar);
  }, []);

  // Bucle de consulta (solo en la pestaña que tiene el cerrojo).
  useEffect(() => {
    let parar = false;
    let soltar: (() => void) | null = null;
    // Espera interrumpible: al volver la conexión o a la pestaña, se consulta en el acto.
    let despertar: (() => void) | null = null;
    const dormir = (ms: number) =>
      new Promise<void>((r) => {
        const t = setTimeout(r, ms);
        despertar = () => {
          clearTimeout(t);
          r();
        };
      });
    const alVolver = () => {
      if (document.visibilityState === "visible") despertar?.();
    };
    window.addEventListener("online", alVolver);
    document.addEventListener("visibilitychange", alVolver);

    async function avisar(pedidos: Pedido[], locale: string, prefs: PreferenciasAvisos) {
      const dinero = (p: Pedido) => formatoDinero(p.total_cents, p.moneda, locale);
      const uno = pedidos.length === 1 ? pedidos[0] : null;
      const titulo = uno ? `Nuevo pedido ${uno.nombre}` : `${pedidos.length} pedidos nuevos`;
      const cuerpo = uno
        ? [uno.cliente, dinero(uno), uno.metodo_pago ? METODO_PAGO[uno.metodo_pago] ?? null : null, uno.prueba ? "de prueba" : null].filter(Boolean).join(" · ")
        : pedidos.slice(0, 4).map((p) => `${p.nombre} · ${dinero(p)}${p.metodo_pago ? " · efectivo" : ""}`).join("\n");
      const ruta = uno ? `/pedidos/${uno.id}` : "/pedidos";

      guardarPendientes(leerPendientes() + pedidos.length);
      if (prefs.sonido && !(await reproducirSonido(prefs.volumen))) setBloqueado(true);

      toast.success(titulo, { description: cuerpo, duration: 10_000, action: { label: "Ver", onClick: () => routerRef.current.push(ruta) } });

      if (!prefs.notificaciones) return;
      const puente = puenteEscritorio();
      if (puente) {
        puente.notificar({ titulo, cuerpo, ruta });
      } else if ("Notification" in window && Notification.permission === "granted") {
        const n = new Notification(titulo, { body: cuerpo, icon: "/marca/konpify-icono-192.png", tag: `konpify-${ruta}`, silent: true });
        n.onclick = () => {
          window.focus();
          routerRef.current.push(ruta);
          n.close();
        };
      }
    }

    /** Un repartidor rechaza un pedido o no puede entregarlo: aviso que no se cierra solo. */
    async function avisarIncidencias(lista: Incidencia[], prefs: PreferenciasAvisos) {
      if (prefs.sonido && !(await reproducirSonido(prefs.volumen))) setBloqueado(true);
      for (const i of lista) {
        const titulo = i.tipo === "delivery.failed" ? `Pedido ${i.nombre} no entregado` : `Pedido ${i.nombre} sin repartidor`;
        const ruta = `/pedidos/${i.pedido}`;
        toast.error(titulo, { description: i.mensaje, duration: Infinity, closeButton: true, action: { label: "Ver", onClick: () => routerRef.current.push(ruta) } });
        if (!prefs.notificaciones) continue;
        const puente = puenteEscritorio();
        if (puente) puente.notificar({ titulo, cuerpo: i.mensaje, ruta });
        else if ("Notification" in window && Notification.permission === "granted") {
          const n = new Notification(titulo, { body: i.mensaje, icon: "/marca/konpify-icono-192.png", tag: `konpify-incidencia-${i.id}`, silent: true });
          n.onclick = () => {
            window.focus();
            routerRef.current.push(ruta);
            n.close();
          };
        }
      }
      if (location.pathname.startsWith("/pedidos") && document.visibilityState === "visible") routerRef.current.refresh();
    }

    async function bucle() {
      let cursor: string | null = null;
      let tienda: string | null = null;
      const vistos = new Set<string>();
      let espera = INTERVALO;
      while (!parar) {
        try {
          const r = await fetch(`/api/panel/avisos${cursor ? `?desde=${encodeURIComponent(cursor)}` : ""}`, { cache: "no-store" });
          if (!r.ok || !r.headers.get("content-type")?.includes("json")) throw new Error(String(r.status));
          const d = (await r.json()) as Respuesta;
          usarSonidoDeTienda(d.sonido ?? null);
          if (d.tienda !== tienda) {
            // Primera consulta o cambio de tienda: se empieza a contar desde ahora.
            tienda = d.tienda;
            vistos.clear();
          } else {
            const nuevos = d.pedidos.filter((p) => !vistos.has(p.id));
            for (const p of nuevos) vistos.add(p.id);
            if (vistos.size > 500) for (const id of [...vistos].slice(0, 250)) vistos.delete(id);
            const prefs = leerPreferencias();
            const aAvisar = nuevos.filter((p) => prefs.prueba || !p.prueba);
            if (aAvisar.length > 0) await avisar(aAvisar, d.locale, prefs);
            const incidencias = (d.incidencias ?? []).filter((i) => !vistos.has(`i:${i.id}`));
            for (const i of incidencias) vistos.add(`i:${i.id}`);
            if (incidencias.length > 0) await avisarIncidencias(incidencias, prefs);
          }
          cursor = d.ahora;
          espera = INTERVALO;
        } catch {
          // Sin conexión, sesión caducada o error: se reintenta cada vez más despacio (máx. 1 min).
          espera = Math.min(espera * 2, MAX_ESPERA);
        }
        await dormir(espera);
      }
    }

    if (typeof navigator !== "undefined" && "locks" in navigator) {
      void navigator.locks.request("konpify-avisos-pedidos", () => new Promise<void>((res) => {
        soltar = res;
        void bucle().finally(res);
      }));
    } else {
      void bucle();
    }
    return () => {
      parar = true;
      despertar?.();
      soltar?.();
      window.removeEventListener("online", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, []);

  async function activar() {
    await reproducirSonido(0);
    setBloqueado(false);
    if ("Notification" in window && Notification.permission === "default") await Notification.requestPermission();
    window.dispatchEvent(new Event(EVENTO_AVISOS));
  }

  if (!bloqueado && !ofrecerPermiso) return null;

  return (
    <div
      role="status"
      className="fixed right-4 bottom-4 z-50 flex max-w-sm items-start gap-3 rounded-xl border bg-card p-4 text-[13px] shadow-lg print:hidden"
    >
      <BellRingIcon className="mt-0.5 size-4 shrink-0 text-rojo-texto" aria-hidden />
      <div className="grid gap-2.5">
        <p>
          {bloqueado
            ? "Ha entrado un pedido, pero el navegador no dejó sonar el aviso. Actívalo para los próximos."
            : "Activa los avisos para oír un sonido y ver una notificación cada vez que entre un pedido."}
        </p>
        <div className="flex gap-2">
          <Button size="sm" onClick={activar}>
            {bloqueado ? "Activar sonido" : "Activar avisos"}
          </Button>
          {!bloqueado && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                localStorage.setItem(CLAVE_PERMISO_DESCARTADO, "1");
                setOfrecerPermiso(false);
              }}
            >
              Ahora no
            </Button>
          )}
        </div>
      </div>
      {bloqueado && (
        <button type="button" aria-label="Cerrar" className="text-muted-foreground hover:text-foreground" onClick={() => setBloqueado(false)}>
          <XIcon className="size-4" />
        </button>
      )}
    </div>
  );
}

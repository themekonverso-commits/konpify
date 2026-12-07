"use client";

import { MonitorIcon, Volume2Icon } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  EVENTO_AVISOS,
  guardarPreferencias,
  leerPreferencias,
  PREFERENCIAS_POR_DEFECTO,
  puenteEscritorio,
  reproducirSonido,
  type PreferenciasAvisos,
} from "@/lib/avisos/preferencias";

type Permiso = "granted" | "denied" | "default" | "no-disponible" | "escritorio";

function permisoActual(): Permiso {
  if (puenteEscritorio()) return "escritorio";
  if (!("Notification" in window)) return "no-disponible";
  return Notification.permission;
}

function Fila({ id, titulo, descripcion, children }: { id: string; titulo: string; descripcion: string; children: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-6 px-5 py-4">
      <div className="min-w-0">
        <Label htmlFor={id} className="text-sm font-medium">
          {titulo}
        </Label>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{descripcion}</p>
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

export function AjustesNotificaciones() {
  const [p, setP] = useState<PreferenciasAvisos>(PREFERENCIAS_POR_DEFECTO);
  const [permiso, setPermiso] = useState<Permiso>("default");
  const [listo, setListo] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  useEffect(() => {
    const leer = () => {
      setP(leerPreferencias());
      setPermiso(permisoActual());
      setListo(true);
    };
    leer();
    window.addEventListener(EVENTO_AVISOS, leer);
    return () => window.removeEventListener(EVENTO_AVISOS, leer);
  }, []);

  const cambiar = (c: Partial<PreferenciasAvisos>) => {
    const nuevo = { ...p, ...c };
    setP(nuevo);
    guardarPreferencias(nuevo);
  };

  async function probar() {
    setAviso(null);
    const ok = await reproducirSonido(p.volumen);
    if (!ok) setAviso("El navegador no dejó reproducir el sonido. Comprueba que la pestaña no está silenciada.");
  }

  async function pedirPermiso() {
    await Notification.requestPermission();
    setPermiso(permisoActual());
    window.dispatchEvent(new Event(EVENTO_AVISOS));
  }

  if (!listo) return <div className="h-80 animate-pulse rounded-xl bg-card shadow-xs" />;

  return (
    <div className="grid gap-5">
      <section className="divide-y rounded-xl border bg-card shadow-xs">
        <Fila id="aviso-sonido" titulo="Sonido al entrar un pedido" descripcion="Suena en este ordenador cuando un cliente paga en tu tienda.">
          <Switch id="aviso-sonido" checked={p.sonido} onCheckedChange={(v) => cambiar({ sonido: v })} />
        </Fila>
        <div className="flex flex-wrap items-center gap-4 px-5 py-4">
          <Volume2Icon className="size-4 text-muted-foreground" aria-hidden />
          <label htmlFor="volumen" className="text-sm font-medium">
            Volumen
          </label>
          <input
            id="volumen"
            type="range"
            min={0}
            max={100}
            step={5}
            value={Math.round(p.volumen * 100)}
            disabled={!p.sonido}
            onChange={(e) => cambiar({ volumen: Number(e.target.value) / 100 })}
            className="h-1.5 w-48 cursor-pointer accent-[var(--color-primary)] disabled:opacity-50"
          />
          <span className="cifras w-10 text-[13px] text-muted-foreground">{Math.round(p.volumen * 100)} %</span>
          <Button size="sm" variant="outline" onClick={probar} disabled={!p.sonido} className="ml-auto">
            Probar sonido
          </Button>
        </div>
        {aviso && <p className="px-5 py-3 text-[13px] text-rojo-texto">{aviso}</p>}
        <Fila id="aviso-notificacion" titulo="Notificación del sistema" descripcion="Un aviso de Mac, Windows o el navegador con el número de pedido, el cliente y el total. Al pulsarlo se abre el pedido.">
          <Switch id="aviso-notificacion" checked={p.notificaciones} onCheckedChange={(v) => cambiar({ notificaciones: v })} />
        </Fila>
        <Fila id="aviso-prueba" titulo="Avisar también de los pedidos de prueba" descripcion="Los que se pagan con Stripe en modo prueba (tarjeta 4242).">
          <Switch id="aviso-prueba" checked={p.prueba} onCheckedChange={(v) => cambiar({ prueba: v })} />
        </Fila>
      </section>

      {p.notificaciones && permiso !== "escritorio" && permiso !== "granted" && (
        <section className="rounded-xl border bg-card p-5 text-[13px] shadow-xs">
          {permiso === "default" && (
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p>El navegador todavía no tiene permiso para mostrar notificaciones de Konpify.</p>
              <Button size="sm" onClick={pedirPermiso}>
                Permitir notificaciones
              </Button>
            </div>
          )}
          {permiso === "denied" && (
            <p>
              El navegador tiene bloqueadas las notificaciones de Konpify. Actívalas desde el candado de la barra de direcciones › Notificaciones › Permitir, y recarga la página.
            </p>
          )}
          {permiso === "no-disponible" && <p>Este navegador no admite notificaciones. El sonido y el aviso dentro del panel siguen funcionando.</p>}
        </section>
      )}

      <section className="flex gap-3 rounded-xl border bg-card p-5 text-[13px] text-muted-foreground shadow-xs">
        <MonitorIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
        {permiso === "escritorio" ? (
          <p>
            Estás en la app de escritorio: el sonido suena aunque la ventana esté minimizada o cerrada. Konpify sigue abierto en la barra de menús (Mac) o junto al reloj (Windows) para avisarte; para cerrarlo del todo, usa «Salir».
          </p>
        ) : (
          <p>
            En el navegador los avisos solo llegan con una pestaña del panel abierta, y la primera vez hay que hacer un clic en la página para que pueda sonar. Si la pestaña está en segundo plano, el aviso puede tardar hasta un minuto. Para avisos al instante, aunque cierres la ventana, usa la app de escritorio de Konpify para Mac o Windows.
          </p>
        )}
      </section>
    </div>
  );
}

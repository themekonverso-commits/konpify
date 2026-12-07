"use client";

import { MusicIcon, PauseIcon, PlayIcon, UploadIcon } from "lucide-react";
import { useEffect, useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { quitarSonidoPedido, subirSonidoPedido } from "@/lib/avisos/acciones";
import { leerPreferencias, rutaSonido, usarSonidoDeTienda } from "@/lib/avisos/preferencias";

const MAX_BYTES = 2 * 1024 * 1024;

export type SonidoActual = {
  huella: string;
  nombre: string;
  bytes: number;
  duracionMs: number | null;
  subido: string;
} | null;

const segundos = (ms: number) => `${(ms / 1000).toLocaleString("es-ES", { maximumFractionDigits: 1 })} s`;
const peso = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toLocaleString("es-ES", { maximumFractionDigits: 1 })} MB`);

/** Duración del MP3 según el navegador. Si no lo puede leer, no sonaría: se rechaza antes de subirlo. */
function medirDuracion(archivo: File): Promise<number> {
  return new Promise((resolver, rechazar) => {
    const url = URL.createObjectURL(archivo);
    const a = new Audio();
    const fin = (fn: () => void) => {
      URL.revokeObjectURL(url);
      fn();
    };
    a.preload = "metadata";
    a.onloadedmetadata = () => fin(() => (Number.isFinite(a.duration) && a.duration > 0 ? resolver(Math.round(a.duration * 1000)) : rechazar(new Error())));
    a.onerror = () => fin(() => rechazar(new Error()));
    a.src = url;
  });
}

export function SonidoTienda({ sonido, dueno }: { sonido: SonidoActual; dueno: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const reproductor = useRef<HTMLAudioElement | null>(null);
  const [sonando, setSonando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pendiente, iniciar] = useTransition();
  const huella = sonido?.huella ?? null;

  // El resto del panel (el aviso y «Probar sonido») usa el mismo sonido.
  useEffect(() => {
    usarSonidoDeTienda(huella);
  }, [huella]);

  useEffect(() => () => reproductor.current?.pause(), []);

  function escuchar() {
    if (sonando) {
      reproductor.current?.pause();
      setSonando(false);
      return;
    }
    reproductor.current?.pause();
    const a = new Audio(rutaSonido(huella));
    a.volume = leerPreferencias().volumen || 0.8;
    a.onended = () => setSonando(false);
    reproductor.current = a;
    a.play().then(() => setSonando(true), () => setError("El navegador no dejó reproducir el sonido. Comprueba que la pestaña no está silenciada."));
  }

  async function elegido(archivo: File | undefined) {
    if (input.current) input.current.value = "";
    if (!archivo) return;
    setError(null);
    if (!/\.mp3$/i.test(archivo.name) && archivo.type !== "audio/mpeg") return setError("El archivo tiene que ser un MP3.");
    if (archivo.size > MAX_BYTES) return setError(`El archivo pesa ${peso(archivo.size)} y el máximo son 2 MB. Usa uno más corto o con menos calidad.`);
    let duracion: number;
    try {
      duracion = await medirDuracion(archivo);
    } catch {
      return setError("Este navegador no puede reproducir ese archivo. Comprueba que es un MP3 válido.");
    }
    const form = new FormData();
    form.set("archivo", archivo);
    form.set("duracion_ms", String(duracion));
    iniciar(async () => {
      const r = await subirSonidoPedido({}, form);
      if (r.error) setError(r.error);
      else if (r.ok) toast.success(r.ok);
    });
  }

  function quitar() {
    setError(null);
    reproductor.current?.pause();
    setSonando(false);
    iniciar(async () => {
      const r = await quitarSonidoPedido();
      if (r.error) setError(r.error);
      else if (r.ok) toast.success(r.ok);
    });
  }

  const largo = sonido?.duracionMs != null && sonido.duracionMs > 10_000;

  return (
    <section className="rounded-xl border bg-card shadow-xs">
      <div className="px-5 pt-4 pb-3">
        <h2 className="text-sm font-medium">Sonido del aviso</h2>
        <p className="mt-0.5 text-[13px] text-muted-foreground">
          Es el de tu tienda: lo oye todo tu equipo, en el navegador y en la app de escritorio. Suena entero, dure lo que dure el archivo.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t px-5 py-4">
        <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <MusicIcon className="size-4 text-muted-foreground" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium" data-testid="sonido-nombre">
            {sonido ? sonido.nombre : "Moneda de Konpify"}
          </p>
          <p className="text-[12px] text-muted-foreground">
            {sonido
              ? [sonido.duracionMs != null ? segundos(sonido.duracionMs) : null, peso(sonido.bytes), `subido el ${sonido.subido}`].filter(Boolean).join(" · ")
              : "El sonido de serie. Sube un MP3 para usar el tuyo."}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={escuchar} disabled={pendiente}>
          {sonando ? <PauseIcon /> : <PlayIcon />}
          {sonando ? "Parar" : "Escuchar"}
        </Button>
        {dueno && (
          <>
            <input ref={input} type="file" accept=".mp3,audio/mpeg" className="sr-only" aria-label="Archivo MP3" onChange={(e) => elegido(e.target.files?.[0])} />
            <Button size="sm" onClick={() => input.current?.click()} disabled={pendiente}>
              <UploadIcon />
              {pendiente ? "Guardando…" : sonido ? "Cambiar MP3" : "Subir MP3"}
            </Button>
            {sonido && (
              <Button size="sm" variant="ghost" onClick={quitar} disabled={pendiente}>
                Volver al de Konpify
              </Button>
            )}
          </>
        )}
      </div>
      {largo && (
        <p className="border-t px-5 py-3 text-[13px] text-muted-foreground">
          Dura {segundos(sonido.duracionMs!)}: sonará entero cada vez que entre un pedido.
        </p>
      )}
      {error && (
        <p role="alert" className="border-t px-5 py-3 text-[13px] font-medium text-rojo-texto">
          {error}
        </p>
      )}
      <p className="border-t px-5 py-3 text-[12px] text-muted-foreground">
        {dueno ? "Solo MP3, de hasta 2 MB (unos 2 minutos)." : "Solo el dueño de la tienda puede cambiarlo."}
      </p>
    </section>
  );
}

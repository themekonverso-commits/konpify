"use client";

import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { esLista, tipoBase, type Validaciones } from "@/lib/metacampos/tipos";

export type Referencias = {
  productos: { id: string; titulo: string }[];
  colecciones: { id: string; titulo: string }[];
  variantes: { id: string; titulo: string }[];
  metaobjetos: { id: string; titulo: string }[];
};

const claseSelect =
  "h-9 w-full rounded-lg border border-input bg-white px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-sm";
const claseInput = "h-9 bg-white text-base md:text-sm";

function opcionesDe(tipo: string, refs: Referencias) {
  switch (tipoBase(tipo)) {
    case "product_reference":
      return refs.productos;
    case "collection_reference":
      return refs.colecciones;
    case "variant_reference":
      return refs.variantes;
    case "metaobject_reference":
      return refs.metaobjetos;
    default:
      return null;
  }
}

/**
 * Campo de formulario para un metacampo, según su tipo. Trabaja siempre con el
 * valor en texto (el mismo formato que se guarda): listas como JSON, dinero y
 * valoración como objeto JSON. La validación definitiva la hace el servidor.
 */
export function CampoMetacampo({
  id,
  tipo,
  valor,
  validaciones = {},
  referencias,
  alCambiar,
}: {
  id: string;
  tipo: string;
  valor: string;
  validaciones?: Validaciones;
  referencias: Referencias;
  alCambiar: (valor: string) => void;
}) {
  const base = tipoBase(tipo);
  const opciones = opcionesDe(tipo, referencias);

  if (esLista(tipo)) {
    let lista: string[] = [];
    try {
      lista = valor ? (JSON.parse(valor) as unknown[]).map(String) : [];
    } catch {
      lista = [];
    }
    if (opciones) {
      return (
        <ul className="grid max-h-48 gap-1.5 overflow-y-auto rounded-lg border bg-white p-2">
          {opciones.length === 0 && <li className="text-[13px] text-muted-foreground">No hay elementos para elegir.</li>}
          {opciones.map((o) => (
            <li key={o.id}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  className="size-4 accent-[var(--primary)]"
                  checked={lista.includes(o.id)}
                  onChange={(e) => {
                    const nueva = e.target.checked ? [...lista, o.id] : lista.filter((x) => x !== o.id);
                    alCambiar(nueva.length ? JSON.stringify(nueva) : "");
                  }}
                />
                <span className="truncate">{o.titulo}</span>
              </label>
            </li>
          ))}
        </ul>
      );
    }
    return (
      <Textarea
        id={id}
        rows={3}
        value={lista.join("\n")}
        placeholder="Un valor por línea"
        onChange={(e) => {
          const elementos = e.target.value.split("\n");
          alCambiar(elementos.some((x) => x.trim()) ? JSON.stringify(elementos) : "");
        }}
        className="bg-white text-base md:text-sm"
      />
    );
  }

  if (opciones) {
    return (
      <select id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} className={claseSelect}>
        <option value="">— Sin seleccionar —</option>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.titulo}
          </option>
        ))}
      </select>
    );
  }

  switch (base) {
    case "multi_line_text_field":
    case "rich_text_field":
      return <Textarea id={id} rows={4} value={valor} onChange={(e) => alCambiar(e.target.value)} className="bg-white text-base md:text-sm" />;
    case "boolean":
      return (
        <select id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} className={claseSelect}>
          <option value="">— Sin valor —</option>
          <option value="true">Verdadero</option>
          <option value="false">Falso</option>
        </select>
      );
    case "number_integer":
    case "number_decimal":
      return <Input id={id} inputMode={base === "number_integer" ? "numeric" : "decimal"} value={valor} onChange={(e) => alCambiar(e.target.value)} className={`cifras ${claseInput}`} />;
    case "date":
      return <Input id={id} type="date" value={valor} onChange={(e) => alCambiar(e.target.value)} className={claseInput} />;
    case "date_time":
      return (
        <Input
          id={id}
          type="datetime-local"
          value={valor ? valor.slice(0, 16) : ""}
          onChange={(e) => alCambiar(e.target.value ? new Date(e.target.value).toISOString() : "")}
          className={claseInput}
        />
      );
    case "color":
      return (
        <div className="flex gap-2">
          <input
            type="color"
            aria-label="Elegir color"
            value={/^#[0-9a-f]{6}$/i.test(valor) ? valor : "#000000"}
            onChange={(e) => alCambiar(e.target.value)}
            className="h-9 w-12 cursor-pointer rounded-lg border bg-white p-1"
          />
          <Input id={id} value={valor} placeholder="#de2a2a" onChange={(e) => alCambiar(e.target.value)} className={`font-mono ${claseInput}`} />
        </div>
      );
    case "money": {
      let importe = "";
      try {
        importe = valor ? String((JSON.parse(valor) as { amount?: string }).amount ?? "") : "";
      } catch {
        importe = valor;
      }
      return (
        <Input
          id={id}
          inputMode="decimal"
          value={importe.replace(".", ",")}
          placeholder="0,00"
          onChange={(e) => alCambiar(e.target.value ? JSON.stringify({ amount: e.target.value, currency_code: "EUR" }) : "")}
          className={`cifras ${claseInput}`}
        />
      );
    }
    case "rating": {
      let nota = "";
      try {
        nota = valor ? String((JSON.parse(valor) as { value?: string }).value ?? "") : "";
      } catch {
        nota = valor;
      }
      return (
        <Input
          id={id}
          inputMode="decimal"
          value={nota}
          placeholder={`0 a ${validaciones.scale_max ?? 5}`}
          onChange={(e) => alCambiar(e.target.value)}
          className={`cifras ${claseInput}`}
        />
      );
    }
    case "json":
      return <Textarea id={id} rows={4} value={valor} spellCheck={false} onChange={(e) => alCambiar(e.target.value)} className="bg-white font-mono text-base md:text-sm" />;
    default:
      if (validaciones.choices?.length) {
        return (
          <select id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} className={claseSelect}>
            <option value="">— Sin valor —</option>
            {validaciones.choices.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        );
      }
      return <Input id={id} value={valor} onChange={(e) => alCambiar(e.target.value)} className={claseInput} />;
  }
}

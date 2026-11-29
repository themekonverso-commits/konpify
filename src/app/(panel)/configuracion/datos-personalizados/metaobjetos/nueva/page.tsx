import type { Metadata } from "next";
import { FormMetaobjeto } from "../form-metaobjeto";

export const metadata: Metadata = { title: "Agregar metaobjeto" };

export default function NuevoMetaobjeto() {
  return (
    <div className="mx-auto w-full max-w-[1000px] px-4 py-6 md:px-8 md:py-8">
      <FormMetaobjeto
        inicial={{
          nombre: "",
          tipo: "",
          descripcion: "",
          campoNombre: "",
          accesoTienda: true,
          publicable: true,
          campos: [{ clave: "titulo", nombre: "Título", descripcion: "", tipo: "single_line_text_field", lista: false, obligatorio: true, validaciones: {} }],
        }}
      />
    </div>
  );
}

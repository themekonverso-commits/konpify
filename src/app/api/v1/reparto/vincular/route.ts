import { ErrorApi } from "@/lib/api/http";
import { comoServicio } from "@/lib/db/contextos";
import { CABECERAS, errorDeReparto, identificar, respuestaError } from "@/lib/reparto/api";

/**
 * POST /api/v1/reparto/vincular — primera entrada del repartidor en la app.
 * Si el email verificado de su cuenta de Clerk coincide con un repartidor activo de la tienda, se
 * guarda su cuenta. Repetirlo no cambia nada. El email sale del token, no del cuerpo.
 */
export async function POST(req: Request) {
  try {
    const { tienda, clerk } = await identificar(req);
    const email = clerk.emailVerificado ? clerk.email : null;
    try {
      const datos = await comoServicio(async (tx) => {
        const [{ id }] = await tx<{ id: string }[]>`select privado.reparto_vincular(${tienda}, ${clerk.clerkId}, ${email}) as id`;
        const [{ yo }] = await tx<{ yo: unknown }[]>`select privado.reparto_yo(${tienda}, ${id}) as yo`;
        return yo;
      });
      return Response.json(datos, { headers: CABECERAS });
    } catch (error) {
      if ((error as { code?: string })?.code === "RP403") {
        throw new ErrorApi(403, "no_eres_repartidor", "Tu cuenta no está dada de alta como repartidor.");
      }
      errorDeReparto(error);
    }
  } catch (error) {
    return respuestaError(error, "vincular");
  }
}

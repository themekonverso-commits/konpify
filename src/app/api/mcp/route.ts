import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { autenticarMcp, ErrorMcpAuth } from "@/lib/mcp/contexto";
import { registrarHerramientas } from "@/lib/mcp/herramientas";

/**
 * MCP de Konpify (Streamable HTTP, sin estado): Claude se conecta con una clave kp_mcp_…
 * y opera la tienda como la persona que creó la clave. Ver docs/MCP.md.
 */
export const maxDuration = 60;

async function manejar(req: Request): Promise<Response> {
  let ctx;
  try {
    ctx = await autenticarMcp(req);
  } catch (error) {
    if (error instanceof ErrorMcpAuth) {
      return Response.json(
        { jsonrpc: "2.0", error: { code: -32001, message: error.message }, id: null },
        { status: error.estado, headers: error.estado === 401 ? { "WWW-Authenticate": 'Bearer realm="konpify-mcp"' } : {} },
      );
    }
    throw error;
  }
  const servidor = new McpServer(
    { name: "konpify", version: "1.0.0" },
    {
      instructions:
        `Konpify: panel de la tienda «${ctx.nombreTienda}» (${ctx.moneda}). Importes en céntimos en las entradas y salidas *_cents; ` +
        "en las respuestas al usuario escríbelos como dinero. Las herramientas marcadas como delicadas devuelven primero un resumen " +
        "y un código de confirmación: enséñale el resumen al usuario y vuelve a llamar con `confirmacion` solo si dice que sí. " +
        "Nunca confirmes por tu cuenta.",
    },
  );
  registrarHerramientas(servidor, ctx);
  const transporte = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await servidor.connect(transporte);
  return transporte.handleRequest(req);
}

export const POST = manejar;
export const GET = manejar;
export const DELETE = manejar;

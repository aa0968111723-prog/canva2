import { createFileRoute } from "@tanstack/react-router";
import { loadPublication } from "@/lib/publish/actions";
import { handleMcpRequestAsync, mcpCorsPreflight } from "@/lib/publish/mcp";

async function serve({ request, params }: { request: Request; params: { id: string } }) {
  if (request.method === "OPTIONS") return mcpCorsPreflight();
  const pub = await loadPublication(params.id);
  if (!pub) {
    return new Response(JSON.stringify({ error: "not found" }), {
      status: 404,
      headers: { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" },
    });
  }
  return handleMcpRequestAsync(request, pub);
}

export const Route = createFileRoute("/mcp/$id")({
  server: {
    handlers: {
      GET: serve,
      POST: serve,
      OPTIONS: serve,
    },
  },
});

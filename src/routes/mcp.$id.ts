import { createFileRoute } from "@tanstack/react-router";
import { loadPublication } from "@/lib/publish/actions";
import { handleMcpRequestAsync, mcpCorsPreflight, mcpNotFound } from "@/lib/publish/mcp";

async function serve({ request, params }: { request: Request; params: { id: string } }) {
  if (request.method === "OPTIONS") return mcpCorsPreflight(request);
  try {
    const pub = await loadPublication(params.id);
    if (!pub) return mcpNotFound(request);
    return handleMcpRequestAsync(request, pub);
  } catch {
    return mcpNotFound(request);
  }
}

export const Route = createFileRoute("/mcp/$id")({
  server: {
    handlers: {
      GET: serve,
      POST: serve,
      DELETE: serve,
      OPTIONS: serve,
    },
  },
});

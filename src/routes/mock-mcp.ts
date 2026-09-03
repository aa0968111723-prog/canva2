import { createFileRoute } from "@tanstack/react-router";
import { handleMockMcpRequest } from "@/lib/mcp/mock";

async function serve({ request }: { request: Request }) {
  return handleMockMcpRequest(request);
}

export const Route = createFileRoute("/mock-mcp")({
  server: {
    handlers: {
      GET: serve,
      POST: serve,
      OPTIONS: serve,
    },
  },
});

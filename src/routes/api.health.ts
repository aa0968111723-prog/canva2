import { createFileRoute } from "@tanstack/react-router";
import { healthPayload } from "@/lib/health";

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () =>
        Response.json(healthPayload(), {
          headers: { "Cache-Control": "no-store" },
        }),
    },
  },
});

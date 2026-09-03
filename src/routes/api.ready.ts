import { createFileRoute } from "@tanstack/react-router";
import { publishesSchemaReady } from "@/lib/db";
import { readyPayload } from "@/lib/health";

export const Route = createFileRoute("/api/ready")({
  server: {
    handlers: {
      GET: async () => {
        const base = readyPayload();
        try {
          const schema = await publishesSchemaReady();
          if (!schema.ok) {
            return Response.json(
              { ...base, ok: false, checks: { app: true, publishes: false, missing: schema.missing } },
              { status: 503, headers: { "Cache-Control": "no-store" } },
            );
          }
          return Response.json(
            { ...base, checks: { app: true, publishes: true } },
            { headers: { "Cache-Control": "no-store" } },
          );
        } catch (err) {
          return Response.json(
            {
              ...base,
              ok: false,
              checks: { app: true, publishes: false },
              error: err instanceof Error ? err.message : "db",
            },
            { status: 503, headers: { "Cache-Control": "no-store" } },
          );
        }
      },
    },
  },
});

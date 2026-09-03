import { createFileRoute } from "@tanstack/react-router";
import { runSelftest } from "@/lib/health";

export const Route = createFileRoute("/api/selftest")({
  server: {
    handlers: {
      GET: async () => {
        const result = runSelftest();
        return Response.json(
          { ...result, name: "folio", path: "/api/selftest" },
          {
            status: result.ok ? 200 : 500,
            headers: { "Cache-Control": "no-store" },
          },
        );
      },
    },
  },
});

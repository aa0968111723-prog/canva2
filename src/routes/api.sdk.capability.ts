import { createFileRoute } from "@tanstack/react-router";
import { demoCapabilityGrant, isCapabilityToken } from "@/lib/site/sdk/capability";
import { SDK_DEMO_ID } from "@/lib/site/sdk/demo-doc";
import { sanitizeDocumentId } from "@/lib/site/sdk/url";

export const Route = createFileRoute("/api/sdk/capability")({
  server: {
    handlers: {
      GET: async ({ request }) => {
        const url = new URL(request.url);
        const documentId = sanitizeDocumentId(url.searchParams.get("documentId") || SDK_DEMO_ID) || SDK_DEMO_ID;
        if (documentId !== SDK_DEMO_ID) {
          return Response.json(
            {
              ok: false,
              error: {
                code: "permission_denied",
                message: "正式文件請由你的後端把發布時的寫入 token 換成短效、限定文件與 scope 的 capability token，不要把密鑰送到瀏覽器。",
              },
            },
            { status: 403, headers: { "Cache-Control": "no-store" } },
          );
        }
        const grant = demoCapabilityGrant(documentId);
        if (!isCapabilityToken(grant.token)) {
          return Response.json({ ok: false, error: { code: "invalid_config", message: "無法發行 token" } }, { status: 500 });
        }
        return Response.json(
          { ok: true, grant },
          { headers: { "Cache-Control": "no-store" } },
        );
      },
    },
  },
});

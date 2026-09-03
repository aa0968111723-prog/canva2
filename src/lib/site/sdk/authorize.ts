import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { loadPublication } from "@/lib/publish/actions";
import { verifyWriteToken } from "@/lib/publish/mcp-protocol";
import { isCapabilityToken, isDemoCapabilityToken } from "./capability.ts";
import { SDK_DEMO_ID } from "./demo-doc.ts";

export const authorizeStudioWrite = createServerFn({ method: "POST" })
  .validator(
    z.object({
      id: z.string().min(1).max(40),
      token: z.string().min(8).max(160),
    }),
  )
  .handler(async ({ data }) => {
    if (!isCapabilityToken(data.token)) {
      return { write: false, persist: false, reason: "capability token 格式無效" };
    }
    if (data.id === SDK_DEMO_ID) {
      const ok = isDemoCapabilityToken(data.token);
      return {
        write: ok,
        persist: false,
        reason: ok ? undefined : "示範稿只接受 folio_cap_demo_… token",
      };
    }
    const pub = await loadPublication(data.id);
    if (!pub) return { write: false, persist: false, reason: "找不到文件" };
    const ok = verifyWriteToken(data.token, pub.writeTokenHash);
    return { write: ok, persist: ok, reason: ok ? undefined : "權限不足或 token 已失效" };
  });

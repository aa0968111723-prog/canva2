import { applyCommand } from "@/lib/commands/apply";
import { inspectDoc } from "@/lib/commands/inspect";
import { MAX_SNAPSHOT_CHARS, MAX_TEXT_CHARS, parseCommand } from "@/lib/commands/parse";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { assertMcpEndpoint } from "@/lib/mcp/url";
import { DESIGN_BRIDGE_CHANNEL, GROK_PREVIEW_CHANNEL } from "@/lib/site/bridge/protocol";
import { demoCapabilityGrant, grantIsFresh } from "@/lib/site/sdk/capability";
import { classifyFrameHeaders } from "@/lib/site/frame";
import { publicHttpUrl, sanitizeSiteUrl } from "@/lib/site/url";

export type Check = { id: string; ok: boolean; detail: string };

export function healthPayload() {
  return {
    ok: true as const,
    status: "ok",
    name: "folio",
    service: "folio-design-editor",
  };
}

export function readyPayload() {
  return {
    ok: true as const,
    status: "ready",
    name: "folio",
    checks: { app: true },
  };
}

function check(id: string, ok: boolean, detail: string): Check {
  return { id, ok, detail };
}

export function runSelftest(): { ok: boolean; checks: Check[] } {
  const checks: Check[] = [];

  const parsed = parseCommand({ op: "addObject", object: { type: "rect", id: "h1", x: 0, y: 0, width: 10, height: 10 } });
  checks.push(check("parse_command", parsed.ok, parsed.ok ? "指令可解析" : parsed.error.message));

  const empty = createDoc({ name: "空稿", width: 400, height: 400, dpi: 72, unit: "px" });
  const inspect = inspectDoc(empty);
  checks.push(check("empty_doc", inspect.objects.length === 0 && inspect.artboards.length >= 1, `空文件 ${inspect.objects.length} 物件`));

  const added = applyCommand(empty, {
    op: "addObject",
    object: makeRect({ id: "r-health", x: 8, y: 8, width: 40, height: 24 }),
  });
  checks.push(check("apply_command", added.ok, added.ok ? added.after : added.error?.message ?? "失敗"));

  const sanitized = sanitizeSiteUrl("https://example.com/app?access_token=abc&ok=1");
  checks.push(
    check(
      "strip_secrets",
      sanitized.ok && !sanitized.url.searchParams.has("access_token") && sanitized.url.searchParams.get("ok") === "1",
      sanitized.ok ? `剝離 ${sanitized.stripped.join(",")}` : sanitized.message,
    ),
  );

  const decimal = publicHttpUrl("http://2852039166/");
  const meta = publicHttpUrl("http://metadata.google.internal/");
  const ula = publicHttpUrl("http://[fd00::1]/");
  checks.push(check("site_ssrf", !decimal.ok && !meta.ok && !ula.ok, "拒絕小數 IPv4、metadata 與 IPv6 ULA"));

  const mcpMeta = assertMcpEndpoint("http://169.254.169.254/latest/meta-data/");
  const mcpFile = assertMcpEndpoint("file:///etc/passwd");
  checks.push(check("mcp_ssrf", !mcpMeta.ok && !mcpFile.ok, "MCP 拒絕 metadata 與 file:"));

  const design = String(DESIGN_BRIDGE_CHANNEL);
  const preview = String(GROK_PREVIEW_CHANNEL);
  checks.push(
    check(
      "bridge_isolation",
      design === "folio-design-bridge" && preview === "grok-preview-bridge",
      "外部網站橋接與 Grok 預覽橋接分離",
    ),
  );

  const fresh = demoCapabilityGrant("demo", 60_000);
  const expired = demoCapabilityGrant("demo", -1);
  checks.push(check("capability_ttl", grantIsFresh(fresh) && !grantIsFresh(expired), "capability token 有期限"));

  const long = parseCommand({ op: "updateText", id: "t1", text: "字".repeat(MAX_TEXT_CHARS + 1) });
  checks.push(check("long_text", !long.ok, long.ok ? "未拒絕長文字" : long.error.message));

  const huge = parseCommand({
    op: "importSite",
    url: "https://example.com",
    mode: "snapshot",
    snapshotImage: `data:image/png;base64,${"A".repeat(MAX_SNAPSHOT_CHARS)}`,
  });
  checks.push(check("huge_image", !huge.ok, huge.ok ? "未拒絕超大截圖" : huge.error.message));

  const blocked = classifyFrameHeaders({
    xFrameOptions: "DENY",
    embedderOrigin: "http://127.0.0.1:8080",
    targetOrigin: "https://example.com",
  });
  const offline = classifyFrameHeaders({ offline: true });
  checks.push(check("iframe_block", blocked.state === "xfo" && offline.state === "offline", "iframe 阻擋與離線有明確原因"));

  const ok = checks.every((c) => c.ok);
  return { ok, checks };
}
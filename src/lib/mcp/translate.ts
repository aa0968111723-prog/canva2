import { parseCommand } from "@/lib/commands/parse";
import type { FolioCommand } from "@/lib/commands/types";
import type { McpCitation, McpDesignPatch } from "@/lib/mcp/types";
import { asRecord, str, summarizeUnknown } from "@/lib/mcp/protocol";

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function citationsOf(v: unknown): McpCitation[] {
  if (!Array.isArray(v)) return [];
  const out: McpCitation[] = [];
  for (const item of v) {
    const r = asRecord(item);
    const uri = str(r.uri);
    const title = str(r.title) || uri;
    if (uri || title) out.push({ title, uri });
  }
  return out;
}

function extractFolio(raw: unknown): Record<string, unknown> | null {
  if (!isRecord(raw)) return null;
  if (isRecord(raw.folio)) return raw.folio;
  if (isRecord(raw.structuredContent) && isRecord(raw.structuredContent.folio)) return raw.structuredContent.folio;
  const content = raw.content;
  if (Array.isArray(content)) {
    for (const part of content) {
      const p = asRecord(part);
      const text = str(p.text);
      if (!text) continue;
      const trimmed = text.trim();
      if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
        try {
          const parsed = JSON.parse(trimmed) as unknown;
          const inner = extractFolio(parsed);
          if (inner) return inner;
          if (isRecord(parsed) && (parsed.commands || parsed.tokens || parsed.objects)) return parsed;
        } catch {
          /* not json */
        }
      }
    }
  }
  if (raw.commands || raw.tokens || raw.objects) return raw;
  return null;
}

function validCommands(raw: unknown): { ok: true; commands: FolioCommand[] } | { ok: false; reason: string } {
  if (!Array.isArray(raw) || !raw.length) return { ok: true, commands: [] };
  const commands: FolioCommand[] = [];
  for (const item of raw) {
    const parsed = parseCommand(item);
    if (!parsed.ok) return { ok: false, reason: `無法驗證指令：${parsed.error.message}` };
    if (parsed.command.op === "publish") return { ok: false, reason: "MCP 不可直接發布" };
    commands.push(parsed.command);
  }
  return { ok: true, commands };
}

function tokensToCommands(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: unknown[] = [];
  for (const item of raw) {
    const t = asRecord(item);
    if (!str(t.name) || typeof t.value !== "string") continue;
    out.push({
      op: "updateToken",
      token: {
        id: str(t.id) || str(t.name),
        name: str(t.name),
        kind: str(t.kind) || "color",
        value: t.value,
      },
      replaceUsage: false,
    });
  }
  return out;
}

function objectsToCommands(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: unknown[] = [];
  for (const item of raw) {
    const o = asRecord(item);
    if (!str(o.type)) continue;
    out.push({ op: "addObject", object: o });
  }
  return out;
}

function annotationsToCommands(raw: unknown): unknown[] {
  if (!Array.isArray(raw)) return [];
  const out: unknown[] = [];
  for (const item of raw) {
    const a = asRecord(item);
    const x = typeof a.x === "number" ? a.x : 40;
    const y = typeof a.y === "number" ? a.y : 40;
    const w = typeof a.width === "number" ? a.width : 220;
    const h = typeof a.height === "number" ? a.height : 48;
    const label = str(a.label) || str(a.text) || "註解";
    out.push({
      op: "addObject",
      object: {
        type: "rect",
        name: `註解框 · ${label}`,
        x,
        y,
        width: w,
        height: h,
        fill: { kind: "none" },
        stroke: { color: "#c45c5c", width: 1.5, opacity: 1, cap: "butt", join: "miter", dash: [6, 4], align: "center" },
      },
    });
    out.push({
      op: "addObject",
      object: {
        type: "text",
        name: `註解 · ${label}`,
        x: x + 8,
        y: y + 8,
        width: Math.max(80, w - 16),
        text: label,
        fontSize: 12,
        fontWeight: 500,
        fontFamily: "IBM Plex Mono",
        fill: { kind: "solid", color: "#c45c5c", opacity: 1 },
      },
    });
  }
  return out;
}

function empty(reason: string, citations: McpCitation[] = []): McpDesignPatch {
  return {
    verified: false,
    reason,
    title: "未驗證的 MCP 結果",
    summary: reason,
    kind: "none",
    commands: [],
    citations,
  };
}

export function translateMcpResult(raw: unknown): McpDesignPatch {
  const folio = extractFolio(raw);
  if (!folio) {
    return empty("遠端沒有可驗證的設計變更格式，已標記為未驗證，不會自動套用。");
  }
  const citations = citationsOf(folio.citations);
  const kindRaw = str(folio.kind);
  const kind = (["none", "tokens", "objects", "annotations", "audit", "commands", "image"] as const).includes(kindRaw as McpDesignPatch["kind"])
    ? (kindRaw as McpDesignPatch["kind"])
    : "commands";

  let candidates: unknown[] = [];
  if (Array.isArray(folio.commands) && folio.commands.length) candidates = folio.commands;
  else if (Array.isArray(folio.tokens) && folio.tokens.length) candidates = tokensToCommands(folio.tokens);
  else if (Array.isArray(folio.objects) && folio.objects.length) candidates = objectsToCommands(folio.objects);
  else if (Array.isArray(folio.annotations) && folio.annotations.length) candidates = annotationsToCommands(folio.annotations);

  const parsed = validCommands(candidates);
  if (!parsed.ok) return empty(parsed.reason, citations);

  const verifiedFlag = folio.verified === true;
  if (candidates.length && !verifiedFlag) {
    return empty("遠端標記為未驗證，不可自動套用。", citations);
  }
  if (!verifiedFlag && !parsed.commands.length) {
    return {
      verified: true,
      title: str(folio.title) || "已讀取",
      summary: str(folio.summary) || "沒有可套用的畫布變更。",
      kind: "none",
      commands: [],
      citations,
    };
  }
  if (!verifiedFlag) return empty("結果未通過驗證。", citations);

  return {
    verified: true,
    title: str(folio.title) || (parsed.commands.length ? "設計變更預覽" : "已讀取"),
    summary: str(folio.summary) || (parsed.commands.length ? `將預覽 ${parsed.commands.length} 條指令，確認後才寫入。` : summarizeUnknown(folio, 160)),
    kind: parsed.commands.length ? kind : "none",
    commands: JSON.parse(JSON.stringify(parsed.commands)) as McpDesignPatch["commands"],
    citations,
  };
}

export function outputSummaryOf(patch: McpDesignPatch, fallback: string) {
  if (!patch.verified) return patch.reason || fallback;
  if (patch.commands.length) return `${patch.title} · ${patch.commands.length} 條指令待確認`;
  return patch.summary || fallback;
}

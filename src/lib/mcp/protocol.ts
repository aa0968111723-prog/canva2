import { MCP_CLIENT_MAX_BODY, type Json, type McpPublicResource, type McpPublicTool, type McpScope } from "@/lib/mcp/types";

export type Rpc = {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: { code?: number; message?: string; data?: unknown };
};

export function jsonRpcRequest(id: string | number, method: string, params?: unknown): Rpc {
  return { jsonrpc: "2.0", id, method, params };
}

export function jsonRpcOk(id: string | number | null | undefined, result: unknown): Rpc {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

export function jsonRpcError(id: string | number | null | undefined, code: number, message: string, data?: unknown): Rpc {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message, data } };
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

export function asRecord(v: unknown): Record<string, unknown> {
  return isRecord(v) ? v : {};
}

export function str(v: unknown) {
  return typeof v === "string" ? v : "";
}

export function summarizeUnknown(v: unknown, limit = 180): string {
  if (v == null) return "";
  if (typeof v === "string") return v.slice(0, limit);
  try {
    return JSON.stringify(v).slice(0, limit);
  } catch {
    return "[無法序列化]";
  }
}

export function parseRpcPayload(raw: string): Rpc {
  const parsed = JSON.parse(raw) as Rpc;
  if (!parsed || typeof parsed !== "object") throw new Error("無效 JSON-RPC");
  return parsed;
}

export function rpcResult<T = unknown>(payload: Rpc): T {
  if (payload.error) throw new Error(payload.error.message || "MCP 錯誤");
  return payload.result as T;
}

export function clipBody(buf: ArrayBuffer, max = MCP_CLIENT_MAX_BODY) {
  if (buf.byteLength > max) throw Object.assign(new Error("回應過大"), { code: "size" as const });
  return new TextDecoder().decode(buf);
}

type RawTool = {
  name?: unknown;
  title?: unknown;
  description?: unknown;
  inputSchema?: unknown;
  annotations?: { title?: unknown; readOnlyHint?: unknown; destructiveHint?: unknown };
};

export function normalizeTools(raw: unknown): McpPublicTool[] {
  const list = asRecord(raw).tools;
  if (!Array.isArray(list)) return [];
  const out: McpPublicTool[] = [];
  for (const item of list) {
    const t = item as RawTool;
    const name = str(t.name);
    if (!name) continue;
    const ann = t.annotations ?? {};
    const readOnly = ann.readOnlyHint === true;
    const destructive = ann.destructiveHint === true;
    const access: McpScope = readOnly ? "read" : "write";
    const inputSchema = asRecord(t.inputSchema);
    out.push({
      name,
      title: str(ann.title) || str(t.title) || name,
      description: str(t.description) || name,
      access,
      readOnly,
      destructive,
      inputSchema: inputSchema as Json,
      reads: readHints(name, str(t.description), readOnly),
      writes: writeHints(name, str(t.description), readOnly, destructive),
    });
  }
  return out;
}

export function normalizeResources(raw: unknown): McpPublicResource[] {
  const list = asRecord(raw).resources;
  if (!Array.isArray(list)) return [];
  const out: McpPublicResource[] = [];
  for (const item of list) {
    const r = asRecord(item);
    const uri = str(r.uri);
    if (!uri) continue;
    out.push({
      uri,
      name: str(r.name) || uri,
      description: str(r.description) || "",
      mimeType: str(r.mimeType) || "application/json",
    });
  }
  return out;
}

function readHints(name: string, description: string, readOnly: boolean) {
  const hints: string[] = [];
  if (/brand|token|guideline|規範|色/.test(name + description)) hints.push("品牌規範／設計 token");
  if (/asset|素材|image|圖/.test(name + description)) hints.push("素材資訊");
  if (/audit|檢查/.test(name + description)) hints.push("設計檢查結果");
  if (/site|website|網站/.test(name + description)) hints.push("自架網站摘要");
  if (/search|ref|參考/.test(name + description)) hints.push("設計參考");
  if (!hints.length && readOnly) hints.push("遠端唯讀資料");
  return hints;
}

function writeHints(name: string, description: string, readOnly: boolean, destructive: boolean) {
  if (readOnly) return [];
  const hints: string[] = [];
  if (/token/.test(name + description)) hints.push("設計 token");
  if (/object|caption|畫布|物件/.test(name + description)) hints.push("畫布物件");
  if (/audit|檢查/.test(name + description)) hints.push("檢查標註");
  if (destructive) hints.push("破壞性變更");
  if (!hints.length) hints.push("文件（需預覽確認）");
  return hints;
}

export function inputSummary(name: string, args: Record<string, unknown>) {
  const keys = Object.keys(args).filter((k) => args[k] !== undefined && args[k] !== "");
  if (!keys.length) return `${name}（無參數）`;
  return `${name} · ${keys.map((k) => `${k}=${summarizeUnknown(args[k], 40)}`).join("、")}`;
}

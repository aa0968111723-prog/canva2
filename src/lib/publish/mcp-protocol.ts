import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const MCP_PROTOCOL_VERSIONS = ["2025-03-26", "2025-06-18", "2025-11-25"] as const;
export const MCP_PROTOCOL_VERSION = "2025-03-26";
export const MCP_SERVER_VERSION = "2.0.0";
export const MCP_TIMEOUT_MS = 12_000;
export const MCP_MAX_BODY = 512_000;
export const MCP_RATE_READ = 60;
export const MCP_RATE_WRITE = 12;
export const MCP_RATE_WINDOW_MS = 60_000;
export const MCP_SESSION_TTL_MS = 30 * 60 * 1000;

export const JSONRPC_PARSE = -32700;
export const JSONRPC_INVALID = -32600;
export const JSONRPC_NO_METHOD = -32601;
export const JSONRPC_BAD_PARAMS = -32602;
export const JSONRPC_INTERNAL = -32603;
export const MCP_NOT_FOUND = -32001;
export const MCP_RESOURCE_MISSING = -32002;
export const MCP_UNAUTHORIZED = -32003;
export const MCP_TIMEOUT = -32004;
export const MCP_RATE_LIMIT = -32005;
export const MCP_DENIED = -32007;

export type RpcId = string | number | null;
export type Rpc = {
  jsonrpc?: string;
  id?: RpcId;
  method?: string;
  params?: unknown;
  result?: unknown;
  error?: unknown;
};

export const RpcSchema = z.object({
  jsonrpc: z.literal("2.0").optional(),
  id: z.union([z.string(), z.number(), z.null()]).optional(),
  method: z.string().min(1).max(80).optional(),
  params: z.unknown().optional(),
});

export type VersionCheckpoint = {
  id: string;
  at: number;
  summary: string;
  before: string;
  after: string;
  affectedIds: string[];
};

export type McpScope = "read" | "write" | "publish";

export type McpSession = {
  id: string;
  createdAt: number;
  protocolVersion: string;
  selectedIds: string[];
  write: boolean;
};

export type ToolResultBody = {
  summary: string;
  affectedIds: string[];
  before?: string;
  after?: string;
  error?: { code: string; message: string } | null;
  next?: string[];
  dryRun?: boolean;
  persisted?: boolean;
  [key: string]: unknown;
};

const sessions = new Map<string, McpSession>();
const rate = new Map<string, { start: number; read: number; write: number }>();

export function jsonRpcError(id: RpcId | undefined, code: number, message: string, data?: unknown) {
  const err: { code: number; message: string; data?: unknown } = { code, message };
  if (data !== undefined) err.data = data;
  return { jsonrpc: "2.0" as const, id: id ?? null, error: err };
}

export function jsonRpcOk(id: RpcId | undefined, result: unknown) {
  return { jsonrpc: "2.0" as const, id: id ?? null, result };
}

export function sanitizePublicError(message: string) {
  return message
    .replace(/\/workspace[^\s]*/g, "[path]")
    .replace(/\/(?:home|var|usr|tmp)[^\s]*/g, "[path]")
    .replace(/DATABASE_URL|PGPASSWORD|XAI_API_KEY/gi, "[redacted]")
    .slice(0, 240);
}

export function generateWriteToken() {
  return `folio_write_${randomBytes(24).toString("hex")}`;
}

export function hashWriteToken(token: string) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function verifyWriteToken(token: string | null | undefined, hash: string | null | undefined) {
  if (!token || !hash) return false;
  const trimmed = token.trim();
  if (!trimmed.startsWith("folio_write_")) return false;
  const digest = hashWriteToken(trimmed);
  if (digest.length !== hash.length) return false;
  try {
    return timingSafeEqual(Buffer.from(digest, "utf8"), Buffer.from(hash, "utf8"));
  } catch {
    return false;
  }
}

export function extractBearer(req: Request) {
  const header = req.headers.get("authorization") || req.headers.get("Authorization");
  if (header && /^Bearer\s+/i.test(header)) return header.replace(/^Bearer\s+/i, "").trim();
  return null;
}

export function isNotification(msg: Rpc) {
  return typeof msg.method === "string" && msg.id === undefined && !("result" in msg) && !("error" in msg);
}

export function isJsonRpcRequest(msg: Rpc) {
  return typeof msg.method === "string" && msg.id !== undefined;
}

export function negotiateProtocolVersion(requested: unknown) {
  if (typeof requested === "string" && (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(requested)) return requested;
  return MCP_PROTOCOL_VERSION;
}

export function protocolVersionHeader(req: Request) {
  return req.headers.get("mcp-protocol-version") || req.headers.get("MCP-Protocol-Version");
}

export function protocolVersionSupported(value: string | null) {
  if (!value) return true;
  return (MCP_PROTOCOL_VERSIONS as readonly string[]).includes(value);
}

export function createSession(protocolVersion: string): McpSession {
  const id = randomBytes(16).toString("hex");
  const session: McpSession = { id, createdAt: Date.now(), protocolVersion, selectedIds: [], write: false };
  sessions.set(id, session);
  return session;
}

export function getSession(id: string | null) {
  if (!id) return null;
  const session = sessions.get(id);
  if (!session) return null;
  if (Date.now() - session.createdAt > MCP_SESSION_TTL_MS) {
    sessions.delete(id);
    return null;
  }
  return session;
}

export function expireSession(id: string) {
  const session = sessions.get(id);
  if (!session) return false;
  session.createdAt = Date.now() - MCP_SESSION_TTL_MS - 1;
  return true;
}

export function deleteSession(id: string) {
  return sessions.delete(id);
}

export function clientKey(req: Request) {
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0]!.trim().slice(0, 80);
  return "local";
}

export function checkRateLimit(key: string, write: boolean): { ok: true } | { ok: false; retryMs: number } {
  const now = Date.now();
  const cur = rate.get(key);
  if (!cur || now - cur.start > MCP_RATE_WINDOW_MS) {
    rate.set(key, { start: now, read: write ? 0 : 1, write: write ? 1 : 0 });
    return { ok: true };
  }
  if (write) {
    if (cur.write >= MCP_RATE_WRITE) return { ok: false, retryMs: MCP_RATE_WINDOW_MS - (now - cur.start) };
    cur.write += 1;
  } else {
    if (cur.read >= MCP_RATE_READ) return { ok: false, retryMs: MCP_RATE_WINDOW_MS - (now - cur.start) };
    cur.read += 1;
  }
  return { ok: true };
}

/** Validate Origin to block DNS rebinding. Missing Origin is allowed (server-side MCP clients). */
export function inspectOrigin(originHeader: string | null): { ok: true; origin: string | null } | { ok: false; message: string } {
  if (!originHeader || originHeader === "null") return { ok: true, origin: null };
  try {
    const url = new URL(originHeader);
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      return { ok: false, message: "Origin 必須是 http 或 https" };
    }
    if (!url.host || url.username || url.password) {
      return { ok: false, message: "Origin 無效" };
    }
    return { ok: true, origin: url.origin };
  } catch {
    return { ok: false, message: "Origin 無效" };
  }
}

export function corsHeaders(allowOrigin: string | null): Record<string, string> {
  const headers: Record<string, string> = {
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id, Last-Event-ID, Authorization",
    "Access-Control-Expose-Headers": "Mcp-Session-Id, MCP-Protocol-Version",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (allowOrigin) headers["Access-Control-Allow-Origin"] = allowOrigin;
  return headers;
}

export function toolContent(body: ToolResultBody, isError = false) {
  const text = [
    body.summary,
    body.affectedIds.length ? `受影響：${body.affectedIds.join(", ")}` : null,
    body.before && body.after ? `變更：${body.before} → ${body.after}` : null,
    body.error ? `錯誤：${body.error.message}（${body.error.code}）` : null,
    body.next?.length ? `下一步：${body.next.join("；")}` : null,
    body.dryRun ? "此結果為預覽，尚未寫入。" : body.persisted ? "已寫入發布稿。" : null,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    content: [
      { type: "text" as const, text },
      { type: "text" as const, text: JSON.stringify(body) },
    ],
    structuredContent: body,
    isError,
  };
}

export async function withTimeout<T>(work: Promise<T>, ms = MCP_TIMEOUT_MS, id?: RpcId): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_, reject) => {
        timer = setTimeout(() => {
          reject(Object.assign(new Error("MCP 請求逾時"), { rpc: jsonRpcError(id, MCP_TIMEOUT, "請求逾時") }));
        }, ms);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function parseCheckpoints(raw: unknown): VersionCheckpoint[] {
  if (typeof raw === "string") {
    try {
      return parseCheckpoints(JSON.parse(raw));
    } catch {
      return [];
    }
  }
  if (!Array.isArray(raw)) return [];
  const out: VersionCheckpoint[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== "string" || typeof rec.summary !== "string") continue;
    out.push({
      id: rec.id,
      at: typeof rec.at === "number" ? rec.at : Date.now(),
      summary: rec.summary,
      before: typeof rec.before === "string" ? rec.before : "",
      after: typeof rec.after === "string" ? rec.after : "",
      affectedIds: Array.isArray(rec.affectedIds) ? rec.affectedIds.filter((x): x is string => typeof x === "string") : [],
    });
  }
  return out;
}

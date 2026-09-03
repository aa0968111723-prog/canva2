import type { FolioDoc } from "@/lib/documents/types";
import { insertPublication, savePublicationCheckpoints, savePublicationDoc, type Publication } from "@/lib/publish/actions";
import { dispatchMcpMethod, type McpDispatchCtx } from "@/lib/publish/mcp-catalog";
import {
  JSONRPC_INVALID,
  JSONRPC_PARSE,
  MCP_MAX_BODY,
  MCP_NOT_FOUND,
  MCP_PROTOCOL_VERSION,
  MCP_RATE_LIMIT,
  MCP_SERVER_VERSION,
  MCP_TIMEOUT,
  RpcSchema,
  checkRateLimit,
  clientKey,
  corsHeaders,
  createSession,
  deleteSession,
  extractBearer,
  inspectOrigin,
  isJsonRpcRequest,
  isNotification,
  jsonRpcError,
  jsonRpcOk,
  negotiateProtocolVersion,
  protocolVersionHeader,
  protocolVersionSupported,
  sanitizePublicError,
  withTimeout,
  type Rpc,
} from "@/lib/publish/mcp-protocol";
import type { CommandEffects } from "@/lib/commands/run";

function mcpHeaders(allowOrigin: string | null, extra: Record<string, string> = {}, protocolVersion = MCP_PROTOCOL_VERSION) {
  return {
    "MCP-Protocol-Version": protocolVersion,
    ...corsHeaders(allowOrigin),
    ...extra,
  };
}

function json(
  body: unknown,
  status: number,
  allowOrigin: string | null,
  extra: Record<string, string> = {},
  protocolVersion = MCP_PROTOCOL_VERSION,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", ...mcpHeaders(allowOrigin, extra, protocolVersion) },
  });
}

function sse(body: unknown, allowOrigin: string | null, extra: Record<string, string> = {}, protocolVersion = MCP_PROTOCOL_VERSION) {
  const payload = `event: message\ndata: ${JSON.stringify(body)}\n\n`;
  return new Response(payload, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      ...mcpHeaders(allowOrigin, extra, protocolVersion),
    },
  });
}

async function defaultEffects(): Promise<CommandEffects> {
  const { loadWebsiteMeta, loadWebsiteProbe } = await import("@/lib/publish/website");
  return {
    fetchSite: (url) => loadWebsiteMeta(url),
    probeSite: (url) => loadWebsiteProbe(url),
    publish: (name, doc) => insertPublication(name, doc).then((r) => ({ id: r.id, name: r.name, writeToken: r.writeToken })),
  };
}

function ctxOf(
  pub: Publication,
  req: Request,
  opts?: { effects?: CommandEffects; persistDoc?: McpDispatchCtx["persistDoc"]; persistCheckpoints?: McpDispatchCtx["persistCheckpoints"] },
): McpDispatchCtx {
  const origin = new URL(req.url).origin;
  return {
    pub,
    origin,
    token: extractBearer(req),
    session: null,
    rateKey: clientKey(req),
    effects: opts?.effects ?? {},
    persistDoc:
      opts?.persistDoc ??
      (async (doc: FolioDoc) => savePublicationDoc(pub.id, doc, pub.name)),
    persistCheckpoints:
      opts?.persistCheckpoints ??
      (async (cps) => savePublicationCheckpoints(pub.id, cps)),
  };
}

function initializeResult(pub: Publication, origin: string, protocolVersion: string) {
  return {
    protocolVersion,
    capabilities: {
      tools: { listChanged: false },
      resources: { subscribe: false, listChanged: false },
    },
    serverInfo: { name: "folio-design-mcp", version: MCP_SERVER_VERSION },
    instructions: `這是 Folio 已發布稿「${pub.name}」的設計 MCP。公開預設唯讀。先 initialize，再 tools/list 或 resources/list。寫入（建立/更新/刪除物件、token、匯入網站、套用變更、發布修訂）必須帶發布時顯示的 capability token，且破壞性操作要 confirm:true。未發布文件不會出現在此 URL。內嵌頁 ${origin}/embed/${pub.id}`,
  };
}

async function dispatchOne(pub: Publication, req: Request, msg: Rpc, ctx: McpDispatchCtx): Promise<unknown> {
  if (msg.jsonrpc && msg.jsonrpc !== "2.0") {
    return jsonRpcError(msg.id, JSONRPC_INVALID, "jsonrpc 必須是 2.0");
  }
  const parsed = RpcSchema.safeParse(msg);
  if (!parsed.success) return jsonRpcError(msg.id, JSONRPC_INVALID, "無效的 JSON-RPC 請求");

  const method = msg.method ?? "";
  if (method === "initialize") {
    const params = parsed.data.params && typeof parsed.data.params === "object" ? (parsed.data.params as Record<string, unknown>) : {};
    const protocolVersion = negotiateProtocolVersion(params.protocolVersion);
    const session = createSession(protocolVersion);
    ctx.session = session;
    const result = jsonRpcOk(msg.id, initializeResult(pub, ctx.origin, protocolVersion));
    return { reply: result, sessionId: session.id, protocolVersion };
  }
  if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
  if (method === "notifications/roots/list_changed") return null;

  const sessionHeader = req.headers.get("mcp-session-id") || req.headers.get("Mcp-Session-Id");
  if (sessionHeader) {
    const { getSession } = await import("@/lib/publish/mcp-protocol");
    const session = getSession(sessionHeader);
    if (!session) return { http: 404 as const, body: jsonRpcError(msg.id, MCP_NOT_FOUND, "session 不存在，請重新 initialize") };
    ctx.session = session;
  }

  return dispatchMcpMethod(msg, ctx);
}

export function mcpCorsPreflight(req?: Request) {
  const origin = inspectOrigin(req?.headers.get("origin") ?? null);
  if (!origin.ok) {
    return json(jsonRpcError(null, JSONRPC_INVALID, origin.message), 403, null);
  }
  return new Response(null, { status: 204, headers: mcpHeaders(origin.origin) });
}

export function mcpNotFound(req: Request) {
  const origin = inspectOrigin(req.headers.get("origin"));
  if (!origin.ok) {
    return json(jsonRpcError(null, JSONRPC_INVALID, origin.message), 403, null);
  }
  const allow = origin.origin;
  return json(
    jsonRpcError(null, MCP_NOT_FOUND, "找不到這份發布稿。未發布文件不會出現在公開 MCP URL。"),
    404,
    allow,
  );
}

export type HandleMcpOptions = {
  effects?: CommandEffects;
  persistDoc?: McpDispatchCtx["persistDoc"];
  persistCheckpoints?: McpDispatchCtx["persistCheckpoints"];
};

export async function handleMcpRequestAsync(req: Request, pub: Publication, options: HandleMcpOptions = {}): Promise<Response> {
  const originCheck = inspectOrigin(req.headers.get("origin"));
  if (!originCheck.ok) {
    return json(jsonRpcError(null, JSONRPC_INVALID, originCheck.message), 403, null);
  }
  const allowOrigin = originCheck.origin;
  const proto = protocolVersionHeader(req);
  if (!protocolVersionSupported(proto)) {
    return json(jsonRpcError(null, JSONRPC_INVALID, "不支援的 MCP-Protocol-Version"), 400, allowOrigin);
  }
  let protocolVersion = proto || MCP_PROTOCOL_VERSION;

  if (req.method === "OPTIONS") return mcpCorsPreflight(req);

  if (req.method === "DELETE") {
    const sid = req.headers.get("mcp-session-id") || req.headers.get("Mcp-Session-Id");
    if (sid) deleteSession(sid);
    return new Response(null, { status: 204, headers: mcpHeaders(allowOrigin, {}, protocolVersion) });
  }

  if (req.method === "GET") {
    const accept = req.headers.get("accept") ?? "";
    if (accept.includes("text/event-stream")) {
      return new Response(": connected\n\n", {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          Connection: "keep-alive",
          ...mcpHeaders(allowOrigin, {}, protocolVersion),
        },
      });
    }
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST, GET, DELETE, OPTIONS", ...mcpHeaders(allowOrigin, {}, protocolVersion) },
    });
  }

  if (req.method !== "POST") {
    return new Response(null, {
      status: 405,
      headers: { Allow: "POST, GET, DELETE, OPTIONS", ...mcpHeaders(allowOrigin, {}, protocolVersion) },
    });
  }

  const limited = checkRateLimit(clientKey(req), false);
  if (!limited.ok) {
    return json(
      jsonRpcError(null, MCP_RATE_LIMIT, "請求過於頻繁"),
      429,
      allowOrigin,
      { "Retry-After": String(Math.ceil(limited.retryMs / 1000)) },
      protocolVersion,
    );
  }

  let body: unknown = null;
  try {
    const raw = await req.arrayBuffer();
    if (raw.byteLength > MCP_MAX_BODY) {
      return json(jsonRpcError(null, JSONRPC_INVALID, "請求過大"), 413, allowOrigin, {}, protocolVersion);
    }
    body = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    return json(jsonRpcError(null, JSONRPC_PARSE, "無效 JSON"), 400, allowOrigin, {}, protocolVersion);
  }

  const messages: Rpc[] = Array.isArray(body) ? body : [body as Rpc];
  if (!messages.length) return json(jsonRpcError(null, JSONRPC_INVALID, "空的 JSON-RPC 批次"), 400, allowOrigin, {}, protocolVersion);

  const onlyNotes = messages.every((m) => isNotification(m) || (!isJsonRpcRequest(m) && m.method == null && (m.result !== undefined || m.error !== undefined)));
  const hasRequest = messages.some((m) => isJsonRpcRequest(m) || (typeof m.method === "string" && m.id !== undefined));
  if (onlyNotes && !hasRequest) {
    const noteMethods = messages.filter((m) => typeof m.method === "string");
    if (noteMethods.length) return new Response(null, { status: 202, headers: mcpHeaders(allowOrigin, {}, protocolVersion) });
  }

  const effects = options.effects ?? (await defaultEffects());
  const ctx = ctxOf(pub, req, { ...options, effects });
  const accept = req.headers.get("accept") ?? "";
  const wantsSse = accept.includes("text/event-stream") && !accept.includes("application/json");

  const replies: unknown[] = [];
  let sessionId: string | undefined;
  let httpStatus = 200;
  try {
    await withTimeout(
      (async () => {
        for (const m of messages) {
          if (isNotification(m) && m.method !== "initialize") {
            await dispatchOne(pub, req, m, ctx);
            continue;
          }
          const r = await dispatchOne(pub, req, m, ctx);
          if (r && typeof r === "object" && "http" in r && (r as { http: number }).http >= 400) {
            replies.push((r as unknown as { body: unknown }).body);
            httpStatus = (r as { http: number }).http;
            continue;
          }
          if (r && typeof r === "object" && "reply" in r) {
            const packed = r as { reply: unknown; sessionId?: string; protocolVersion?: string };
            replies.push(packed.reply);
            if (packed.sessionId) sessionId = packed.sessionId;
            if (packed.protocolVersion) protocolVersion = packed.protocolVersion;
            continue;
          }
          if (r != null) replies.push(r);
        }
      })(),
      undefined,
      messages.find((m) => m.id !== undefined)?.id,
    );
  } catch (e) {
    if (e && typeof e === "object" && "rpc" in e) {
      return json((e as { rpc: unknown }).rpc, 200, allowOrigin, {}, protocolVersion);
    }
    return json(jsonRpcError(null, MCP_TIMEOUT, sanitizePublicError(e instanceof Error ? e.message : "內部錯誤")), 200, allowOrigin, {}, protocolVersion);
  }

  const extra: Record<string, string> = {};
  if (sessionId) extra["Mcp-Session-Id"] = sessionId;
  const payload = Array.isArray(body) ? replies : (replies[0] ?? jsonRpcOk(null, {}));
  if (!replies.length) return new Response(null, { status: 202, headers: mcpHeaders(allowOrigin, extra, protocolVersion) });
  return wantsSse ? sse(payload, allowOrigin, extra, protocolVersion) : json(payload, httpStatus, allowOrigin, extra, protocolVersion);
}

export function mcpInitializeInstructions(pub: Publication, origin: string) {
  return initializeResult(pub, origin, MCP_PROTOCOL_VERSION).instructions;
}
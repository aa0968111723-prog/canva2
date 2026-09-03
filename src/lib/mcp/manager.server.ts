import { handleMockMcpRequest } from "@/lib/mcp/mock";
import {
  clipBody,
  inputSummary,
  jsonRpcRequest,
  normalizeResources,
  normalizeTools,
  parseRpcPayload,
  rpcResult,
  summarizeUnknown,
  type Rpc,
} from "@/lib/mcp/protocol";
import { translateMcpResult, outputSummaryOf } from "@/lib/mcp/translate";
import {
  MCP_CLIENT_MAX_REDIRECTS,
  MCP_CLIENT_TIMEOUT_MS,
  MCP_MOCK_ID,
  MCP_MOCK_PATH,
  type McpActionResult,
  type McpActionError,
  type McpConnectionView,
  type McpDesignPatch,
  type McpExecutionLog,
  type McpPublicResource,
  type McpPublicTool,
  type McpResourceRead,
  type McpScope,
  type McpToolPreview,
} from "@/lib/mcp/types";
import { assertMcpEndpoint, isMockMcpPath, originLabel, publicPath } from "@/lib/mcp/url";
import { uid } from "@/lib/utils";

if (typeof window !== "undefined") {
  throw new Error("@/lib/mcp/manager.server is server-only. Call it from a createServerFn handler.");
}

type SecretConn = {
  id: string;
  name: string;
  url: string;
  origin: string;
  path: string;
  builtin: boolean;
  enabled: boolean;
  token: string | null;
  scopes: McpScope[];
  status: McpConnectionView["status"];
  tools: McpPublicTool[];
  resources: McpPublicResource[];
  lastError: string | null;
  lastAt: number | null;
  lastDurationMs: number | null;
  lastTool: string | null;
  sessionId: string | null;
};

const conns = new Map<string, SecretConn>();
const allowlist = new Set<string>();
const logs: McpExecutionLog[] = [];

function viewOf(c: SecretConn): McpConnectionView {
  return {
    id: c.id,
    name: c.name,
    origin: originLabel(new URL(c.url), c.builtin),
    path: c.path,
    url: c.builtin ? MCP_MOCK_PATH : c.url,
    builtin: c.builtin,
    enabled: c.enabled,
    hasAuth: !!c.token,
    scopes: c.scopes,
    status: c.enabled ? c.status : "disabled",
    tools: c.tools,
    resources: c.resources,
    lastError: c.lastError,
    lastAt: c.lastAt,
    lastDurationMs: c.lastDurationMs,
    lastTool: c.lastTool,
  };
}

function err(message: string, code?: McpActionError["code"]): McpActionResult<never> {
  return { ok: false, error: message, code };
}

function pushLog(partial: Omit<McpExecutionLog, "id" | "at">): McpExecutionLog {
  const row: McpExecutionLog = { id: uid(), at: Date.now(), ...partial };
  logs.unshift(row);
  if (logs.length > 80) logs.length = 80;
  return row;
}

function allowKey(url: URL) {
  return `${url.origin}${url.pathname}`;
}

function ensureAllowlisted(url: URL) {
  const key = allowKey(url);
  if (!allowlist.has(key)) {
    return err("端點未在允許清單中", "allowlist");
  }
  return null;
}

function redactError(message: string) {
  return message
    .replace(/\/workspace[^\s]*/g, "[path]")
    .replace(/Bearer\s+\S+/gi, "Bearer [redacted]")
    .replace(/folio_write_[a-z0-9]+/gi, "[redacted]")
    .slice(0, 240);
}

export function resetMcpManager() {
  conns.clear();
  allowlist.clear();
  logs.length = 0;
}

function builtinUrl(pageOrigin?: string) {
  const checked = assertMcpEndpoint(MCP_MOCK_PATH, pageOrigin);
  if (!checked.ok) return new URL(`http://127.0.0.1:8080${MCP_MOCK_PATH}`);
  return checked.url;
}

export function ensureBuiltinMock(pageOrigin?: string) {
  const url = builtinUrl(pageOrigin);
  allowlist.add(allowKey(url));
  let c = conns.get(MCP_MOCK_ID);
  if (!c) {
    c = {
      id: MCP_MOCK_ID,
      name: "Folio 設計參考",
      url: url.toString(),
      origin: url.origin,
      path: publicPath(url),
      builtin: true,
      enabled: true,
      token: null,
      scopes: ["read", "write"],
      status: "idle",
      tools: [],
      resources: [],
      lastError: null,
      lastAt: null,
      lastDurationMs: null,
      lastTool: null,
      sessionId: null,
    };
    conns.set(c.id, c);
  } else {
    c.url = url.toString();
    c.origin = url.origin;
    c.path = publicPath(url);
  }
  return viewOf(c);
}

function headersOf(c: SecretConn): Record<string, string> {
  const headers: Record<string, string> = {
    Accept: "application/json",
    "Content-Type": "application/json",
    "MCP-Protocol-Version": "2025-03-26",
  };
  if (c.token) headers.Authorization = `Bearer ${c.token}`;
  if (c.sessionId) headers["Mcp-Session-Id"] = c.sessionId;
  return headers;
}

async function dispatchInProcess(req: Request): Promise<Response> {
  const url = new URL(req.url);
  if (isMockMcpPath(url.pathname)) return handleMockMcpRequest(req);
  return fetch(req);
}

async function fetchOnce(target: URL, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const req = new Request(target.toString(), { ...init, redirect: "manual", signal: ctrl.signal });
    const work = isMockMcpPath(target.pathname) ? handleMockMcpRequest(req) : fetch(req);
    return await Promise.race([
      work,
      new Promise<Response>((_, reject) => {
        const fail = () => reject(Object.assign(new Error("MCP 連線逾時"), { code: "timeout" as const }));
        if (ctrl.signal.aborted) fail();
        else ctrl.signal.addEventListener("abort", fail, { once: true });
      }),
    ]);
  } catch (e) {
    if (ctrl.signal.aborted || (e && typeof e === "object" && "code" in e && (e as { code?: string }).code === "timeout")) {
      throw Object.assign(new Error("MCP 連線逾時"), { code: "timeout" as const });
    }
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

function isRedirect(status: number) {
  return status === 301 || status === 302 || status === 303 || status === 307 || status === 308;
}

async function fetchAllowed(c: SecretConn, body: Rpc, timeoutMs = MCP_CLIENT_TIMEOUT_MS): Promise<Rpc> {
  const blocked = ensureAllowlisted(new URL(c.url));
  if (blocked) throw Object.assign(new Error(blocked.error), { code: blocked.code });
  let current = new URL(c.url);
  let hops = 0;
  const init: RequestInit = {
    method: "POST",
    headers: headersOf(c),
    body: JSON.stringify(body),
  };
  while (hops <= MCP_CLIENT_MAX_REDIRECTS) {
    const rec = assertMcpEndpoint(current.toString());
    if (!rec.ok) throw Object.assign(new Error(rec.message), { code: rec.code });
    if (!allowlist.has(allowKey(rec.url)) && hops > 0) {
      throw Object.assign(new Error("重新導向到未允許的位址"), { code: "allowlist" as const });
    }
    const res = await fetchOnce(rec.url, init, timeoutMs);
    if (isRedirect(res.status)) {
      const loc = res.headers.get("location");
      if (!loc) throw new Error("重新導向缺少 Location");
      hops += 1;
      if (hops > MCP_CLIENT_MAX_REDIRECTS) throw Object.assign(new Error("重新導向次數過多"), { code: "ssrf" as const });
      current = new URL(loc, rec.url);
      continue;
    }
    const buf = await res.arrayBuffer();
    const text = clipBody(buf);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const session = res.headers.get("mcp-session-id");
    if (session) c.sessionId = session;
    return parseRpcPayload(text);
  }
  throw Object.assign(new Error("重新導向次數過多"), { code: "ssrf" as const });
}

export function listConnections(pageOrigin?: string): McpConnectionView[] {
  ensureBuiltinMock(pageOrigin);
  return [...conns.values()].map(viewOf);
}

export function listLogs(serverId?: string): McpExecutionLog[] {
  return serverId ? logs.filter((l) => l.serverId === serverId) : [...logs];
}

export function registerConnection(input: {
  name: string;
  url: string;
  token?: string;
  scopes?: McpScope[];
  pageOrigin?: string;
  id?: string;
}): McpActionResult<{ connection: McpConnectionView }> {
  ensureBuiltinMock(input.pageOrigin);
  const checked = assertMcpEndpoint(input.url, input.pageOrigin);
  if (!checked.ok) return err(checked.message, checked.code);
  const url = checked.url;
  allowlist.add(allowKey(url));
  const id = input.id || uid();
  const existing = conns.get(id);
  const token = input.token?.trim() ? input.token.trim() : (existing?.token ?? null);
  const c: SecretConn = {
    id,
    name: input.name.trim() || originLabel(url),
    url: url.toString(),
    origin: url.origin,
    path: publicPath(url),
    builtin: id === MCP_MOCK_ID,
    enabled: existing?.enabled ?? true,
    token,
    scopes: input.scopes?.length ? input.scopes : ["read", "write"],
    status: "idle",
    tools: existing?.tools ?? [],
    resources: existing?.resources ?? [],
    lastError: null,
    lastAt: existing?.lastAt ?? null,
    lastDurationMs: existing?.lastDurationMs ?? null,
    lastTool: existing?.lastTool ?? null,
    sessionId: null,
  };
  conns.set(id, c);
  pushLog({
    serverId: c.id,
    serverName: c.name,
    kind: "register",
    inputSummary: `${c.origin}${c.path}`,
    outputSummary: c.builtin ? "已加入內建測試伺服器" : "已加入允許清單（密鑰只留在伺服器）",
    durationMs: 0,
    ok: true,
    citations: [],
    verified: true,
    proposed: false,
  });
  return { ok: true, connection: viewOf(c) };
}

export function setEnabled(id: string, enabled: boolean): McpActionResult<{ connection: McpConnectionView }> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  c.enabled = enabled;
  if (!enabled) c.status = "disabled";
  else if (c.status === "disabled") c.status = "idle";
  pushLog({
    serverId: c.id,
    serverName: c.name,
    kind: "enable",
    inputSummary: enabled ? "啟用" : "停用",
    outputSummary: enabled ? "已啟用" : "已停用，不會再轉發請求",
    durationMs: 0,
    ok: true,
    citations: [],
    verified: true,
    proposed: false,
  });
  return { ok: true, connection: viewOf(c) };
}

export function removeConnection(id: string): McpActionResult<{ removed: true }> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  if (c.builtin) return err("內建測試伺服器不能刪除", "allowlist");
  c.token = null;
  conns.delete(id);
  return { ok: true, removed: true };
}

export async function connect(id: string, timeoutMs = MCP_CLIENT_TIMEOUT_MS): Promise<McpActionResult<{ connection: McpConnectionView; log: McpExecutionLog }>> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  if (!c.enabled) return err("伺服器已停用", "disabled");
  c.status = "connecting";
  const started = Date.now();
  try {
    const init = await fetchAllowed(c, jsonRpcRequest(1, "initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "folio-editor", version: "1.0" } }), timeoutMs);
    rpcResult(init);
    await fetchAllowed(c, { jsonrpc: "2.0", method: "notifications/initialized" }, timeoutMs).catch(() => null);
    const tools = rpcResult(await fetchAllowed(c, jsonRpcRequest(2, "tools/list"), timeoutMs));
    const resources = rpcResult(await fetchAllowed(c, jsonRpcRequest(3, "resources/list"), timeoutMs));
    c.tools = normalizeTools(tools);
    c.resources = normalizeResources(resources);
    c.status = "connected";
    c.lastError = null;
    c.lastAt = Date.now();
    c.lastDurationMs = Date.now() - started;
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "connect",
      inputSummary: "initialize + tools/list + resources/list",
      outputSummary: `已連線 · 工具 ${c.tools.length} · 資源 ${c.resources.length}`,
      durationMs: c.lastDurationMs,
      ok: true,
      citations: [],
      verified: true,
      proposed: false,
    });
    return { ok: true, connection: viewOf(c), log };
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code?: string }).code) : "";
    const message = redactError(e instanceof Error ? e.message : "連線失敗");
    c.status = code === "timeout" ? "timeout" : "error";
    c.lastError = message;
    c.lastAt = Date.now();
    c.lastDurationMs = Date.now() - started;
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "connect",
      inputSummary: "initialize",
      outputSummary: message,
      durationMs: c.lastDurationMs,
      ok: false,
      error: message,
      citations: [],
      verified: false,
      proposed: false,
    });
    void log;
    return err(message, code === "timeout" ? "timeout" : code === "ssrf" || code === "https" || code === "allowlist" || code === "size" ? (code as "ssrf") : "rpc");
  }
}

export function disconnect(id: string): McpActionResult<{ connection: McpConnectionView }> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  c.status = "disconnected";
  c.sessionId = null;
  c.lastTool = null;
  pushLog({
    serverId: c.id,
    serverName: c.name,
    kind: "disconnect",
    inputSummary: "斷線",
    outputSummary: "已斷線。密鑰仍留在伺服器，重新連線即可。",
    durationMs: 0,
    ok: true,
    citations: [],
    verified: true,
    proposed: false,
  });
  return { ok: true, connection: viewOf(c) };
}

export function previewTool(id: string, name: string, args: Record<string, string | number | boolean | null>): McpActionResult<{ preview: McpToolPreview }> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  const tool = c.tools.find((t) => t.name === name);
  if (!tool) return err(`沒有工具 ${name}`, "not_found");
  const reads = tool.reads?.length ? tool.reads : tool.readOnly ? ["遠端唯讀資料"] : [];
  const writes = tool.readOnly ? [] : tool.writes?.length ? tool.writes : ["文件（需預覽確認）"];
  return {
    ok: true,
    preview: {
      serverId: c.id,
      serverName: c.name,
      tool,
      args,
      reads,
      writes,
      warning: tool.readOnly
        ? "此工具為唯讀。若結果含設計變更，仍會先預覽，不會直接寫入稿件。"
        : "此工具可能提出修改。Folio 只會產生設計變更預覽，你確認後才走共用指令套用。",
    },
  };
}

export async function callTool(
  id: string,
  name: string,
  args: Record<string, string | number | boolean | null>,
  confirm: boolean,
  timeoutMs = MCP_CLIENT_TIMEOUT_MS,
): Promise<McpActionResult<{ connection: McpConnectionView; log: McpExecutionLog; patch: McpDesignPatch }>> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  if (!c.enabled) return err("伺服器已停用", "disabled");
  if (c.status !== "connected") return err("尚未連線", "rpc");
  if (!confirm) return err("請先確認將要讀取或修改的內容", "auth");
  const tool = c.tools.find((t) => t.name === name);
  if (!tool) return err(`沒有工具 ${name}`, "not_found");
  if (tool.access === "write" && !c.scopes.includes("write")) return err("此連線沒有寫入權限", "auth");
  const started = Date.now();
  try {
    const payload = await fetchAllowed(c, jsonRpcRequest(10, "tools/call", { name, arguments: args }), timeoutMs);
    const result = rpcResult(payload);
    const patch = translateMcpResult(result);
    const durationMs = Date.now() - started;
    c.lastAt = Date.now();
    c.lastDurationMs = durationMs;
    c.lastTool = name;
    c.lastError = patch.verified ? null : patch.reason ?? "未驗證";
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "call",
      tool: name,
      inputSummary: inputSummary(name, args),
      outputSummary: outputSummaryOf(patch, summarizeUnknown(result)),
      durationMs,
      ok: true,
      citations: patch.citations,
      verified: patch.verified,
      proposed: patch.verified && patch.commands.length > 0,
    });
    return { ok: true, connection: viewOf(c), log, patch };
  } catch (e) {
    const code = e && typeof e === "object" && "code" in e ? String((e as { code?: string }).code) : "";
    const message = redactError(e instanceof Error ? e.message : "工具執行失敗");
    const durationMs = Date.now() - started;
    c.lastError = message;
    c.lastAt = Date.now();
    c.lastDurationMs = durationMs;
    c.lastTool = name;
    if (code === "timeout") c.status = "timeout";
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "call",
      tool: name,
      inputSummary: inputSummary(name, args),
      outputSummary: message,
      durationMs,
      ok: false,
      error: message,
      citations: [],
      verified: false,
      proposed: false,
    });
    void log;
    return err(message, code === "timeout" ? "timeout" : code === "size" ? "size" : "rpc");
  }
}

export async function readResource(
  id: string,
  uri: string,
  timeoutMs = MCP_CLIENT_TIMEOUT_MS,
): Promise<McpActionResult<{ resource: McpResourceRead; log: McpExecutionLog; connection: McpConnectionView }>> {
  const c = conns.get(id);
  if (!c) return err("找不到這台 MCP 伺服器", "not_found");
  if (!c.enabled) return err("伺服器已停用", "disabled");
  if (c.status !== "connected") return err("尚未連線", "rpc");
  const started = Date.now();
  try {
    const payload = await fetchAllowed(c, jsonRpcRequest(20, "resources/read", { uri }), timeoutMs);
    const result = rpcResult<{ contents?: { uri?: string; mimeType?: string; text?: string }[] }>(payload);
    const first = result.contents?.[0];
    const text = first?.text ?? "";
    const resource: McpResourceRead = {
      uri: first?.uri || uri,
      mimeType: first?.mimeType || "application/json",
      text,
      verified: true,
    };
    const durationMs = Date.now() - started;
    c.lastAt = Date.now();
    c.lastDurationMs = durationMs;
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "read",
      resource: uri,
      inputSummary: uri,
      outputSummary: text.slice(0, 180) || "空資源",
      durationMs,
      ok: true,
      citations: [{ title: resource.uri, uri: resource.uri }],
      verified: true,
      proposed: false,
    });
    return { ok: true, resource, log, connection: viewOf(c) };
  } catch (e) {
    const message = redactError(e instanceof Error ? e.message : "讀取失敗");
    const log = pushLog({
      serverId: c.id,
      serverName: c.name,
      kind: "read",
      resource: uri,
      inputSummary: uri,
      outputSummary: message,
      durationMs: Date.now() - started,
      ok: false,
      error: message,
      citations: [],
      verified: false,
      proposed: false,
    });
    void log;
    return err(message, "rpc");
  }
}

export { dispatchInProcess };

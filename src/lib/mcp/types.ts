export const MCP_CLIENT_TIMEOUT_MS = 8_000;
export const MCP_CLIENT_MAX_BODY = 256_000;
export const MCP_CLIENT_MAX_REDIRECTS = 2;
export const MCP_MOCK_ID = "mock-folio-ref";
export const MCP_MOCK_PATH = "/mock-mcp";

export type Json = string | number | boolean | null | Json[] | { [key: string]: Json };

export type McpScope = "read" | "write";
export type McpConnStatus = "idle" | "connecting" | "connected" | "error" | "disconnected" | "timeout" | "disabled";
export type McpLogKind = "connect" | "list" | "read" | "call" | "disconnect" | "enable" | "register";

export type McpCitation = {
  title: string;
  uri: string;
};

export type McpPublicTool = {
  name: string;
  title: string;
  description: string;
  access: McpScope;
  readOnly: boolean;
  destructive: boolean;
  inputSchema: Json;
  reads: string[];
  writes: string[];
};

export type McpPublicResource = {
  uri: string;
  name: string;
  description: string;
  mimeType: string;
};

export type McpConnectionView = {
  id: string;
  name: string;
  origin: string;
  path: string;
  url: string;
  builtin: boolean;
  enabled: boolean;
  hasAuth: boolean;
  scopes: McpScope[];
  status: McpConnStatus;
  tools: McpPublicTool[];
  resources: McpPublicResource[];
  lastError: string | null;
  lastAt: number | null;
  lastDurationMs: number | null;
  lastTool: string | null;
};

export type McpExecutionLog = {
  id: string;
  at: number;
  serverId: string;
  serverName: string;
  kind: McpLogKind;
  tool?: string;
  resource?: string;
  inputSummary: string;
  outputSummary: string;
  durationMs: number;
  ok: boolean;
  error?: string;
  citations: McpCitation[];
  verified: boolean;
  proposed: boolean;
  applied?: boolean;
};

export type McpDesignPatch = {
  verified: boolean;
  reason?: string;
  title: string;
  summary: string;
  kind: "none" | "tokens" | "objects" | "annotations" | "audit" | "commands" | "image";
  commands: Json[];
  citations: McpCitation[];
};

export type McpToolPreview = {
  serverId: string;
  serverName: string;
  tool: McpPublicTool;
  args: Record<string, string | number | boolean | null>;
  reads: string[];
  writes: string[];
  warning: string;
};

export type McpResourceRead = {
  uri: string;
  mimeType: string;
  text: string;
  verified: boolean;
};

export type McpActionError = {
  ok: false;
  error: string;
  code?: "ssrf" | "https" | "allowlist" | "timeout" | "size" | "auth" | "disabled" | "not_found" | "unverified" | "rpc";
};

export type McpActionOk<T> = { ok: true } & T;
export type McpActionResult<T> = McpActionOk<T> | McpActionError;

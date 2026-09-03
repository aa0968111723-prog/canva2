import { MCP_MOCK_PATH } from "@/lib/mcp/types";

export type McpUrlFailCode = "ssrf" | "https" | "allowlist";
export type McpUrlCheck = { ok: true; url: URL; stripped: string[] } | { ok: false; message: string; code: McpUrlFailCode };

function fail(message: string, code: McpUrlFailCode): McpUrlCheck {
  return { ok: false, message, code };
}

const SENSITIVE = /(token|secret|password|passwd|credential|session|cookie|auth|jwt|apikey|api[_-]?key|bearer)/i;
const BLOCKED_HOST = /^(localhost|metadata\.google\.internal|metadata\.goog|kubernetes\.default(?:\.svc)?)$|\.(local|internal|localhost)$/i;

export function isMockMcpPath(raw: string) {
  try {
    const parsed = new URL(raw, "http://folio.local");
    return parsed.pathname === MCP_MOCK_PATH;
  } catch {
    return raw.split("?")[0] === MCP_MOCK_PATH;
  }
}

function parseIPv4(host: string): number | null {
  const dotted = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (dotted) {
    const parts = dotted.slice(1).map(Number);
    if (parts.some((p) => p > 255)) return null;
    return ((parts[0]! << 24) | (parts[1]! << 16) | (parts[2]! << 8) | parts[3]!) >>> 0;
  }
  if (/^\d+$/.test(host)) {
    const n = Number(host);
    if (n > 0 && n <= 0xffffffff) return n >>> 0;
  }
  return null;
}

function isPrivateIPv4(n: number) {
  const a = n >>> 24;
  const b = (n >>> 16) & 255;
  if (a === 127 || a === 10 || a === 0 || a === 255) return true;
  if (a === 169 && b === 254) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

export function hostIsBlocked(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase();
  if (!host) return true;
  if (BLOCKED_HOST.test(host)) return true;
  if (host === "::1" || host === "0:0:0:0:0:0:0:1") return true;
  if (host.includes(":")) {
    if (host.startsWith("fe80:")) return true;
    // IPv6 ULA is fc00::/7 (fc00:–fdff:), not hostnames like fd.io.
    if (/^(fc|fd)[0-9a-f]{0,2}:/i.test(host)) return true;
    if (host.startsWith("::ffff:")) return hostIsBlocked(host.slice(7));
  }
  const ipv4 = parseIPv4(host);
  if (ipv4 != null) return isPrivateIPv4(ipv4);
  return false;
}

export function isSafeAppOrigin(origin: string | undefined) {
  if (!origin) return false;
  try {
    const u = new URL(origin);
    if (u.username || u.password) return false;
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    const loopback = u.hostname === "127.0.0.1" || u.hostname === "localhost";
    if (loopback) return u.port === "8080" || u.port === "8081" || u.port === "";
    if (hostIsBlocked(u.hostname)) return false;
    return u.protocol === "https:";
  } catch {
    return false;
  }
}

function isMockLoopback(url: URL) {
  if (url.pathname !== MCP_MOCK_PATH) return false;
  const host = url.hostname === "127.0.0.1" || url.hostname === "localhost";
  if (!host) return false;
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return (url.protocol === "http:" || url.protocol === "https:") && (port === "8080" || port === "8081");
}

function stripSensitive(url: URL) {
  const stripped: string[] = [];
  const next = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (SENSITIVE.test(key)) {
      stripped.push(key);
      return;
    }
    next.append(key, value);
  });
  url.search = next.toString() ? `?${next.toString()}` : "";
  if (url.hash && SENSITIVE.test(url.hash)) {
    stripped.push("hash");
    url.hash = "";
  }
  return stripped;
}

export function assertMcpEndpoint(raw: string, pageOrigin?: string): McpUrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return fail("網址無效", "allowlist");
  if (trimmed.length > 2048) return fail("網址過長", "allowlist");
  if (/^(file|data|javascript|blob|ftp):/i.test(trimmed)) return fail("不能存取檔案系統或非 http 協定", "ssrf");

  let url: URL;
  try {
    if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
      if (!isMockMcpPath(trimmed)) return fail("本機只允許已允許的 MCP 測試路徑", "allowlist");
      const base = isSafeAppOrigin(pageOrigin) ? pageOrigin! : "http://127.0.0.1:8080";
      url = new URL(trimmed, base);
    } else {
      url = new URL(trimmed);
    }
  } catch {
    return fail("網址無效", "allowlist");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return fail("只接受 http 或 https", "https");
  }
  if (url.username || url.password) return fail("網址不能含帳密", "ssrf");
  if (!url.hostname) return fail("網址沒有主機名稱", "allowlist");

  const mock = isMockLoopback(url) || (isMockMcpPath(url.pathname) && isSafeAppOrigin(url.origin));
  if (!mock) {
    if (hostIsBlocked(url.hostname)) return fail("不能連到內網、本機或 metadata", "ssrf");
    if (url.protocol !== "https:") return fail("外部 MCP 必須使用 HTTPS", "https");
  }

  const stripped = stripSensitive(url);
  return { ok: true, url, stripped };
}

export function originLabel(url: URL, builtin = false) {
  if (builtin || isMockMcpPath(url.pathname)) return "同來源測試 MCP";
  return url.host;
}

export function publicPath(url: URL) {
  return `${url.pathname}${url.search}` || "/";
}

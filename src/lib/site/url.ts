const PRIVATE_HOST =
  /^(localhost|127\.|10\.|0\.0\.0\.0|169\.254\.|192\.168\.|::1|\[::1\])|\.local$/i;

const LOOPBACK_HOST = /^(localhost|127\.0\.0\.1)$/i;

const SENSITIVE_QUERY = new Set([
  "token",
  "access_token",
  "access-token",
  "accesstoken",
  "api_key",
  "api-key",
  "apikey",
  "password",
  "passwd",
  "pwd",
  "pass",
  "secret",
  "client_secret",
  "client-secret",
  "session",
  "sessionid",
  "session_id",
  "session-id",
  "cookie",
  "auth",
  "authorization",
  "jwt",
  "key",
  "credential",
  "credentials",
  "refresh_token",
  "refresh-token",
  "id_token",
  "id-token",
  "otp",
  "code",
  "auth_token",
  "bearer",
  "private_key",
  "private-key",
]);

export type UrlCheck = { ok: true; url: URL } | { ok: false; message: string };

export function isSensitiveQueryKey(key: string) {
  const k = key.trim().toLowerCase();
  if (SENSITIVE_QUERY.has(k)) return true;
  return /(token|secret|password|passwd|credential|session|cookie|auth|jwt|apikey|api_key)/i.test(k);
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

function isRfc1918(host: string) {
  if (!host) return true;
  const name = host.replace(/^\[|\]$/g, "").toLowerCase();
  if (PRIVATE_HOST.test(name) || name === "0") return true;
  if (name === "metadata.google.internal" || name === "metadata.goog" || name.endsWith(".internal")) return true;
  if (name.includes(":")) {
    if (name === "::1" || name === "0:0:0:0:0:0:0:1") return true;
    if (name.startsWith("fe80:")) return true;
    if (/^(fc|fd)[0-9a-f]{0,2}:/i.test(name)) return true;
    if (name.startsWith("::ffff:")) return isRfc1918(name.slice(7));
  }
  const ipv4 = parseIPv4(name);
  if (ipv4 != null) return isPrivateIPv4(ipv4);
  if (/^172\.(1[6-9]|2\d|3[0-1])\./.test(name)) return true;
  return false;
}

function isDevLoopback(url: URL) {
  if (!LOOPBACK_HOST.test(url.hostname)) return false;
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return port === "8080" || port === "8081";
}

export function publicHttpUrl(raw: string, opts?: { allowOrigin?: string }): UrlCheck {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, message: "網址無效" };
  let url: URL;
  try {
    url = opts?.allowOrigin && !/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed) ? new URL(trimmed, opts.allowOrigin) : new URL(trimmed);
  } catch {
    return { ok: false, message: "網址無效" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, message: "只接受 http 或 https 網址" };
  }
  const host = url.hostname;
  if (!host) return { ok: false, message: "網址沒有主機名稱" };
  if (url.username || url.password) return { ok: false, message: "網址不能含帳密" };
  const sameOrigin = opts?.allowOrigin ? originsEqual(url, opts.allowOrigin) : false;
  if (!sameOrigin && isRfc1918(host) && !isDevLoopback(url)) {
    return { ok: false, message: "不能抓取本機或私有網址" };
  }
  return { ok: true, url };
}

export function originsEqual(url: URL, origin: string) {
  try {
    return url.origin === new URL(origin).origin;
  } catch {
    return false;
  }
}

function stripSensitiveParams(url: URL): string[] {
  const stripped: string[] = [];
  const next = new URLSearchParams();
  url.searchParams.forEach((value, key) => {
    if (isSensitiveQueryKey(key)) {
      stripped.push(key);
      return;
    }
    next.append(key, value);
  });
  url.search = next.toString() ? `?${next.toString()}` : "";
  if (url.hash) {
    const hashBody = url.hash.slice(1);
    const first = hashBody.split("&")[0]?.split("=")[0] ?? "";
    if (isSensitiveQueryKey(first) || hashBody.split("&").some((part) => isSensitiveQueryKey(part.split("=")[0] ?? ""))) {
      stripped.push("hash");
      url.hash = "";
    }
  }
  return stripped;
}

export function sanitizeSiteUrl(raw: string, opts?: { allowOrigin?: string }): UrlCheck & { stripped: string[] } {
  const trimmed = raw.trim();
  if (trimmed.startsWith("/") && !trimmed.startsWith("//")) {
    const allow = opts?.allowOrigin ?? "http://127.0.0.1:8080";
    try {
      const url = new URL(trimmed, allow);
      url.username = "";
      url.password = "";
      const stripped = stripSensitiveParams(url);
      const stored = `${url.pathname}${url.search}${url.hash}`;
      return { ok: true, url: new URL(stored, allow), stripped };
    } catch {
      return { ok: false, message: "網址無效", stripped: [] };
    }
  }
  const check = publicHttpUrl(raw, opts);
  if (!check.ok) return { ...check, stripped: [] };
  const url = new URL(check.url.toString());
  url.username = "";
  url.password = "";
  const stripped = stripSensitiveParams(url);
  return { ok: true, url, stripped };
}

export function storedHref(url: URL) {
  const href = url.toString();
  if (url.pathname === "/" && !url.search && !url.hash && href.endsWith("/")) return href.slice(0, -1);
  return href;
}

export function hostnameOf(url: string) {
  try {
    if (url.startsWith("/") && !url.startsWith("//")) {
      const path = url.split("?")[0] ?? url;
      return path.replace(/^\//, "") || "網站";
    }
    return new URL(url).hostname || "網站";
  } catch {
    return "網站";
  }
}

export function originOf(url: string) {
  try {
    const parsed = new URL(url, url.startsWith("/") ? "http://folio.local" : undefined);
    if (url.startsWith("/") && !url.startsWith("//")) return "";
    return parsed.origin;
  } catch {
    return "";
  }
}

export function resolveSiteHref(raw: string, base = typeof window !== "undefined" ? window.location.origin : ""): string {
  if (!raw) return "";
  try {
    return new URL(raw, base || "http://127.0.0.1:8080").toString();
  } catch {
    return raw;
  }
}

export function isMockSitePath(url: string) {
  try {
    const parsed = new URL(url, "http://folio.local");
    return parsed.pathname === "/mock-site";
  } catch {
    return url.startsWith("/mock-site");
  }
}

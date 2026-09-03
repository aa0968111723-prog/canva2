/**
 * Origin allowlist for the Design Embed Bridge.
 * Separate from Grok preview embedder origin checks — never reuse those.
 */

const HTTP = /^https?:$/i;

export function isHttpOrigin(origin: string): boolean {
  try {
    const url = new URL(origin);
    return HTTP.test(url.protocol) && Boolean(url.host) && url.origin === origin;
  } catch {
    return false;
  }
}

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === "*" || trimmed === "null" || trimmed === "local-upload") return null;
  try {
    const url = trimmed.includes("://") ? new URL(trimmed) : new URL(`https://${trimmed}`);
    if (!HTTP.test(url.protocol)) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function parseAllowlist(values: Iterable<string>): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of values) {
    const origin = normalizeOrigin(raw);
    if (!origin || seen.has(origin)) continue;
    seen.add(origin);
    out.push(origin);
  }
  return out;
}

export function originAllowed(origin: string, allowlist: readonly string[]): boolean {
  if (!isHttpOrigin(origin)) return false;
  if (!allowlist.length) return false;
  return allowlist.includes(origin);
}

/** Never treat wildcard as a negotiated origin. */
export function canHandshakeOrigin(origin: string): boolean {
  return isHttpOrigin(origin);
}

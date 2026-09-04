import type { FrameBlockReason, FrameStatus } from "@/lib/documents/types";

export function parseFrameAncestors(csp: string | null | undefined): string[] | null {
  if (!csp) return null;
  const parts = csp.split(";").map((s) => s.trim());
  const dir = parts.find((p) => /^frame-ancestors\b/i.test(p));
  if (!dir) return null;
  const tokens = dir.replace(/^frame-ancestors\b/i, "").trim().split(/\s+/).filter(Boolean);
  return tokens.length ? tokens : ["'none'"];
}

function ancestorAllows(tokens: string[], embedderOrigin: string, targetOrigin: string) {
  for (const t of tokens) {
    const v = t.toLowerCase();
    if (v === "'none'" || v === "none") return false;
    if (v === "*") return true;
    if (v === "'self'" || v === "self") {
      if (embedderOrigin === targetOrigin) return true;
      continue;
    }
    try {
      if (v.startsWith("https:") || v.startsWith("http:") || v.startsWith("*.") || v.includes("://")) {
        if (v.startsWith("*.")) {
          const host = v.slice(2);
          const embedHost = new URL(embedderOrigin).hostname;
          if (embedHost === host || embedHost.endsWith(`.${host}`)) return true;
        } else if (embedderOrigin === new URL(t, embedderOrigin).origin || embedderOrigin === t.replace(/\/$/, "")) {
          return true;
        }
      }
    } catch {
      /* ignore bad token */
    }
  }
  return false;
}

export function frameFlagsFromSiteUrl(url: URL): {
  xFrameOptions: string | null;
  csp: string | null;
  offline: boolean;
  timedOut: boolean;
  mixed: boolean;
  httpStatus?: number;
} {
  const embed = url.searchParams.get("embed") || url.searchParams.get("frame") || "allow";
  const offline = url.searchParams.get("offline") === "1";
  return {
    xFrameOptions: embed === "deny" ? "DENY" : embed === "sameorigin" ? "SAMEORIGIN" : null,
    csp: url.searchParams.get("csp") === "none" ? "frame-ancestors 'none'" : null,
    offline,
    timedOut: url.searchParams.get("timeout") === "1",
    mixed: url.searchParams.get("mixed") === "1",
    httpStatus: offline ? 503 : 200,
  };
}

export function classifyFrameHeaders(opts: {
  xFrameOptions?: string | null;
  csp?: string | null;
  embedderOrigin?: string;
  targetOrigin?: string;
  mixed?: boolean;
  httpStatus?: number;
  timedOut?: boolean;
  offline?: boolean;
}): FrameStatus {
  const probedAt = Date.now();
  const xfo = (opts.xFrameOptions ?? "").trim();
  const csp = (opts.csp ?? "").trim();
  const embedder = opts.embedderOrigin ?? "";
  const target = opts.targetOrigin ?? "";

  if (opts.offline || opts.httpStatus === 503) {
    return { state: "offline", reason: "網站離線或無法連線。", probedAt, xFrameOptions: xfo || undefined, csp: csp || undefined };
  }
  if (opts.timedOut) {
    return { state: "timeout", reason: "連線逾時，沒有等到網站回應。", probedAt, xFrameOptions: xfo || undefined, csp: csp || undefined };
  }
  if (opts.mixed) {
    return {
      state: "mixed",
      reason: "這是 HTTP 網站，無法放進 HTTPS 編輯器（混合內容會被瀏覽器擋下）。請改用 HTTPS，或改用 Snapshot 上傳截圖。",
      probedAt,
      xFrameOptions: xfo || undefined,
      csp: csp || undefined,
    };
  }
  if (opts.httpStatus && opts.httpStatus >= 400) {
    return {
      state: "http",
      reason: `網站回傳 ${opts.httpStatus}，頁面可能不存在或拒絕存取。`,
      httpStatus: opts.httpStatus,
      probedAt,
      xFrameOptions: xfo || undefined,
      csp: csp || undefined,
    };
  }

  const ancestors = parseFrameAncestors(csp);
  if (ancestors) {
    const none = ancestors.some((t) => t.toLowerCase() === "'none'" || t.toLowerCase() === "none");
    if (none || (embedder && target && !ancestorAllows(ancestors, embedder, target))) {
      return {
        state: "csp",
        reason: `Content-Security-Policy 的 frame-ancestors 不允許此編輯器嵌入（${ancestors.join(" ")}）。無法以 Live iframe 顯示，請改用 Snapshot 或請對方加入 Cooperative SDK。`,
        probedAt,
        xFrameOptions: xfo || undefined,
        csp,
      };
    }
  }

  if (xfo) {
    const v = xfo.toUpperCase();
    if (v === "DENY") {
      return {
        state: "xfo",
        reason: "X-Frame-Options 設為 DENY，瀏覽器會拒絕 iframe 嵌入。這不是 Folio 的錯誤。可改用 Snapshot 上傳截圖，或請網站改為允許嵌入／安裝 Cooperative SDK。",
        probedAt,
        xFrameOptions: xfo,
        csp: csp || undefined,
      };
    }
    if (v === "SAMEORIGIN" && embedder && target && embedder !== target) {
      return {
        state: "xfo",
        reason: "X-Frame-Options 設為 SAMEORIGIN，只允許與網站同源的頁面嵌入。跨來源的 Folio 編輯器無法 Live 顯示。",
        probedAt,
        xFrameOptions: xfo,
        csp: csp || undefined,
      };
    }
    if (v.startsWith("ALLOW-FROM") && embedder) {
      const allow = xfo.slice("ALLOW-FROM".length).trim();
      if (allow && embedder !== allow.replace(/\/$/, "") && !embedder.startsWith(allow)) {
        return {
          state: "xfo",
          reason: `X-Frame-Options ALLOW-FROM 不含此編輯器來源（${allow}）。`,
          probedAt,
          xFrameOptions: xfo,
          csp: csp || undefined,
        };
      }
    }
  }

  return {
    state: "ok",
    reason: "標頭允許嵌入。實際畫面仍取決於瀏覽器與網站狀態。",
    httpStatus: opts.httpStatus,
    probedAt,
    xFrameOptions: xfo || undefined,
    csp: csp || undefined,
  };
}

export function frameStateLabel(state: FrameBlockReason) {
  switch (state) {
    case "ok":
      return "可嵌入";
    case "xfo":
      return "X-Frame-Options 拒絕";
    case "csp":
      return "CSP 拒絕";
    case "timeout":
      return "連線逾時";
    case "offline":
      return "網站離線";
    case "mixed":
      return "混合內容";
    case "refused":
      return "載入被拒";
    case "http":
      return "HTTP 錯誤";
    default:
      return "狀態不明";
  }
}

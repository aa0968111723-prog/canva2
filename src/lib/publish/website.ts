import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { extractSite, type SiteExtract } from "@/lib/commands/site";
import { classifyFrameHeaders, frameFlagsFromSiteUrl } from "@/lib/site/frame";
import type { FrameStatus } from "@/lib/documents/types";
import { isMockSitePath, publicHttpUrl, sanitizeSiteUrl } from "@/lib/site/url";

const MAX_HTML = 200_000;

export type SiteProbe = SiteExtract & {
  sanitizedUrl: string;
  origin: string;
  frame: FrameStatus;
  stripped: string[];
};

function header(res: Response, name: string) {
  return res.headers.get(name);
}

function emptyExtract(url: string, hostname: string): SiteExtract {
  return {
    url,
    title: hostname,
    description: "",
    themeColor: "#161618",
    headings: [],
    colors: [],
  };
}

function mockSiteProbe(url: URL, embedder: string, stripped: string[]): SiteProbe {
  const flags = frameFlagsFromSiteUrl(url);
  const mixed = flags.mixed || (embedder.startsWith("https:") && url.protocol === "http:");
  const frame = classifyFrameHeaders({
    xFrameOptions: flags.xFrameOptions,
    csp: flags.csp,
    embedderOrigin: embedder,
    targetOrigin: url.origin,
    mixed,
    httpStatus: flags.httpStatus,
    timedOut: flags.timedOut,
    offline: flags.offline,
  });
  const blocked = frame.state !== "ok";
  return {
    url: url.toString(),
    sanitizedUrl: url.toString(),
    origin: url.origin,
    title: flags.offline
      ? "青田市集（離線）"
      : flags.timedOut
        ? "青田市集（逾時）"
        : flags.xFrameOptions === "DENY"
          ? "青田市集（拒絕嵌入）"
          : flags.csp
            ? "青田市集（CSP 拒絕）"
            : "青田市集",
    description: blocked
      ? frame.reason
      : "青田工作室的場次看板與內部工具。這是 Folio 用來實測 Live / Snapshot / Cooperative 的自架網站。",
    themeColor: "#1b3a2f",
    headings: ["目前模式", "今日場次", "公開 token"],
    colors: ["#1b3a2f", "#c4a574", "#f4efe6", "#17241e"],
    frame,
    stripped,
  };
}

export async function loadWebsiteMeta(url: string, allowOrigin?: string): Promise<SiteExtract> {
  const probe = await loadWebsiteProbe(url, allowOrigin);
  return {
    url: probe.sanitizedUrl,
    title: probe.title,
    description: probe.description,
    themeColor: probe.themeColor,
    headings: probe.headings,
    colors: probe.colors,
  };
}

export async function loadWebsiteProbe(url: string, allowOrigin?: string): Promise<SiteProbe> {
  const sanitized = sanitizeSiteUrl(url, { allowOrigin });
  if (!sanitized.ok) throw new Error(sanitized.message);
  const target = sanitized.url;
  const embedder = allowOrigin ?? "";
  if (isMockSitePath(target.pathname) || isMockSitePath(url)) {
    return mockSiteProbe(target, embedder, sanitized.stripped);
  }
  const mixed = embedder.startsWith("https:") && target.protocol === "http:";
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(target.toString(), {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": "FolioSiteImport/1.0",
      },
    });
    if (res.url) {
      const finalUrl = publicHttpUrl(res.url, { allowOrigin });
      if (!finalUrl.ok) throw new Error("重新導向到不允許的位址");
    }
    const xfo = header(res, "x-frame-options");
    const csp = header(res, "content-security-policy");
    const frame = classifyFrameHeaders({
      xFrameOptions: xfo,
      csp,
      embedderOrigin: embedder,
      targetOrigin: target.origin,
      mixed,
      httpStatus: res.status,
    });
    let extract: SiteExtract = emptyExtract(target.toString(), target.hostname);
    const type = header(res, "content-type") ?? "";
    if (res.ok && /text\/html|application\/xhtml/i.test(type || "text/html")) {
      const html = (await res.text()).slice(0, MAX_HTML);
      if (html.trim()) extract = extractSite(html, target.toString());
    } else if (!res.ok) {
      extract.description = `HTTP ${res.status}`;
    }
    return {
      ...extract,
      url: target.toString(),
      sanitizedUrl: target.toString(),
      origin: target.origin,
      frame,
      stripped: sanitized.stripped,
    };
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") {
      return {
        ...emptyExtract(target.toString(), target.hostname),
        sanitizedUrl: target.toString(),
        origin: target.origin,
        stripped: sanitized.stripped,
        frame: classifyFrameHeaders({ timedOut: true, embedderOrigin: embedder, targetOrigin: target.origin, mixed }),
      };
    }
    const message = e instanceof Error ? e.message : "無法抓取網站";
    if (message === "重新導向到不允許的位址" || message === "網址無效" || message.startsWith("只接受") || message.startsWith("不能")) {
      throw e instanceof Error ? e : new Error("無法抓取網站");
    }
    return {
      ...emptyExtract(target.toString(), target.hostname),
      sanitizedUrl: target.toString(),
      origin: target.origin,
      stripped: sanitized.stripped,
      frame: classifyFrameHeaders({
        offline: true,
        embedderOrigin: embedder,
        targetOrigin: target.origin,
        mixed,
      }),
    };
  } finally {
    clearTimeout(timer);
  }
}

export const fetchWebsiteMeta = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().min(1).max(2048), allowOrigin: z.string().max(256).optional() }))
  .handler(async ({ data }): Promise<SiteExtract> => loadWebsiteMeta(data.url, data.allowOrigin));

export const fetchWebsiteProbe = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().min(1).max(2048), allowOrigin: z.string().max(256).optional() }))
  .handler(async ({ data }): Promise<SiteProbe> => loadWebsiteProbe(data.url, data.allowOrigin));

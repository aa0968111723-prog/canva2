import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { extractSite, publicHttpUrl, type SiteExtract } from "@/lib/commands/site";

const MAX_HTML = 200_000;

export async function loadWebsiteMeta(url: string): Promise<SiteExtract> {
  const check = publicHttpUrl(url);
  if (!check.ok) throw new Error(check.message);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 8000);
  try {
    const res = await fetch(check.url.toString(), {
      method: "GET",
      redirect: "follow",
      signal: ctrl.signal,
      headers: {
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "User-Agent": "FolioSiteImport/1.0",
      },
    });
    if (res.url) {
      const finalUrl = publicHttpUrl(res.url);
      if (!finalUrl.ok) throw new Error("重新導向到不允許的位址");
    }
    if (!res.ok) throw new Error(`網站回傳 ${res.status}`);
    const html = (await res.text()).slice(0, MAX_HTML);
    if (!html.trim()) throw new Error("網站沒有內容");
    return extractSite(html, check.url.toString());
  } catch (e) {
    if (e instanceof Error && e.name === "AbortError") throw new Error("連線逾時");
    throw e instanceof Error ? e : new Error("無法抓取網站");
  } finally {
    clearTimeout(timer);
  }
}

export const fetchWebsiteMeta = createServerFn({ method: "POST" })
  .validator(z.object({ url: z.string().min(4).max(2048) }))
  .handler(async ({ data }): Promise<SiteExtract> => loadWebsiteMeta(data.url));

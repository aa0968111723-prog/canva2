import { hostnameOf } from "@/lib/site/url";

export type SiteExtract = {
  url: string;
  title: string;
  description: string;
  themeColor: string;
  headings: string[];
  colors: string[];
};

export { hostnameOf, publicHttpUrl, sanitizeSiteUrl, isSensitiveQueryKey } from "@/lib/site/url";

const HEX = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g;

function decodeEntities(s: string) {
  return s
    .replace(/&nbsp;/gi, " ")
    .replace(/"/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/</gi, "<")
    .replace(/>/gi, ">")
    .replace(/&/gi, "&")
    .trim();
}

function stripTags(html: string) {
  return decodeEntities(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim());
}

function meta(html: string, key: string) {
  const re = new RegExp(
    `<meta[^>]+(?:name|property)=["']${key}["'][^>]*content=["']([^"']+)["'][^>]*>|<meta[^>]+content=["']([^"']+)["'][^>]*(?:name|property)=["']${key}["'][^>]*>`,
    "i",
  );
  const m = html.match(re);
  return decodeEntities(m?.[1] || m?.[2] || "");
}

function expandHex(h: string) {
  const raw = h.replace("#", "");
  if (raw.length === 3) return `#${raw.split("").map((c) => c + c).join("")}`.toLowerCase();
  return `#${raw.toLowerCase()}`;
}

export function extractSite(html: string, url: string): SiteExtract {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = stripTags(titleMatch?.[1] || "") || meta(html, "og:title") || hostnameOf(url);
  const description = meta(html, "description") || meta(html, "og:description");
  const themeColor = expandHex(meta(html, "theme-color") || "#161618");
  const headings: string[] = [];
  const hRe = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let m: RegExpExecArray | null;
  while ((m = hRe.exec(html)) && headings.length < 4) {
    const t = stripTags(m[1] || "");
    if (t && !headings.includes(t)) headings.push(t.slice(0, 80));
  }
  const colors: string[] = [];
  const seen = new Set<string>();
  for (const hit of html.match(HEX) ?? []) {
    const hex = expandHex(hit);
    if (seen.has(hex) || hex === "#ffffff" || hex === "#000000") continue;
    seen.add(hex);
    colors.push(hex);
    if (colors.length >= 6) break;
  }
  if (!colors.includes(themeColor) && themeColor !== "#161618") colors.unshift(themeColor);
  return {
    url,
    title: title.slice(0, 80) || hostnameOf(url),
    description: description.slice(0, 180),
    themeColor: /^#[0-9a-f]{6}$/.test(themeColor) ? themeColor : "#161618",
    headings,
    colors: colors.slice(0, 6),
  };
}

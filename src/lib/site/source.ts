import type {
  Artboard,
  ExternalSource,
  FolioDoc,
  FrameStatus,
  SiteMode,
  SiteViewport,
} from "@/lib/documents/types";
import { uid } from "@/lib/utils";
import { hostnameOf, originOf } from "@/lib/site/url";

export const SITE_VIEWPORTS: { id: SiteViewport; label: string; width: number; height: number }[] = [
  { id: "phone", label: "手機 390", width: 390, height: 844 },
  { id: "tablet", label: "平板 768", width: 768, height: 1024 },
  { id: "desktop", label: "桌面 1280", width: 1280, height: 800 },
  { id: "custom", label: "自訂", width: 390, height: 640 },
];

export const SITE_MODE_META: Record<SiteMode, { label: string; short: string; hint: string }> = {
  live: {
    label: "Live iframe",
    short: "Live",
    hint: "以 iframe 顯示網站。跨來源時無法讀取 DOM 或截圖；若網站拒絕嵌入會說明真正原因。",
  },
  snapshot: {
    label: "Snapshot 截圖",
    short: "Snapshot",
    hint: "用你上傳的截圖或設計稿做標註、框選、測量與配色。不是即時畫面，也不會假裝去抓跨來源 iframe。",
  },
  cooperative: {
    label: "Cooperative 協作",
    short: "Cooperative",
    hint: "只有對方安裝 Folio Design Embed Bridge SDK、通過 origin allowlist 並完成 capability 協商後，才能交換節點、token 與可預覽的變更。未安裝 SDK 時只能用 iframe 或 Snapshot。",
  },
};

export function viewportSize(id: SiteViewport): { width: number; height: number } {
  const hit = SITE_VIEWPORTS.find((v) => v.id === id) ?? SITE_VIEWPORTS[0]!;
  return { width: hit.width, height: hit.height };
}

export function uniquePalette(colors: string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of colors) {
    const hex = normalizeHex(raw);
    if (!hex || seen.has(hex)) continue;
    seen.add(hex);
    out.push(hex);
    if (out.length >= 8) break;
  }
  return out;
}

function normalizeHex(raw: string): string | null {
  const m = raw.trim().match(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return null;
  const body = m[1]!;
  if (body.length === 3) return `#${body.split("").map((c) => c + c).join("")}`.toLowerCase();
  return `#${body.toLowerCase()}`;
}

export function makeExternalSource(p: {
  mode: SiteMode;
  name: string;
  url: string;
  viewport?: SiteViewport;
  width?: number;
  height?: number;
  background?: string;
  zoom?: number;
  interactive?: boolean;
  notes?: string;
  snapshotImage?: string;
  frameStatus?: FrameStatus;
  palette?: string[];
}): ExternalSource {
  const viewport = p.viewport ?? "phone";
  const size = viewportSize(viewport);
  const now = Date.now();
  const url = p.url.trim();
  return {
    id: uid(),
    kind: "website",
    mode: p.mode,
    name: (p.name || (url ? hostnameOf(url) : "") || (p.mode === "snapshot" ? "截圖" : "網站")).slice(0, 80),
    origin: url ? originOf(url) : "local-upload",
    url,
    viewport,
    width: Math.max(8, Math.round(p.width ?? size.width)),
    height: Math.max(8, Math.round(p.height ?? size.height)),
    background: p.background ?? "#f3f1ec",
    zoom: p.zoom != null && Number.isFinite(p.zoom) ? Math.min(4, Math.max(0.25, p.zoom)) : 1,
    interactive: p.interactive ?? p.mode === "cooperative",
    notes: (p.notes ?? "").slice(0, 400),
    snapshotImage: p.snapshotImage,
    palette: p.palette?.length ? uniquePalette(p.palette) : undefined,
    frameStatus: p.frameStatus,
    coopStatus: p.mode === "cooperative" ? "waiting" : undefined,
    createdAt: now,
    updatedAt: now,
  };
}

export function sourceOfArtboard(doc: FolioDoc, board: Artboard | null | undefined): ExternalSource | null {
  if (!board) return null;
  if (board.sourceId) return doc.sources?.find((s) => s.id === board.sourceId) ?? null;
  if (board.sourceUrl) return doc.sources?.find((s) => s.url === board.sourceUrl) ?? null;
  return null;
}

export function boardsForSource(doc: FolioDoc, sourceId: string): Artboard[] {
  return (doc.artboards ?? []).filter((a) => a.sourceId === sourceId);
}

export function patchSource(doc: FolioDoc, sourceId: string, patch: Partial<ExternalSource>): FolioDoc {
  const sources = (doc.sources ?? []).map((s) => (s.id === sourceId ? { ...s, ...patch, id: s.id, kind: "website" as const, updatedAt: Date.now() } : s));
  return { ...doc, sources };
}

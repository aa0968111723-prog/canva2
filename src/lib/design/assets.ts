import { walkObjects } from "@/lib/commands/walk";
import type {
  AssetKind,
  AssetSourceKind,
  FolioAsset,
  FolioDoc,
  ImageCrop,
  ImageFilter,
  ImageMask,
  VecObj,
} from "@/lib/documents/types";
import { uid } from "@/lib/utils";

export const DEFAULT_FILTERS: ImageFilter = { brightness: 1, contrast: 1, saturate: 1, blur: 0 };
export const DEFAULT_CROP: ImageCrop = { x: 0, y: 0, width: 1, height: 1 };
export const MAX_STORE_EDGE = 2048;
export const MAX_DISPLAY_EDGE = 1600;
export const MAX_PHONE_EDGE = 1024;
export const THUMB_EDGE = 160;
export const MAX_ASSET_CHARS = 1_200_000;

export type IconDef = { id: string; name: string; keywords: string; svg: string };

const ICON_PATH = `xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#161618" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"`;

export const ICON_CATALOG: IconDef[] = [
  { id: "arrow-right", name: "箭頭", keywords: "arrow right 右", svg: `<svg ${ICON_PATH}><path d="M5 12h14M13 6l6 6-6 6"/></svg>` },
  { id: "check", name: "勾選", keywords: "check ok 勾 完成", svg: `<svg ${ICON_PATH}><path d="M5 12l5 5L20 7"/></svg>` },
  { id: "x", name: "關閉", keywords: "close x 叉", svg: `<svg ${ICON_PATH}><path d="M6 6l12 12M18 6L6 18"/></svg>` },
  { id: "plus", name: "加號", keywords: "plus add 加 新增", svg: `<svg ${ICON_PATH}><path d="M12 5v14M5 12h14"/></svg>` },
  { id: "star", name: "星星", keywords: "star 收藏 星", svg: `<svg ${ICON_PATH}><path d="M12 3l2.7 6.3L21 10l-4.5 4.2L17.5 21 12 17.8 6.5 21l1-6.8L3 10l6.3-.7z"/></svg>` },
  { id: "heart", name: "愛心", keywords: "heart like 心", svg: `<svg ${ICON_PATH}><path d="M12 20s-7-4.4-7-9.2C5 8 7 6 9.2 6c1.4 0 2.5.7 2.8 1.8C12.5 6.7 13.6 6 15 6 17.2 6 19 8 19 10.8 19 15.6 12 20 12 20z"/></svg>` },
  { id: "user", name: "使用者", keywords: "user person 人 帳號", svg: `<svg ${ICON_PATH}><circle cx="12" cy="8" r="3.2"/><path d="M5 19c1.4-3 3.8-4.5 7-4.5S17.6 16 19 19"/></svg>` },
  { id: "home", name: "首頁", keywords: "home house 家", svg: `<svg ${ICON_PATH}><path d="M4 11.5 12 5l8 6.5V20H4z"/><path d="M10 20v-6h4v6"/></svg>` },
  { id: "mail", name: "郵件", keywords: "mail email 信", svg: `<svg ${ICON_PATH}><rect x="4" y="6" width="16" height="12" rx="1.5"/><path d="m5 8 7 5 7-5"/></svg>` },
  { id: "search", name: "搜尋", keywords: "search 找", svg: `<svg ${ICON_PATH}><circle cx="11" cy="11" r="5.5"/><path d="m15.5 15.5 4 4"/></svg>` },
  { id: "settings", name: "設定", keywords: "settings gear 齒輪", svg: `<svg ${ICON_PATH}><circle cx="12" cy="12" r="3"/><path d="M12 4v2M12 18v2M4 12h2M18 12h2M6.2 6.2l1.4 1.4M16.4 16.4l1.4 1.4M17.8 6.2l-1.4 1.4M7.6 16.4l-1.4 1.4"/></svg>` },
  { id: "camera", name: "相機", keywords: "camera photo 攝影", svg: `<svg ${ICON_PATH}><path d="M5 8h3l1.5-2h5L16 8h3v11H5z"/><circle cx="12" cy="13.5" r="3"/></svg>` },
  { id: "image", name: "圖片", keywords: "image picture 圖", svg: `<svg ${ICON_PATH}><rect x="4" y="5" width="16" height="14" rx="1.5"/><circle cx="9" cy="10" r="1.4"/><path d="m6 17 4-4 3 3 2-2 3 3"/></svg>` },
  { id: "link", name: "連結", keywords: "link url 鏈", svg: `<svg ${ICON_PATH}><path d="M10 13a4 4 0 0 0 6 0l2-2a4 4 0 1 0-5.7-5.7l-1 1"/><path d="M14 11a4 4 0 0 0-6 0l-2 2a4 4 0 1 0 5.7 5.7l1-1"/></svg>` },
  { id: "alert", name: "警告", keywords: "alert warning 注意", svg: `<svg ${ICON_PATH}><path d="M12 4 3 19h18z"/><path d="M12 9v5M12 16.5v.5"/></svg>` },
  { id: "info", name: "資訊", keywords: "info 說明", svg: `<svg ${ICON_PATH}><circle cx="12" cy="12" r="8"/><path d="M12 11v5M12 8h.01"/></svg>` },
  { id: "play", name: "播放", keywords: "play 開始", svg: `<svg ${ICON_PATH}><path d="M8 6v12l11-6z"/></svg>` },
  { id: "bookmark", name: "書籤", keywords: "bookmark 標記", svg: `<svg ${ICON_PATH}><path d="M7 5h10v15l-5-3-5 3z"/></svg>` },
];

export function searchIcons(q: string): IconDef[] {
  const s = q.trim().toLowerCase();
  if (!s) return ICON_CATALOG;
  return ICON_CATALOG.filter((i) => `${i.name} ${i.keywords} ${i.id}`.toLowerCase().includes(s));
}

export function iconToAsset(icon: IconDef): FolioAsset {
  const svg = icon.svg;
  return {
    id: uid(),
    name: icon.name,
    kind: "icon",
    mime: "image/svg+xml",
    width: 24,
    height: 24,
    preview: svgDataUrl(svg),
    original: svg,
    source: "icon",
    sourceLabel: "內建圖示",
    createdAt: Date.now(),
  };
}

export function svgDataUrl(svg: string) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export function normalizeCrop(crop?: ImageCrop | null): ImageCrop {
  const x = clamp01(crop?.x ?? 0);
  const y = clamp01(crop?.y ?? 0);
  const width = Math.max(0.04, Math.min(1 - x, crop?.width ?? 1));
  const height = Math.max(0.04, Math.min(1 - y, crop?.height ?? 1));
  return { x, y, width, height };
}

export function cropIsFull(crop?: ImageCrop | null) {
  const c = normalizeCrop(crop);
  return c.x < 0.002 && c.y < 0.002 && c.width > 0.997 && c.height > 0.997;
}

export function normalizeFilters(f?: Partial<ImageFilter> | null): ImageFilter {
  return {
    brightness: clamp(f?.brightness ?? 1, 0, 3),
    contrast: clamp(f?.contrast ?? 1, 0, 3),
    saturate: clamp(f?.saturate ?? 1, 0, 3),
    blur: clamp(f?.blur ?? 0, 0, 24),
  };
}

export function filtersAreDefault(f?: ImageFilter | null) {
  const n = normalizeFilters(f);
  return n.brightness === 1 && n.contrast === 1 && n.saturate === 1 && n.blur === 0;
}

export function cssFilter(f?: ImageFilter | null) {
  const n = normalizeFilters(f);
  if (filtersAreDefault(n)) return "none";
  return `brightness(${n.brightness}) contrast(${n.contrast}) saturate(${n.saturate}) blur(${n.blur}px)`;
}

export function fitContain(srcW: number, srcH: number, maxW: number, maxH: number) {
  const s = Math.min(maxW / (srcW || 1), maxH / (srcH || 1), 1);
  return { width: Math.max(1, Math.round(srcW * s)), height: Math.max(1, Math.round(srcH * s)), scale: s };
}

export function uniqueSvgColors(svg: string): string[] {
  const found = new Set<string>();
  const re = /#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(svg))) {
    found.add(normalizeHex(m[0]!));
  }
  return [...found];
}

export function recolorSvg(svg: string, map: Record<string, string>): string {
  if (!map || !Object.keys(map).length) return svg;
  return svg.replace(/#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})\b/g, (hex) => map[normalizeHex(hex)] ?? hex);
}

export function cutoutFlatBackground(data: Uint8ClampedArray, width: number, height: number, threshold = 32): { pixels: Uint8ClampedArray; applied: boolean } {
  const out = new Uint8ClampedArray(data);
  const corners = [
    sample(data, width, 0, 0),
    sample(data, width, width - 1, 0),
    sample(data, width, 0, height - 1),
    sample(data, width, width - 1, height - 1),
  ];
  const key = corners[0]!;
  const similar = corners.every((c) => colorDist(c, key) <= threshold);
  if (!similar) return { pixels: out, applied: false };
  let cleared = 0;
  for (let i = 0; i < out.length; i += 4) {
    const px = [out[i]!, out[i + 1]!, out[i + 2]!, out[i + 3]!] as [number, number, number, number];
    if (colorDist(px, key) <= threshold) {
      out[i + 3] = 0;
      cleared++;
    }
  }
  return { pixels: out, applied: cleared > 0 };
}

export function composeCrop(current: ImageCrop | undefined, local: ImageCrop): ImageCrop {
  const c = normalizeCrop(current);
  return normalizeCrop({
    x: c.x + local.x * c.width,
    y: c.y + local.y * c.height,
    width: local.width * c.width,
    height: local.height * c.height,
  });
}

export function cropFromBox(
  obj: { x: number; y: number; width: number; height: number },
  rect: { x: number; y: number; width: number; height: number },
): ImageCrop {
  return normalizeCrop({
    x: (rect.x - obj.x) / (obj.width || 1),
    y: (rect.y - obj.y) / (obj.height || 1),
    width: rect.width / (obj.width || 1),
    height: rect.height / (obj.height || 1),
  });
}

export function fitContainBox(srcW: number, srcH: number, maxW: number, maxH: number) {
  const s = Math.min(maxW / (srcW || 1), maxH / (srcH || 1));
  return { width: Math.max(1, srcW * s), height: Math.max(1, srcH * s), scale: s };
}

export function placeAssetSize(asset: FolioAsset, maxW: number, maxH: number) {
  if (asset.kind === "icon") return { width: 48, height: 48, scale: 2 };
  const fitted = fitContainBox(asset.width, asset.height, maxW, maxH);
  if (Math.max(fitted.width, fitted.height) < 48) {
    const s = 48 / Math.max(asset.width, asset.height, 1);
    return { width: Math.max(1, asset.width * s), height: Math.max(1, asset.height * s), scale: s };
  }
  return fitted;
}

export function containCentered(
  srcW: number,
  srcH: number,
  box: { x: number; y: number; width: number; height: number },
) {
  const fitted = fitContainBox(srcW, srcH, box.width, box.height);
  return {
    x: box.x + (box.width - fitted.width) / 2,
    y: box.y + (box.height - fitted.height) / 2,
    width: fitted.width,
    height: fitted.height,
  };
}

export function remapAssetIds(objects: VecObj[], map: Map<string, string>): VecObj[] {
  return objects.map((obj) => {
    if (obj.type === "image") return { ...obj, assetId: map.get(obj.assetId) ?? obj.assetId };
    if (obj.type === "group") return { ...obj, children: remapAssetIds(obj.children, map) };
    return obj;
  });
}


export function findAsset(doc: FolioDoc, id: string | null | undefined): FolioAsset | null {
  if (!id) return null;
  return (doc.assets ?? []).find((a) => a.id === id) ?? null;
}

export function collectAssetIds(doc: FolioDoc): Set<string> {
  const ids = new Set<string>();
  walkObjects(doc, (h) => {
    if (h.obj.type === "image") ids.add(h.obj.assetId);
  });
  for (const c of doc.components ?? []) {
    for (const v of c.variants) {
      const visit = (list: VecObj[]) => {
        for (const o of list) {
          if (o.type === "image") ids.add(o.assetId);
          if (o.type === "group") visit(o.children);
        }
      };
      visit(v.objects);
    }
  }
  return ids;
}

export function stripAssetFromObjects(objects: VecObj[], assetId: string): VecObj[] {
  const out: VecObj[] = [];
  for (const obj of objects) {
    if (obj.type === "image" && obj.assetId === assetId) continue;
    if (obj.type === "group") out.push({ ...obj, children: stripAssetFromObjects(obj.children, assetId) });
    else out.push(obj);
  }
  return out;
}

export function purgeAssetFromDoc(doc: FolioDoc, assetId: string): FolioDoc {
  return {
    ...doc,
    assets: (doc.assets ?? []).filter((a) => a.id !== assetId),
    layers: doc.layers.map((l) => ({ ...l, objects: stripAssetFromObjects(l.objects, assetId) })),
    components: (doc.components ?? []).map((c) => ({
      ...c,
      variants: c.variants.map((v) => ({ ...v, objects: stripAssetFromObjects(v.objects, assetId) })),
    })),
  };
}

export function sourceLabel(kind: AssetSourceKind) {
  if (kind === "upload") return "上傳";
  if (kind === "drop") return "拖放";
  if (kind === "paste") return "貼上";
  if (kind === "icon") return "內建圖示";
  if (kind === "cutout") return "去背";
  return "素材庫";
}

export function assetKindOf(mime: string, name?: string): AssetKind {
  if (mime.includes("svg") || (name && /\.svg$/i.test(name))) return "svg";
  return "raster";
}

export function displayEdge() {
  if (typeof window !== "undefined" && window.innerWidth < 720) return MAX_PHONE_EDGE;
  return MAX_DISPLAY_EDGE;
}

function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}
function clamp01(n: number) {
  return clamp(n, 0, 1);
}
function normalizeHex(hex: string) {
  const h = hex.replace("#", "");
  if (h.length === 3) return `#${h[0]}${h[0]}${h[1]}${h[1]}${h[2]}${h[2]}`.toLowerCase();
  return `#${h.toLowerCase()}`;
}
function sample(data: Uint8ClampedArray, width: number, x: number, y: number): [number, number, number, number] {
  const i = (y * width + x) * 4;
  return [data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0, data[i + 3] ?? 0];
}
function colorDist(a: [number, number, number, number], b: [number, number, number, number]) {
  return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2]);
}

export function coerceAsset(raw: unknown): FolioAsset | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  if (typeof o.preview !== "string" || !o.preview) return null;
  if (o.preview.length > MAX_ASSET_CHARS) return null;
  const mime = typeof o.mime === "string" ? o.mime : "image/png";
  const kind: AssetKind = o.kind === "svg" || o.kind === "icon" || o.kind === "raster" ? o.kind : assetKindOf(mime, typeof o.name === "string" ? o.name : undefined);
  const source: AssetSourceKind =
    o.source === "upload" || o.source === "drop" || o.source === "paste" || o.source === "icon" || o.source === "cutout" || o.source === "library"
      ? o.source
      : "library";
  const original = typeof o.original === "string" && o.original.length <= MAX_ASSET_CHARS ? o.original : undefined;
  return {
    id: typeof o.id === "string" && o.id ? o.id : uid(),
    name: typeof o.name === "string" && o.name ? o.name.slice(0, 80) : "素材",
    kind,
    mime,
    width: Math.max(1, Number(o.width) || 1),
    height: Math.max(1, Number(o.height) || 1),
    preview: o.preview,
    original,
    source,
    sourceLabel: typeof o.sourceLabel === "string" ? o.sourceLabel.slice(0, 80) : sourceLabel(source),
    favorite: o.favorite === true,
    createdAt: typeof o.createdAt === "number" ? o.createdAt : Date.now(),
  };
}

export function maskOf(v: unknown): ImageMask {
  return v === "circle" || v === "rect" || v === "none" ? v : "none";
}

import {
  cssFilter,
  displayEdge,
  filtersAreDefault,
  MAX_ASSET_CHARS,
  MAX_STORE_EDGE,
  normalizeCrop,
  recolorSvg,
  svgDataUrl,
} from "@/lib/design/assets";
import type { FolioAsset, ImageObj } from "@/lib/documents/types";
import { requestCanvasPaint } from "@/lib/editor/paint-bus";

const images = new Map<string, HTMLImageElement | "loading" | "error">();
const displays = new Map<string, HTMLCanvasElement>();
const order: string[] = [];
const MAX_DISPLAY = 48;

function touch(key: string) {
  const i = order.indexOf(key);
  if (i >= 0) order.splice(i, 1);
  order.push(key);
  while (order.length > MAX_DISPLAY) {
    const old = order.shift();
    if (old) displays.delete(old);
  }
}

function srcOf(asset: FolioAsset, svgFills?: Record<string, string> | null) {
  if ((asset.kind === "svg" || asset.kind === "icon") && asset.original) {
    const svg = svgFills && Object.keys(svgFills).length ? recolorSvg(asset.original, svgFills) : asset.original;
    return svg.trim().startsWith("<") ? svgDataUrl(svg) : svg;
  }
  return asset.preview;
}

function loadImage(key: string, src: string): HTMLImageElement | null {
  const hit = images.get(key);
  if (hit instanceof HTMLImageElement) return hit;
  if (hit === "loading" || hit === "error") return null;
  if (typeof Image === "undefined") return null;
  images.set(key, "loading");
  const img = new Image();
  if (!src.startsWith("data:")) img.crossOrigin = "anonymous";
  img.onload = () => {
    images.set(key, img);
    requestCanvasPaint();
  };
  img.onerror = () => {
    images.set(key, "error");
  };
  img.src = src;
  return null;
}

function displayKey(asset: FolioAsset, obj: ImageObj, maxEdge: number) {
  const crop = normalizeCrop(obj.crop);
  const f = obj.filters;
  return [
    asset.id,
    maxEdge,
    crop.x.toFixed(3),
    crop.y.toFixed(3),
    crop.width.toFixed(3),
    crop.height.toFixed(3),
    obj.corner | 0,
    obj.mask ?? "none",
    f ? `${f.brightness}:${f.contrast}:${f.saturate}:${f.blur}` : "0",
    obj.svgFills ? JSON.stringify(obj.svgFills) : "",
  ].join("|");
}

export function getImagePaint(asset: FolioAsset, obj: ImageObj): CanvasImageSource | null {
  const maxEdge = displayEdge();
  const key = displayKey(asset, obj, maxEdge);
  const cached = displays.get(key);
  if (cached) {
    touch(key);
    return cached;
  }
  const srcKey = `${asset.id}:${obj.svgFills ? JSON.stringify(obj.svgFills) : ""}`;
  const img = loadImage(srcKey, srcOf(asset, obj.svgFills));
  if (!img || !img.naturalWidth) return null;
  if (typeof document === "undefined") return img;
  const crop = normalizeCrop(obj.crop);
  const sx = crop.x * img.naturalWidth;
  const sy = crop.y * img.naturalHeight;
  const sw = Math.max(1, crop.width * img.naturalWidth);
  const sh = Math.max(1, crop.height * img.naturalHeight);
  const scale = Math.min(1, maxEdge / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const canvas = document.createElement("canvas");
  canvas.width = dw;
  canvas.height = dh;
  const ctx = canvas.getContext("2d");
  if (!ctx) return img;
  if (!filtersAreDefault(obj.filters)) ctx.filter = cssFilter(obj.filters);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(img, sx, sy, sw, sh, 0, 0, dw, dh);
  displays.set(key, canvas);
  touch(key);
  return canvas;
}

export function disposeAssetImages(assetId: string) {
  for (const key of [...images.keys()]) {
    if (key === assetId || key.startsWith(`${assetId}:`)) images.delete(key);
  }
  for (const key of [...displays.keys()]) {
    if (key.startsWith(`${assetId}|`)) displays.delete(key);
  }
}

export function disposeAllImages() {
  images.clear();
  displays.clear();
  order.length = 0;
}

export async function rasterToAssetParts(
  source: CanvasImageSource,
  naturalW: number,
  naturalH: number,
  mime: string,
): Promise<{ preview: string; width: number; height: number }> {
  const edge = Math.min(MAX_STORE_EDGE, Math.max(naturalW, naturalH));
  const scale = Math.min(1, edge / Math.max(naturalW, naturalH, 1));
  const w = Math.max(1, Math.round(naturalW * scale));
  const h = Math.max(1, Math.round(naturalH * scale));
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) return { preview: "", width: w, height: h };
  ctx.drawImage(source, 0, 0, w, h);
  const preferPng = mime.includes("png") || mime.includes("svg");
  let type = preferPng ? "image/png" : "image/jpeg";
  let preview = canvas.toDataURL(type, type === "image/jpeg" ? 0.82 : undefined);
  if (preview.length > MAX_ASSET_CHARS) {
    type = "image/jpeg";
    preview = canvas.toDataURL(type, 0.72);
  }
  if (preview.length > MAX_ASSET_CHARS) {
    const shrink = Math.sqrt(MAX_ASSET_CHARS / preview.length);
    canvas.width = Math.max(1, Math.round(w * shrink));
    canvas.height = Math.max(1, Math.round(h * shrink));
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
    preview = canvas.toDataURL("image/jpeg", 0.68);
  }
  return { preview, width: canvas.width, height: canvas.height };
}

export async function fileToImageSource(file: File): Promise<{
  kind: "raster" | "svg";
  width: number;
  height: number;
  preview: string;
  original?: string;
  mime: string;
}> {
  const mime = file.type || "image/png";
  if (mime.includes("svg") || /\.svg$/i.test(file.name)) {
    const text = await file.text();
    if (text.length > MAX_ASSET_CHARS) throw new Error("SVG 太大");
    const { width, height } = svgSize(text);
    return { kind: "svg", width, height, preview: svgDataUrl(text), original: text, mime: "image/svg+xml" };
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await decodeUrl(url);
    const parts = await rasterToAssetParts(img, img.naturalWidth || img.width, img.naturalHeight || img.height, mime);
    return { kind: "raster", width: parts.width, height: parts.height, preview: parts.preview, mime: mime.includes("png") ? "image/png" : "image/jpeg" };
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function imageDataToPng(data: Uint8ClampedArray, width: number, height: number): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return "";
  const copy = ctx.createImageData(width, height);
  copy.data.set(data);
  ctx.putImageData(copy, 0, 0);
  return canvas.toDataURL("image/png");
}

function svgSize(svg: string) {
  const vb = /viewBox=["']\s*([0-9.eE+-]+)\s+([0-9.eE+-]+)\s+([0-9.eE+-]+)\s+([0-9.eE+-]+)/.exec(svg);
  if (vb) return { width: Math.max(1, Number(vb[3])), height: Math.max(1, Number(vb[4])) };
  const w = /width=["']([0-9.]+)(?:px)?["']/.exec(svg);
  const h = /height=["']([0-9.]+)(?:px)?["']/.exec(svg);
  return { width: Math.max(1, Number(w?.[1] ?? 24)), height: Math.max(1, Number(h?.[1] ?? 24)) };
}

function decodeUrl(url: string) {
  return new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("decode"));
    img.src = url;
  });
}

export async function rasterAssetPixels(asset: FolioAsset): Promise<{ data: Uint8ClampedArray; width: number; height: number } | null> {
  if (typeof document === "undefined") return null;
  try {
    const img = await decodeUrl(asset.preview);
    const w = img.naturalWidth || img.width;
    const h = img.naturalHeight || img.height;
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    const shot = ctx.getImageData(0, 0, w, h);
    return { data: shot.data, width: w, height: h };
  } catch {
    return null;
  }
}

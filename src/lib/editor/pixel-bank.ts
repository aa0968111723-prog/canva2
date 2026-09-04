const bank = new Map<string, HTMLCanvasElement>();

function makeCanvas(w: number, h: number): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(w));
  c.height = Math.max(1, Math.round(h));
  return c;
}

export function hasPixelCanvas(id: string) {
  return bank.has(id);
}

export function getPixelCanvas(id: string, w: number, h: number): HTMLCanvasElement {
  let c = bank.get(id);
  const tw = Math.max(1, Math.round(w));
  const th = Math.max(1, Math.round(h));
  if (!c) {
    c = makeCanvas(tw, th);
    bank.set(id, c);
    return c;
  }
  if (c.width !== tw || c.height !== th) {
    const next = makeCanvas(tw, th);
    next.getContext("2d")!.drawImage(c, 0, 0);
    bank.set(id, next);
    return next;
  }
  return c;
}

export function cloneImageData(id: string): ImageData | null {
  const c = bank.get(id);
  if (!c) return null;
  return c.getContext("2d")!.getImageData(0, 0, c.width, c.height);
}

export function restoreImageData(id: string, data: ImageData) {
  const c = getPixelCanvas(id, data.width, data.height);
  c.getContext("2d")!.putImageData(data, 0, 0);
}

export function copyPixelCanvas(fromId: string, toId: string) {
  const src = bank.get(fromId);
  if (!src || fromId === toId) return;
  const dst = getPixelCanvas(toId, src.width, src.height);
  const ctx = dst.getContext("2d")!;
  ctx.clearRect(0, 0, dst.width, dst.height);
  ctx.drawImage(src, 0, 0);
}

export async function hydrateFromUrl(id: string, url: string, w: number, h: number) {
  const img = new Image();
  if (!url.startsWith("data:")) img.crossOrigin = "anonymous";
  await new Promise<void>((resolve, reject) => {
    img.onload = () => resolve();
    img.onerror = () => reject(new Error("pixel hydrate"));
    img.src = url;
  });
  const c = getPixelCanvas(id, w, h);
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, c.width, c.height);
  ctx.drawImage(img, 0, 0, c.width, c.height);
}

export function disposeMissing(keepLayerIds: Set<string>) {
  for (const key of [...bank.keys()]) {
    const layerId = key.split("::")[0]!;
    if (!keepLayerIds.has(layerId)) bank.delete(key);
  }
}

export function serializeLayerPixels(layerId: string): {
  pixels?: string;
  pixelsByBoard?: Record<string, string>;
} {
  const prefix = `${layerId}::`;
  let pixels: string | undefined;
  const pixelsByBoard: Record<string, string> = {};
  for (const [key, c] of bank) {
    if (key === layerId) pixels = c.toDataURL("image/png");
    else if (key.startsWith(prefix)) pixelsByBoard[key.slice(prefix.length)] = c.toDataURL("image/png");
  }
  return { pixels, pixelsByBoard: Object.keys(pixelsByBoard).length ? pixelsByBoard : undefined };
}

export type StrokeOpts = {
  size: number;
  color: string;
  opacity: number;
  hardness: number;
  erase: boolean;
  pixel: boolean;
};

export function rgbaToHex(r: number, g: number, b: number) {
  const h = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, "0");
  return `#${h(r)}${h(g)}${h(b)}`;
}

export function sampleRgba(data: Uint8ClampedArray | number[], width: number, height: number, x: number, y: number): string | null {
  const sx = Math.floor(x);
  const sy = Math.floor(y);
  if (sx < 0 || sy < 0 || sx >= width || sy >= height) return null;
  const i = (sy * width + sx) * 4;
  const a = data[i + 3] ?? 0;
  if (a < 8) return null;
  return rgbaToHex(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0);
}

export function samplePixelColor(id: string, x: number, y: number): string | null {
  const c = bank.get(id);
  if (!c) return null;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  return sampleRgba(img.data, img.width, img.height, x, y);
}

export function paintStroke(
  id: string,
  w: number,
  h: number,
  from: { x: number; y: number },
  to: { x: number; y: number },
  opts: StrokeOpts,
) {
  const c = getPixelCanvas(id, w, h);
  const ctx = c.getContext("2d")!;
  ctx.save();
  ctx.globalCompositeOperation = opts.erase ? "destination-out" : "source-over";
  ctx.strokeStyle = opts.color;
  ctx.globalAlpha = opts.opacity;
  ctx.lineCap = opts.pixel ? "square" : "round";
  ctx.lineJoin = opts.pixel ? "miter" : "round";
  ctx.lineWidth = Math.max(1, opts.size);
  ctx.beginPath();
  ctx.moveTo(from.x, from.y);
  ctx.lineTo(to.x, to.y);
  ctx.stroke();
  ctx.restore();
}

export function floodFill(
  id: string,
  w: number,
  h: number,
  x: number,
  y: number,
  color: string,
  opacity: number,
) {
  const c = getPixelCanvas(id, w, h);
  const ctx = c.getContext("2d")!;
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const data = img.data;
  const sx = Math.max(0, Math.min(c.width - 1, Math.floor(x)));
  const sy = Math.max(0, Math.min(c.height - 1, Math.floor(y)));
  const i0 = (sy * c.width + sx) * 4;
  const tr = data[i0]!;
  const tg = data[i0 + 1]!;
  const tb = data[i0 + 2]!;
  const ta = data[i0 + 3]!;
  const hex = color.replace("#", "");
  const n = hex.length === 3 ? hex.split("").map((ch) => ch + ch).join("") : hex;
  const nr = parseInt(n.slice(0, 2), 16);
  const ng = parseInt(n.slice(2, 4), 16);
  const nb = parseInt(n.slice(4, 6), 16);
  const na = Math.round(opacity * 255);
  if (tr === nr && tg === ng && tb === nb && ta === na) return;
  const stack = [sx, sy];
  const seen = new Uint8Array(c.width * c.height);
  while (stack.length) {
    const cy = stack.pop()!;
    const cx = stack.pop()!;
    if (cx < 0 || cy < 0 || cx >= c.width || cy >= c.height) continue;
    const idx = cy * c.width + cx;
    if (seen[idx]) continue;
    const i = idx * 4;
    if (data[i] !== tr || data[i + 1] !== tg || data[i + 2] !== tb || data[i + 3] !== ta) continue;
    seen[idx] = 1;
    data[i] = nr;
    data[i + 1] = ng;
    data[i + 2] = nb;
    data[i + 3] = na;
    stack.push(cx + 1, cy, cx - 1, cy, cx, cy + 1, cx, cy - 1);
  }
  ctx.putImageData(img, 0, 0);
}

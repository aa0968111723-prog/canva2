import type { Artboard, Fill, FolioDoc, ImageObj, Layer, Stroke, VecObj } from "@/lib/documents/types";
import { PASTEBOARD } from "@/lib/documents/types";
import { artboardSafeRect, framesOf, hasArtboards, pixelKey, unionFrames } from "@/lib/documents/artboards";
import { findAsset } from "@/lib/design/assets";
import { getImagePaint } from "@/lib/editor/image-bank";
import {
  boundsHandles,
  objBounds,
  objWorldBounds,
  polygonVerts,
  rectFromCenter,
  rectFromCorners,
  selectionHandles,
  starVerts,
  unionBounds,
  withAlpha,
  type Pt,
} from "@/lib/editor/geometry";
import { getPixelCanvas, hasPixelCanvas } from "@/lib/editor/pixel-bank";
import type { SnapGuide } from "@/lib/editor/snap";
import { SITE_MODE_META, sourceOfArtboard } from "@/lib/site/source";
import { selectedObjects } from "@/lib/editor/arrange";
import { formatMeasure, type MeasureHud } from "@/lib/editor/measure";
import { boxFillOf, layoutTextObj } from "@/lib/editor/text-layout";

export type View = { zoom: number; panX: number; panY: number; cssW: number; cssH: number; dpr: number };

export type Draft =
  | { kind: "rect"; x: number; y: number; width: number; height: number; corner: number }
  | { kind: "ellipse"; x: number; y: number; width: number; height: number }
  | { kind: "polygon"; x: number; y: number; width: number; height: number; sides: number; star: boolean }
  | { kind: "line"; x: number; y: number; x2: number; y2: number }
  | { kind: "path"; points: { x: number; y: number }[]; closed: boolean }
  | { kind: "marquee"; x: number; y: number; width: number; height: number; mode?: "intersect" | "contain" }
  | { kind: "slice"; x: number; y: number; width: number; height: number };

export function shapeDraft(
  tool: string,
  a: Pt,
  b: Pt,
  constrain: boolean,
  center: boolean,
  sides: number,
  corner: number,
): Draft {
  const r = center ? rectFromCenter(a, b, constrain) : rectFromCorners(a, b, constrain, false);
  if (tool === "ellipse") return { kind: "ellipse", ...r };
  if (tool === "polygon") return { kind: "polygon", ...r, sides, star: false };
  if (tool === "star") return { kind: "polygon", ...r, sides, star: true };
  if (tool === "line") return { kind: "line", x: a.x, y: a.y, x2: b.x, y2: b.y };
  if (tool === "slice") return { kind: "slice", ...r };
  if (tool === "move" || tool === "marquee" || tool === "crop") {
    return { kind: "marquee", ...r, mode: b.x < a.x ? "intersect" : "contain" };
  }
  return { kind: "rect", ...r, corner };
}

function applyFill(ctx: CanvasRenderingContext2D, fill: Fill, bx: number, by: number, bw: number, bh: number) {
  if (fill.kind === "none") {
    ctx.fillStyle = "transparent";
    return false;
  }
  if (fill.kind === "solid") {
    ctx.fillStyle = withAlpha(fill.color, fill.opacity);
    return true;
  }
  if (fill.kind === "linear") {
    const ang = (fill.angle * Math.PI) / 180;
    const cx = bx + bw / 2;
    const cy = by + bh / 2;
    const r = Math.hypot(bw, bh) / 2;
    const g = ctx.createLinearGradient(
      cx - Math.cos(ang) * r,
      cy - Math.sin(ang) * r,
      cx + Math.cos(ang) * r,
      cy + Math.sin(ang) * r,
    );
    for (const s of fill.stops) g.addColorStop(s.offset, withAlpha(s.color, s.opacity));
    ctx.fillStyle = g;
    return true;
  }
  const cx = bx + bw / 2;
  const cy = by + bh / 2;
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(bw, bh) / 2);
  for (const s of fill.stops) g.addColorStop(s.offset, withAlpha(s.color, s.opacity));
  ctx.fillStyle = g;
  return true;
}

function applyStroke(ctx: CanvasRenderingContext2D, stroke: Stroke) {
  if (stroke.width <= 0 || stroke.opacity <= 0) return false;
  ctx.strokeStyle = withAlpha(stroke.color, stroke.opacity);
  ctx.lineWidth = stroke.width;
  ctx.lineCap = stroke.cap;
  ctx.lineJoin = stroke.join;
  if (stroke.dash.length) ctx.setLineDash(stroke.dash);
  else ctx.setLineDash([]);
  return true;
}

function traceRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rr <= 0) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function traceObj(ctx: CanvasRenderingContext2D, obj: VecObj) {
  if (obj.type === "rect" || obj.type === "slice") {
    traceRect(ctx, obj.x, obj.y, obj.width, obj.height, obj.type === "rect" ? obj.corner : 0);
    return;
  }
  if (obj.type === "ellipse") {
    ctx.beginPath();
    ctx.ellipse(obj.x + obj.width / 2, obj.y + obj.height / 2, Math.max(0.5, obj.width / 2), Math.max(0.5, obj.height / 2), 0, 0, Math.PI * 2);
    return;
  }
  if (obj.type === "line") {
    ctx.beginPath();
    ctx.moveTo(obj.x, obj.y);
    ctx.lineTo(obj.x2, obj.y2);
    return;
  }
  if (obj.type === "path") {
    ctx.beginPath();
    obj.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    if (obj.closed) ctx.closePath();
    return;
  }
  if (obj.type === "polygon") {
    const verts = obj.star ? starVerts(obj) : polygonVerts(obj);
    ctx.beginPath();
    verts.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    ctx.closePath();
    return;
  }
  if (obj.type === "text") {
    const b = objBounds(obj);
    ctx.beginPath();
    ctx.rect(obj.x, obj.y, obj.width, b.height);
    return;
  }
  if (obj.type === "group") {
    ctx.beginPath();
    ctx.rect(obj.x, obj.y, obj.width, obj.height);
    return;
  }
  if (obj.type === "image") {
    traceRect(ctx, obj.x, obj.y, obj.width, obj.height, obj.corner);
  }
}

function paintObject(ctx: CanvasRenderingContext2D, obj: VecObj, slices: boolean, hideTextId?: string | null, doc?: FolioDoc) {
  if (!obj.visible) return;
  if (obj.type === "slice" && !slices) return;
  ctx.save();
  ctx.globalAlpha *= obj.opacity;
  if (obj.rotation) {
    const b = objBounds(obj);
    ctx.translate(b.x + b.width / 2, b.y + b.height / 2);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-(b.x + b.width / 2), -(b.y + b.height / 2));
  }
  if (obj.type === "text") {
    paintText(ctx, obj, hideTextId === obj.id);
    ctx.restore();
    return;
  }
  if (obj.type === "group") {
    for (const c of obj.children) paintObject(ctx, c, slices, hideTextId, doc);
    ctx.restore();
    return;
  }
  if (obj.type === "slice") {
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = "rgba(197,204,214,0.9)";
    ctx.lineWidth = 1;
    ctx.strokeRect(obj.x, obj.y, obj.width, obj.height);
    ctx.restore();
    return;
  }
  if (obj.type === "image") {
    paintImage(ctx, obj, doc);
    ctx.restore();
    return;
  }
  const b = objBounds(obj);
  const shadow = obj.shadow && obj.shadow.opacity > 0 ? obj.shadow : null;
  if (shadow) {
    ctx.save();
    ctx.shadowOffsetX = shadow.dx;
    ctx.shadowOffsetY = shadow.dy;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowColor = withAlpha(shadow.color, shadow.opacity);
    traceObj(ctx, obj);
    if (applyFill(ctx, obj.fill, b.x, b.y, b.width, b.height) && obj.type !== "line") ctx.fill();
    ctx.restore();
    traceObj(ctx, obj);
    if (applyStroke(ctx, obj.stroke)) ctx.stroke();
    ctx.restore();
    return;
  }
  traceObj(ctx, obj);
  if (applyFill(ctx, obj.fill, b.x, b.y, b.width, b.height) && obj.type !== "line") ctx.fill();
  traceObj(ctx, obj);
  if (applyStroke(ctx, obj.stroke)) ctx.stroke();
  ctx.restore();
}

function paperFillRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, background: string) {
  if (background === "transparent") {
    const s = 16;
    for (let yy = y; yy < y + h; yy += s) {
      for (let xx = x; xx < x + w; xx += s) {
        ctx.fillStyle = ((xx - x) / s + (yy - y) / s) % 2 === 0 ? "#d9d6cf" : "#efece4";
        ctx.fillRect(xx, yy, Math.min(s, x + w - xx), Math.min(s, y + h - yy));
      }
    }
    return;
  }
  ctx.fillStyle = background;
  ctx.fillRect(x, y, w, h);
}

function paintSheet(ctx: CanvasRenderingContext2D, f: Artboard, zoom: number, selected: boolean, hole?: boolean) {
  if (hole) {
    ctx.save();
    ctx.globalCompositeOperation = "destination-out";
    ctx.fillStyle = "#000";
    ctx.fillRect(f.x, f.y, f.width, f.height);
    ctx.restore();
  } else {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.4)";
    ctx.shadowBlur = 28 / zoom;
    ctx.shadowOffsetY = 10 / zoom;
    paperFillRect(ctx, f.x, f.y, f.width, f.height, f.background);
    ctx.restore();
  }
  ctx.save();
  ctx.strokeStyle = selected ? "rgba(197,204,214,0.95)" : "rgba(0,0,0,0.18)";
  ctx.lineWidth = (selected ? 2 : 1) / zoom;
  ctx.strokeRect(f.x, f.y, f.width, f.height);
  ctx.restore();
}

function paintPixelLayer(ctx: CanvasRenderingContext2D, layer: Layer, doc: FolioDoc) {
  if (hasArtboards(doc)) {
    for (const ab of doc.artboards ?? []) {
      const key = pixelKey(layer.id, ab.id);
      if (hasPixelCanvas(key)) ctx.drawImage(getPixelCanvas(key, ab.width, ab.height), ab.x, ab.y);
    }
    return;
  }
  if (hasPixelCanvas(layer.id)) ctx.drawImage(getPixelCanvas(layer.id, doc.width, doc.height), 0, 0);
}

function paintGlyphLine(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  letterSpacing: number,
  fill: boolean,
  stroke: boolean,
) {
  if (!letterSpacing) {
    if (stroke) ctx.strokeText(text, x, y);
    if (fill) ctx.fillText(text, x, y);
    return;
  }
  let cx = x;
  const align = ctx.textAlign;
  const chars = [...text];
  if (align === "center" || align === "right") {
    const total = chars.reduce((w, ch, i) => w + ctx.measureText(ch).width + (i < chars.length - 1 ? letterSpacing : 0), 0);
    cx = align === "center" ? x - total / 2 : x - total;
    ctx.textAlign = "left";
  }
  for (let i = 0; i < chars.length; i++) {
    const ch = chars[i]!;
    if (stroke) ctx.strokeText(ch, cx, y);
    if (fill) ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + letterSpacing;
  }
  ctx.textAlign = align;
}

function paintText(ctx: CanvasRenderingContext2D, obj: Extract<VecObj, { type: "text" }>, hideGlyphs: boolean) {
  const b = objBounds(obj);
  const box = boxFillOf(obj);
  if (box && applyFill(ctx, box, obj.x, obj.y, obj.width, b.height)) {
    ctx.fillRect(obj.x, obj.y, obj.width, b.height);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(obj.x, obj.y, obj.width, b.height);
  ctx.clip();
  const layout = layoutTextObj(obj);
  const shadow = obj.shadow && obj.shadow.opacity > 0 ? obj.shadow : null;
  if (shadow) {
    ctx.shadowOffsetX = shadow.dx;
    ctx.shadowOffsetY = shadow.dy;
    ctx.shadowBlur = shadow.blur;
    ctx.shadowColor = withAlpha(shadow.color, shadow.opacity);
  }
  ctx.font = `${obj.fontWeight} ${obj.fontSize}px ${obj.fontFamily}, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`;
  ctx.textBaseline = "top";
  ctx.textAlign = "left";
  const doFill = !hideGlyphs && applyFill(ctx, obj.fill, obj.x, obj.y, obj.width, b.height);
  const doStroke = !hideGlyphs && applyStroke(ctx, obj.stroke);
  if (doStroke) {
    ctx.lineJoin = "round";
    ctx.miterLimit = 2;
  }
  if (doFill || doStroke) {
    for (const ln of layout.lines) {
      if (ln.mark) paintGlyphLine(ctx, ln.mark, obj.x, obj.y + ln.y, obj.letterSpacing, doFill, doStroke);
      paintGlyphLine(ctx, ln.text, obj.x + ln.x, obj.y + ln.y, obj.letterSpacing, doFill, doStroke);
    }
  }
  ctx.restore();
}

function paintImage(ctx: CanvasRenderingContext2D, obj: ImageObj, doc?: FolioDoc) {
  const asset = doc ? findAsset(doc, obj.assetId) : null;
  const paint = asset ? getImagePaint(asset, obj) : null;
  ctx.save();
  ctx.beginPath();
  if (obj.mask === "circle") {
    ctx.ellipse(obj.x + obj.width / 2, obj.y + obj.height / 2, Math.max(0.5, obj.width / 2), Math.max(0.5, obj.height / 2), 0, 0, Math.PI * 2);
  } else {
    traceRect(ctx, obj.x, obj.y, obj.width, obj.height, obj.corner);
  }
  ctx.clip();
  if (paint) {
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(paint, obj.x, obj.y, obj.width, obj.height);
  } else {
    ctx.fillStyle = "rgba(197,204,214,0.18)";
    ctx.fillRect(obj.x, obj.y, obj.width, obj.height);
    ctx.strokeStyle = "rgba(197,204,214,0.7)";
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1;
    ctx.strokeRect(obj.x + 0.5, obj.y + 0.5, Math.max(0, obj.width - 1), Math.max(0, obj.height - 1));
    ctx.setLineDash([]);
    if (obj.width > 48 && obj.height > 24) {
      ctx.fillStyle = "rgba(197,204,214,0.85)";
      ctx.font = `${Math.min(13, obj.height / 3)}px "Instrument Sans", sans-serif`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(asset ? "載入中" : "缺少素材", obj.x + obj.width / 2, obj.y + obj.height / 2);
    }
  }
  ctx.restore();
  if (applyStroke(ctx, obj.stroke)) {
    ctx.beginPath();
    if (obj.mask === "circle") {
      ctx.ellipse(obj.x + obj.width / 2, obj.y + obj.height / 2, Math.max(0.5, obj.width / 2), Math.max(0.5, obj.height / 2), 0, 0, Math.PI * 2);
    } else {
      traceRect(ctx, obj.x, obj.y, obj.width, obj.height, obj.corner);
    }
    ctx.stroke();
  }
}

function paintLayer(ctx: CanvasRenderingContext2D, layer: Layer, doc: FolioDoc, slices: boolean, hideTextId?: string | null) {
  if (!layer.visible) return;
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  if (layer.kind === "pixel") paintPixelLayer(ctx, layer, doc);
  else for (const obj of layer.objects) paintObject(ctx, obj, slices, hideTextId, doc);
  ctx.restore();
}

function paintLabels(ctx: CanvasRenderingContext2D, doc: FolioDoc, frames: Artboard[], selectedId: string | null, zoom: number) {
  ctx.save();
  ctx.font = `${12 / zoom}px "Instrument Sans", sans-serif`;
  ctx.textBaseline = "bottom";
  ctx.textAlign = "left";
  for (const f of frames) {
    if (!f.name) continue;
    ctx.fillStyle = f.id === selectedId ? "#ececec" : "#9a9aa2";
    const src = sourceOfArtboard(doc, f);
    const suffix = src ? `  · ${SITE_MODE_META[src.mode].short}` : f.sourceUrl ? "  · 網站" : "";
    ctx.fillText(`${f.name}${suffix}`, f.x, f.y - 8 / zoom);
  }
  ctx.restore();
}

function paintGrid(ctx: CanvasRenderingContext2D, frames: Artboard[], zoom: number, size: number) {
  const step = Math.max(4, size);
  ctx.save();
  ctx.strokeStyle = "rgba(22,22,24,0.14)";
  ctx.lineWidth = 1 / zoom;
  for (const f of frames) {
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.width, f.height);
    ctx.clip();
    for (let x = f.x; x <= f.x + f.width + 0.5; x += step) {
      ctx.beginPath();
      ctx.moveTo(x, f.y);
      ctx.lineTo(x, f.y + f.height);
      ctx.stroke();
    }
    for (let y = f.y; y <= f.y + f.height + 0.5; y += step) {
      ctx.beginPath();
      ctx.moveTo(f.x, y);
      ctx.lineTo(f.x + f.width, y);
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

function paintCenterGuides(ctx: CanvasRenderingContext2D, frames: Artboard[], zoom: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(197,204,214,0.38)";
  ctx.lineWidth = 1 / zoom;
  ctx.setLineDash([6 / zoom, 5 / zoom]);
  for (const f of frames) {
    const mx = f.x + f.width / 2;
    const my = f.y + f.height / 2;
    ctx.beginPath();
    ctx.moveTo(mx, f.y);
    ctx.lineTo(mx, f.y + f.height);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(f.x, my);
    ctx.lineTo(f.x + f.width, my);
    ctx.stroke();
    const safe = artboardSafeRect(f);
    ctx.strokeStyle = "rgba(197,204,214,0.22)";
    ctx.strokeRect(safe.x, safe.y, safe.width, safe.height);
    ctx.strokeStyle = "rgba(197,204,214,0.38)";
  }
  ctx.restore();
}

function paintArtboardHandles(ctx: CanvasRenderingContext2D, f: Artboard, zoom: number) {
  const hs = 8 / zoom;
  ctx.save();
  ctx.strokeStyle = "rgba(197,204,214,0.95)";
  ctx.fillStyle = "#ececec";
  ctx.lineWidth = 1 / zoom;
  const c = { x: f.x + f.width / 2, y: f.y + f.height / 2 };
  const pts = [
    [f.x, f.y],
    [f.x + f.width, f.y],
    [f.x, f.y + f.height],
    [f.x + f.width, f.y + f.height],
    [c.x, f.y],
    [c.x, f.y + f.height],
    [f.x, c.y],
    [f.x + f.width, c.y],
  ];
  for (const [x, y] of pts) {
    ctx.fillRect(x! - hs / 2, y! - hs / 2, hs, hs);
    ctx.strokeRect(x! - hs / 2, y! - hs / 2, hs, hs);
  }
  ctx.restore();
}

function paintDraft(ctx: CanvasRenderingContext2D, draft: Draft, zoom: number) {
  ctx.save();
  const contain = draft.kind === "marquee" && draft.mode === "contain";
  ctx.strokeStyle = "rgba(197,204,214,0.9)";
  ctx.fillStyle = contain ? "rgba(197,204,214,0.06)" : "rgba(197,204,214,0.14)";
  ctx.lineWidth = 1 / zoom;
  if (contain) ctx.setLineDash([4 / zoom, 3 / zoom]);
  if (draft.kind === "path") {
    ctx.beginPath();
    draft.points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
    if (draft.closed) ctx.closePath();
    ctx.stroke();
    ctx.restore();
    return;
  }
  if (draft.kind === "line") {
    ctx.beginPath();
    ctx.moveTo(draft.x, draft.y);
    ctx.lineTo(draft.x2, draft.y2);
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.fillRect(draft.x, draft.y, draft.width, draft.height);
  ctx.strokeRect(draft.x, draft.y, draft.width, draft.height);
  ctx.restore();
}

function paintBox(ctx: CanvasRenderingContext2D, obj: VecObj, zoom: number, withHandles: boolean, handlePx = 8) {
  const b = objBounds(obj);
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  ctx.save();
  if (obj.rotation) {
    ctx.translate(c.x, c.y);
    ctx.rotate((obj.rotation * Math.PI) / 180);
    ctx.translate(-c.x, -c.y);
  }
  ctx.strokeRect(b.x, b.y, b.width, b.height);
  ctx.restore();
  if (!withHandles) return;
  paintHandleSet(ctx, selectionHandles(obj, zoom), zoom, handlePx);
}

function paintHandleSet(
  ctx: CanvasRenderingContext2D,
  handles: { name: string; pt: { x: number; y: number } }[],
  zoom: number,
  handlePx = 8,
) {
  const hs = handlePx / zoom;
  const top = handles.find((x) => x.name === "n");
  const rot = handles.find((x) => x.name === "rotate");
  if (top && rot) {
    ctx.beginPath();
    ctx.moveTo(top.pt.x, top.pt.y);
    ctx.lineTo(rot.pt.x, rot.pt.y);
    ctx.stroke();
  } else if (rot) {
    const mid = handles.find((x) => x.name === "start") ?? handles.find((x) => x.name === "end");
    if (mid) {
      ctx.beginPath();
      ctx.moveTo(mid.pt.x, mid.pt.y);
      ctx.lineTo(rot.pt.x, rot.pt.y);
      ctx.stroke();
    }
  }
  if (rot) {
    ctx.beginPath();
    ctx.arc(rot.pt.x, rot.pt.y, 5 / zoom, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
  }
  for (const h of handles) {
    if (h.name === "rotate") continue;
    ctx.beginPath();
    if (h.name === "start" || h.name === "end") {
      ctx.arc(h.pt.x, h.pt.y, 5 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      ctx.fillRect(h.pt.x - hs / 2, h.pt.y - hs / 2, hs, hs);
      ctx.strokeRect(h.pt.x - hs / 2, h.pt.y - hs / 2, hs, hs);
    }
  }
}

function paintSelection(ctx: CanvasRenderingContext2D, doc: FolioDoc, ids: string[], zoom: number, handlePx = 8) {
  if (!ids.length) return;
  ctx.save();
  ctx.strokeStyle = "rgba(197,204,214,0.95)";
  ctx.fillStyle = "#ececec";
  ctx.lineWidth = 1 / zoom;
  const selected: VecObj[] = selectedObjects(doc, ids);
  if (selected.length > 1) {
    for (const obj of selected) paintBox(ctx, obj, zoom, false, handlePx);
    const u = unionBounds(selected.map(objWorldBounds));
    ctx.strokeRect(u.x, u.y, u.width, u.height);
    paintHandleSet(ctx, boundsHandles(u, zoom), zoom, handlePx);
  } else if (selected[0]) {
    paintBox(ctx, selected[0], zoom, true, handlePx);
  }
  ctx.restore();
}

function paintMeasure(ctx: CanvasRenderingContext2D, measure: MeasureHud, zoom: number) {
  const text = formatMeasure(measure);
  const font = Math.max(10 / zoom, 11 / zoom);
  ctx.save();
  ctx.font = `${font}px "IBM Plex Mono", ui-monospace, monospace`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  const w = ctx.measureText(text).width;
  const padX = 7 / zoom;
  const padY = 5 / zoom;
  const x = measure.at.x;
  const y = measure.at.y + 16 / zoom;
  ctx.fillStyle = "rgba(12,12,14,0.9)";
  const left = x - w / 2 - padX;
  const top = y - font / 2 - padY;
  const bw = w + padX * 2;
  const bh = font + padY * 2;
  const r = 4 / zoom;
  ctx.beginPath();
  ctx.moveTo(left + r, top);
  ctx.lineTo(left + bw - r, top);
  ctx.quadraticCurveTo(left + bw, top, left + bw, top + r);
  ctx.lineTo(left + bw, top + bh - r);
  ctx.quadraticCurveTo(left + bw, top + bh, left + bw - r, top + bh);
  ctx.lineTo(left + r, top + bh);
  ctx.quadraticCurveTo(left, top + bh, left, top + bh - r);
  ctx.lineTo(left, top + r);
  ctx.quadraticCurveTo(left, top, left + r, top);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = "#ececec";
  ctx.fillText(text, x, y);
  ctx.restore();
}

function paintNodes(ctx: CanvasRenderingContext2D, points: { x: number; y: number }[], zoom: number) {
  const hs = 8 / zoom;
  ctx.save();
  ctx.fillStyle = "#ececec";
  ctx.strokeStyle = "#0c0c0e";
  ctx.lineWidth = 1 / zoom;
  for (const p of points) {
    ctx.fillRect(p.x - hs / 2, p.y - hs / 2, hs, hs);
    ctx.strokeRect(p.x - hs / 2, p.y - hs / 2, hs, hs);
  }
  ctx.restore();
}

function paintSnapGuides(ctx: CanvasRenderingContext2D, guides: SnapGuide[], view: View) {
  ctx.save();
  const pad = 4000;
  for (const g of guides) {
    if (g.kind === "space" && g.a != null && g.b != null) {
      const mid = ((g.span0 ?? 0) + (g.span1 ?? 0)) / 2;
      ctx.strokeStyle = "rgba(232, 168, 124, 0.95)";
      ctx.lineWidth = 1 / view.zoom;
      ctx.beginPath();
      if (g.axis === "x") {
        ctx.moveTo(g.a, mid);
        ctx.lineTo(g.b, mid);
        ctx.moveTo(g.a, mid - 4 / view.zoom);
        ctx.lineTo(g.a, mid + 4 / view.zoom);
        ctx.moveTo(g.b, mid - 4 / view.zoom);
        ctx.lineTo(g.b, mid + 4 / view.zoom);
      } else {
        ctx.moveTo(mid, g.a);
        ctx.lineTo(mid, g.b);
        ctx.moveTo(mid - 4 / view.zoom, g.a);
        ctx.lineTo(mid + 4 / view.zoom, g.a);
        ctx.moveTo(mid - 4 / view.zoom, g.b);
        ctx.lineTo(mid + 4 / view.zoom, g.b);
      }
      ctx.stroke();
      continue;
    }
    ctx.strokeStyle = "rgba(197,204,214,0.75)";
    ctx.lineWidth = 1 / view.zoom;
    ctx.beginPath();
    if (g.axis === "x") {
      ctx.moveTo(g.at, -view.panY / view.zoom - pad);
      ctx.lineTo(g.at, (view.cssH - view.panY) / view.zoom + pad);
    } else {
      ctx.moveTo(-view.panX / view.zoom - pad, g.at);
      ctx.lineTo((view.cssW - view.panX) / view.zoom + pad, g.at);
    }
    ctx.stroke();
  }
  ctx.restore();
}

export function drawWorkspace(
  ctx: CanvasRenderingContext2D,
  doc: FolioDoc,
  view: View,
  opts: {
    selectedIds: string[];
    selectedArtboardId?: string | null;
    draft?: Draft | null;
    showSlices?: boolean;
    preview?: boolean;
    nodePoints?: { x: number; y: number }[] | null;
    snapGuides?: SnapGuide[];
    showGrid?: boolean;
    showGuides?: boolean;
    gridSize?: number;
    measure?: MeasureHud | null;
    handlePx?: number;
    editingTextId?: string | null;
  },
) {
  const { cssW, cssH, dpr, zoom, panX, panY } = view;
  const boards = hasArtboards(doc);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, cssW, cssH);
  ctx.fillStyle = boards ? PASTEBOARD : "#0c0c0e";
  ctx.fillRect(0, 0, cssW, cssH);

  ctx.save();
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);

  const frames = framesOf(doc);
  if (boards) {
    for (const f of frames) {
      const src = sourceOfArtboard(doc, f);
      const hole = !!src;
      paintSheet(ctx, f, zoom, f.id === opts.selectedArtboardId, hole);
    }
  } else {
    const page = frames[0]!;
    paintSheet(ctx, page, zoom, false);
    ctx.beginPath();
    ctx.rect(page.x, page.y, page.width, page.height);
    ctx.clip();
  }

  if (opts.showGrid && !opts.preview) paintGrid(ctx, frames, zoom, opts.gridSize ?? 16);
  if (opts.showGuides && !opts.preview) paintCenterGuides(ctx, frames, zoom);

  for (const layer of doc.layers) paintLayer(ctx, layer, doc, !!opts.showSlices, opts.editingTextId);
  ctx.restore();

  ctx.save();
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);
  if (boards && !opts.preview) paintLabels(ctx, doc, frames, opts.selectedArtboardId ?? null, zoom);
  if (opts.draft) paintDraft(ctx, opts.draft, zoom);
  if (!opts.preview) {
    if (opts.selectedArtboardId && boards && !opts.selectedIds.length) {
      const f = frames.find((a) => a.id === opts.selectedArtboardId);
      if (f) paintArtboardHandles(ctx, f, zoom);
    }
    paintSelection(ctx, doc, opts.selectedIds, zoom, opts.handlePx ?? 8);
    if (opts.nodePoints) paintNodes(ctx, opts.nodePoints, zoom);
    if (opts.snapGuides?.length) paintSnapGuides(ctx, opts.snapGuides, view);
    if (opts.measure) paintMeasure(ctx, opts.measure, zoom);
  }
  ctx.restore();
}

export function rasterizeRegion(
  doc: FolioDoc,
  frame: { id?: string; x: number; y: number; width: number; height: number; background?: string },
  scale: number,
  background?: string,
): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.round(frame.width * scale));
  c.height = Math.max(1, Math.round(frame.height * scale));
  const ctx = c.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.translate(-frame.x, -frame.y);
  const bg = background ?? frame.background ?? doc.background;
  if (bg === "transparent") ctx.clearRect(frame.x, frame.y, frame.width, frame.height);
  else {
    ctx.fillStyle = bg;
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
  }
  ctx.beginPath();
  ctx.rect(frame.x, frame.y, frame.width, frame.height);
  ctx.clip();
  const fid = frame.id;
  const scoped = !!fid && fid !== "__page__";
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    ctx.save();
    ctx.globalAlpha *= layer.opacity;
    if (layer.kind === "pixel") paintPixelLayer(ctx, layer, doc);
    else {
      for (const obj of layer.objects) {
        if (obj.type === "slice") continue;
        if (scoped && obj.artboardId !== fid) continue;
        paintObject(ctx, obj, false, null, doc);
      }
    }
    ctx.restore();
  }
  return c;
}

export function rasterizeDoc(doc: FolioDoc, maxEdge = 480, background?: string): HTMLCanvasElement {
  if (hasArtboards(doc)) {
    const u = unionFrames(doc);
    const pad = Math.max(40, Math.round(Math.max(u.width, u.height) * 0.06));
    const frame = { x: u.x - pad, y: u.y - pad, width: u.width + pad * 2, height: u.height + pad * 2 };
    const scale = Math.min(1, maxEdge / Math.max(frame.width, frame.height));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(frame.width * scale));
    c.height = Math.max(1, Math.round(frame.height * scale));
    const ctx = c.getContext("2d")!;
    ctx.scale(scale, scale);
    ctx.translate(-frame.x, -frame.y);
    ctx.fillStyle = PASTEBOARD;
    ctx.fillRect(frame.x, frame.y, frame.width, frame.height);
    for (const f of doc.artboards ?? []) paintSheet(ctx, f, 1 / scale, false);
    for (const layer of doc.layers) paintLayer(ctx, layer, doc, false);
    return c;
  }
  const scale = Math.min(1, maxEdge / Math.max(doc.width, doc.height));
  return rasterizeRegion(
    doc,
    { x: 0, y: 0, width: doc.width, height: doc.height, background: doc.background },
    scale,
    background,
  );
}

export function thumbnailDataUrl(doc: FolioDoc): string {
  return rasterizeDoc(doc, 480).toDataURL("image/jpeg", 0.82);
}

export { pathBounds } from "@/lib/editor/geometry";

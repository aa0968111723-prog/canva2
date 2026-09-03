import type { Artboard, Fill, FolioDoc, Layer, Stroke, VecObj } from "@/lib/documents/types";
import { PASTEBOARD } from "@/lib/documents/types";
import { framesOf, hasArtboards, pixelKey, unionFrames } from "@/lib/documents/artboards";
import { objBounds, polygonVerts, starVerts, withAlpha } from "@/lib/editor/geometry";
import { getPixelCanvas, hasPixelCanvas } from "@/lib/editor/pixel-bank";
import type { SnapGuide } from "@/lib/editor/snap";

export type View = { zoom: number; panX: number; panY: number; cssW: number; cssH: number; dpr: number };

export type Draft =
  | { kind: "rect"; x: number; y: number; width: number; height: number; corner: number }
  | { kind: "ellipse"; x: number; y: number; width: number; height: number }
  | { kind: "polygon"; x: number; y: number; width: number; height: number; sides: number; star: boolean }
  | { kind: "line"; x: number; y: number; x2: number; y2: number }
  | { kind: "path"; points: { x: number; y: number }[]; closed: boolean }
  | { kind: "marquee"; x: number; y: number; width: number; height: number }
  | { kind: "slice"; x: number; y: number; width: number; height: number };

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
    ctx.beginPath();
    ctx.rect(obj.x, obj.y, obj.width, obj.fontSize * obj.lineHeight * (obj.text.split("\n").length || 1));
    return;
  }
  if (obj.type === "group") {
    ctx.beginPath();
    ctx.rect(obj.x, obj.y, obj.width, obj.height);
  }
}

function paintObject(ctx: CanvasRenderingContext2D, obj: VecObj, slices: boolean) {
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
    ctx.font = `${obj.fontWeight} ${obj.fontSize}px ${obj.fontFamily}, sans-serif`;
    ctx.textBaseline = "top";
    ctx.textAlign = obj.align;
    const x =
      obj.align === "center" ? obj.x + obj.width / 2 : obj.align === "right" ? obj.x + obj.width : obj.x;
    if (applyFill(ctx, obj.fill, obj.x, obj.y, obj.width, obj.fontSize)) {
      obj.text.split("\n").forEach((ln, i) => {
        ctx.fillText(ln, x, obj.y + i * obj.fontSize * obj.lineHeight);
      });
    }
    ctx.restore();
    return;
  }
  if (obj.type === "group") {
    for (const c of obj.children) paintObject(ctx, c, slices);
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
  const b = objBounds(obj);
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

function paintSheet(ctx: CanvasRenderingContext2D, f: Artboard, zoom: number, selected: boolean) {
  ctx.save();
  ctx.shadowColor = "rgba(0,0,0,0.4)";
  ctx.shadowBlur = 28 / zoom;
  ctx.shadowOffsetY = 10 / zoom;
  paperFillRect(ctx, f.x, f.y, f.width, f.height, f.background);
  ctx.restore();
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

function paintLayer(ctx: CanvasRenderingContext2D, layer: Layer, doc: FolioDoc, slices: boolean) {
  if (!layer.visible) return;
  ctx.save();
  ctx.globalAlpha *= layer.opacity;
  if (layer.kind === "pixel") paintPixelLayer(ctx, layer, doc);
  else for (const obj of layer.objects) paintObject(ctx, obj, slices);
  ctx.restore();
}

function paintLabels(ctx: CanvasRenderingContext2D, frames: Artboard[], selectedId: string | null, zoom: number) {
  ctx.save();
  ctx.font = `${12 / zoom}px "Instrument Sans", sans-serif`;
  ctx.textBaseline = "bottom";
  ctx.textAlign = "left";
  for (const f of frames) {
    if (!f.name) continue;
    ctx.fillStyle = f.id === selectedId ? "#ececec" : "#9a9aa2";
    ctx.fillText(f.name, f.x, f.y - 8 / zoom);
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
  ctx.strokeStyle = "rgba(197,204,214,0.9)";
  ctx.fillStyle = "rgba(197,204,214,0.12)";
  ctx.lineWidth = 1 / zoom;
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

function paintSelection(ctx: CanvasRenderingContext2D, doc: FolioDoc, ids: string[], zoom: number) {
  ctx.save();
  ctx.strokeStyle = "rgba(197,204,214,0.95)";
  ctx.fillStyle = "#ececec";
  ctx.lineWidth = 1 / zoom;
  const hs = 8 / zoom;
  for (const l of doc.layers) {
    for (const obj of l.objects) {
      if (!ids.includes(obj.id)) continue;
      const b = objBounds(obj);
      ctx.strokeRect(b.x, b.y, b.width, b.height);
      const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
      const pts = [
        [b.x, b.y],
        [b.x + b.width, b.y],
        [b.x, b.y + b.height],
        [b.x + b.width, b.y + b.height],
        [c.x, b.y],
        [c.x, b.y + b.height],
        [b.x, c.y],
        [b.x + b.width, c.y],
      ];
      for (const [x, y] of pts) {
        ctx.fillRect(x! - hs / 2, y! - hs / 2, hs, hs);
        ctx.strokeRect(x! - hs / 2, y! - hs / 2, hs, hs);
      }
      ctx.beginPath();
      ctx.moveTo(c.x, b.y);
      ctx.lineTo(c.x, b.y - 18 / zoom);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(c.x, b.y - 18 / zoom, 5 / zoom, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
  }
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
  ctx.strokeStyle = "rgba(197,204,214,0.7)";
  ctx.lineWidth = 1 / view.zoom;
  const pad = 4000;
  for (const g of guides) {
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
    for (const f of frames) paintSheet(ctx, f, zoom, f.id === opts.selectedArtboardId);
  } else {
    const page = frames[0]!;
    paintSheet(ctx, page, zoom, false);
    ctx.beginPath();
    ctx.rect(page.x, page.y, page.width, page.height);
    ctx.clip();
  }

  if (opts.showGrid && !opts.preview) paintGrid(ctx, frames, zoom, opts.gridSize ?? 16);
  if (opts.showGuides && !opts.preview) paintCenterGuides(ctx, frames, zoom);

  for (const layer of doc.layers) paintLayer(ctx, layer, doc, !!opts.showSlices);
  ctx.restore();

  ctx.save();
  ctx.translate(panX, panY);
  ctx.scale(zoom, zoom);
  if (boards && !opts.preview) paintLabels(ctx, frames, opts.selectedArtboardId ?? null, zoom);
  if (opts.draft) paintDraft(ctx, opts.draft, zoom);
  if (!opts.preview) {
    if (opts.selectedArtboardId && boards) {
      const f = frames.find((a) => a.id === opts.selectedArtboardId);
      if (f) paintArtboardHandles(ctx, f, zoom);
    }
    paintSelection(ctx, doc, opts.selectedIds, zoom);
    if (opts.nodePoints) paintNodes(ctx, opts.nodePoints, zoom);
    if (opts.snapGuides?.length) paintSnapGuides(ctx, opts.snapGuides, view);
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
        paintObject(ctx, obj, false);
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

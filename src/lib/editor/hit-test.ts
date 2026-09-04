import type { Artboard, FolioDoc, PathObj, VecObj } from "@/lib/documents/types";
import {
  dist,
  nearSegment,
  objBounds,
  objCenter,
  pointInPolygon,
  rotatePt,
  selectionHandles,
  boundsHandles,
  applyBoundsResize,
  vertsFor,
  type Bounds,
  type HandleName,
  type Pt,
} from "@/lib/editor/geometry";

export type Handle = HandleName | "body" | "node";

function localPoint(obj: VecObj, world: Pt): Pt {
  const c = objCenter(obj);
  if (!obj.rotation) return world;
  return rotatePt(world, c, (-obj.rotation * Math.PI) / 180);
}

export function handleHitRadius(obj: VecObj, zoom: number, pointer: "fine" | "coarse" = "fine") {
  const b = objBounds(obj);
  const shortest = Math.min(Math.abs(b.width) || 1, Math.abs(b.height) || 1);
  const css = pointer === "coarse" ? 18 : 8;
  const minCss = pointer === "coarse" ? 10 : 3;
  return Math.min(css / zoom, Math.max(minCss / zoom, shortest * 0.16));
}

export function boundsHandleHitRadius(b: Bounds, zoom: number, pointer: "fine" | "coarse" = "fine") {
  const shortest = Math.min(Math.abs(b.width) || 1, Math.abs(b.height) || 1);
  const css = pointer === "coarse" ? 18 : 8;
  const minCss = pointer === "coarse" ? 10 : 3;
  return Math.min(css / zoom, Math.max(minCss / zoom, shortest * 0.16));
}

function inflate(b: Bounds, p: number): Bounds {
  return { x: b.x - p, y: b.y - p, width: b.width + p * 2, height: b.height + p * 2 };
}

function inBounds(p: Pt, b: Bounds) {
  return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.width && p.y <= b.y + b.height;
}

export function hitObject(obj: VecObj, world: Pt, zoom: number, opts?: { includeLocked?: boolean }): boolean {
  if (!obj.visible) return false;
  if (obj.locked && !opts?.includeLocked) return false;
  const p = localPoint(obj, world);
  const thresh = 8 / zoom;
  if (obj.type === "group") {
    for (const child of obj.children) {
      if (hitObject(child, p, zoom, opts)) return true;
    }
    return inBounds(p, inflate(objBounds(obj), thresh * 0.2));
  }
  if (obj.type === "line") {
    return nearSegment(p, { x: obj.x, y: obj.y }, { x: obj.x2, y: obj.y2 }, thresh);
  }
  if (obj.type === "path") {
    if (obj.closed && obj.points.length > 2 && pointInPolygon(p, obj.points)) return true;
    for (let i = 1; i < obj.points.length; i++) {
      if (nearSegment(p, obj.points[i - 1]!, obj.points[i]!, thresh)) return true;
    }
    if (obj.closed && obj.points.length > 1) {
      return nearSegment(p, obj.points[obj.points.length - 1]!, obj.points[0]!, thresh);
    }
    return false;
  }
  if (obj.type === "ellipse") {
    const cx = obj.x + obj.width / 2;
    const cy = obj.y + obj.height / 2;
    const rx = obj.width / 2 || 1;
    const ry = obj.height / 2 || 1;
    const nx = (p.x - cx) / rx;
    const ny = (p.y - cy) / ry;
    return nx * nx + ny * ny <= 1;
  }
  if (obj.type === "polygon") return pointInPolygon(p, vertsFor(obj));
  return inBounds(p, inflate(objBounds(obj), thresh * 0.2));
}

export function hitTestDoc(doc: FolioDoc, world: Pt, zoom: number): { layerId: string; obj: VecObj } | null {
  for (let li = doc.layers.length - 1; li >= 0; li--) {
    const layer = doc.layers[li]!;
    if (!layer.visible || layer.locked || layer.kind !== "vector") continue;
    for (let oi = layer.objects.length - 1; oi >= 0; oi--) {
      const obj = layer.objects[oi]!;
      if (hitObject(obj, world, zoom, { includeLocked: true })) return { layerId: layer.id, obj };
    }
  }
  return null;
}

function closestHandle(handles: { name: HandleName; pt: Pt }[], world: Pt, radius: number): HandleName | null {
  let best: { name: HandleName; d: number } | null = null;
  for (const h of handles) {
    const d = dist(world, h.pt);
    if (d <= radius && (!best || d < best.d)) best = { name: h.name, d };
  }
  return best?.name ?? null;
}

export function hitHandle(obj: VecObj, world: Pt, zoom: number, pointer: "fine" | "coarse" = "fine"): Handle | null {
  const named = closestHandle(selectionHandles(obj, zoom), world, handleHitRadius(obj, zoom, pointer));
  if (named) return named;
  if (hitObject(obj, world, zoom, { includeLocked: true })) return "body";
  return null;
}

export function hitBoundsHandle(b: Bounds, world: Pt, zoom: number, pointer: "fine" | "coarse" = "fine"): HandleName | null {
  return closestHandle(boundsHandles(b, zoom), world, boundsHandleHitRadius(b, zoom, pointer));
}

export function hitPathNode(obj: PathObj, world: Pt, zoom: number): number {
  const t = 10 / zoom;
  for (let i = 0; i < obj.points.length; i++) {
    if (dist(world, obj.points[i]!) <= t) return i;
  }
  return -1;
}

export function hitArtboardHandle(frame: Artboard, world: Pt, zoom: number): Handle | null {
  const t = 14 / zoom;
  const c = { x: frame.x + frame.width / 2, y: frame.y + frame.height / 2 };
  const handles: [Handle, Pt][] = [
    ["nw", { x: frame.x, y: frame.y }],
    ["ne", { x: frame.x + frame.width, y: frame.y }],
    ["sw", { x: frame.x, y: frame.y + frame.height }],
    ["se", { x: frame.x + frame.width, y: frame.y + frame.height }],
    ["n", { x: c.x, y: frame.y }],
    ["s", { x: c.x, y: frame.y + frame.height }],
    ["w", { x: frame.x, y: c.y }],
    ["e", { x: frame.x + frame.width, y: c.y }],
  ];
  for (const [name, pt] of handles) {
    if (dist(world, pt) <= t) return name;
  }
  return null;
}

export function applyHandleResize(b: Bounds, handle: Handle, local: Pt, keepRatio: boolean, fromCenter = false): Bounds {
  return applyBoundsResize(b, handle, local, keepRatio, fromCenter);
}

export function applyArtboardHandle(frame: Artboard, handle: Handle, world: Pt): Artboard {
  const next = applyHandleResize(
    { x: frame.x, y: frame.y, width: frame.width, height: frame.height },
    handle,
    world,
    false,
  );
  return { ...frame, x: next.x, y: next.y, width: Math.max(8, next.width), height: Math.max(8, next.height) };
}

import type { Artboard, FolioDoc, PathObj, VecObj } from "@/lib/documents/types";
import {
  dist,
  nearSegment,
  objBounds,
  objCenter,
  pointInPolygon,
  rotatePt,
  vertsFor,
  type Bounds,
  type Pt,
} from "@/lib/editor/geometry";

export type Handle = "body" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se" | "rotate" | "node";

function localPoint(obj: VecObj, world: Pt): Pt {
  const c = objCenter(obj);
  if (!obj.rotation) return world;
  return rotatePt(world, c, -obj.rotation);
}

function inflate(b: Bounds, p: number): Bounds {
  return { x: b.x - p, y: b.y - p, width: b.width + p * 2, height: b.height + p * 2 };
}

function inBounds(p: Pt, b: Bounds) {
  return p.x >= b.x && p.y >= b.y && p.x <= b.x + b.width && p.y <= b.y + b.height;
}

export function hitObject(obj: VecObj, world: Pt, zoom: number): boolean {
  if (!obj.visible || obj.locked) return false;
  const p = localPoint(obj, world);
  const thresh = 8 / zoom;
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
      if (hitObject(obj, world, zoom)) return { layerId: layer.id, obj };
    }
  }
  return null;
}

export function hitHandle(obj: VecObj, world: Pt, zoom: number): Handle | null {
  const b = objBounds(obj);
  const t = 10 / zoom;
  const c = objCenter(obj);
  const handles: [Handle, Pt][] = [
    ["nw", { x: b.x, y: b.y }],
    ["ne", { x: b.x + b.width, y: b.y }],
    ["sw", { x: b.x, y: b.y + b.height }],
    ["se", { x: b.x + b.width, y: b.y + b.height }],
    ["n", { x: c.x, y: b.y }],
    ["s", { x: c.x, y: b.y + b.height }],
    ["w", { x: b.x, y: c.y }],
    ["e", { x: b.x + b.width, y: c.y }],
    ["rotate", { x: c.x, y: b.y - 18 / zoom }],
  ];
  for (const [name, pt] of handles) {
    if (dist(world, pt) <= t) return name;
  }
  if (hitObject(obj, world, zoom)) return "body";
  return null;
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
  if (fromCenter) {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    let hw = b.width / 2;
    let hh = b.height / 2;
    if (handle.includes("e") || handle.includes("w")) hw = Math.abs(local.x - cx);
    if (handle.includes("n") || handle.includes("s")) hh = Math.abs(local.y - cy);
    return { x: cx - hw, y: cy - hh, width: Math.max(1, hw * 2), height: Math.max(1, hh * 2) };
  }
  let { x, y, width, height } = b;
  if (handle.includes("e")) width = local.x - x;
  if (handle.includes("s")) height = local.y - y;
  if (handle.includes("w")) {
    width = x + width - local.x;
    x = local.x;
  }
  if (handle.includes("n")) {
    height = y + height - local.y;
    y = local.y;
  }
  if (keepRatio) {
    const r = b.height / (b.width || 1);
    if (handle === "n" || handle === "s") width = height / (r || 1);
    else height = width * r;
  }
  return { x, y, width: Math.max(8, width), height: Math.max(8, height) };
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

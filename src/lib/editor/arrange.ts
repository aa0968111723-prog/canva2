import type { FolioDoc, VecObj } from "@/lib/documents/types";
import { walkObjects } from "@/lib/commands/walk";
import { objWorldBounds, scaleObj, type Bounds } from "@/lib/editor/geometry";

export type AlignEdge = "left" | "right" | "top" | "bottom" | "hcenter" | "vcenter";

export function selectedObjects(doc: FolioDoc, ids: string[]): VecObj[] {
  const set = new Set(ids);
  const out: VecObj[] = [];
  walkObjects(doc, (h) => {
    if (set.has(h.obj.id)) out.push(h.obj);
  });
  return out;
}

export function alignDeltas(objs: VecObj[], edge: AlignEdge, frame?: Bounds): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();
  const free = objs.filter((o) => !o.locked);
  if (!free.length) return map;
  const boundsAll = objs.map((o) => ({ o, b: objWorldBounds(o) }));
  const bounds = free.map((o) => ({ o, b: objWorldBounds(o) }));
  const box = frame ?? (() => {
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    for (const { b } of boundsAll) {
      minX = Math.min(minX, b.x);
      minY = Math.min(minY, b.y);
      maxX = Math.max(maxX, b.x + b.width);
      maxY = Math.max(maxY, b.y + b.height);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  })();
  for (const { o, b } of bounds) {
    let x = 0,
      y = 0;
    if (edge === "left") x = box.x - b.x;
    if (edge === "right") x = box.x + box.width - (b.x + b.width);
    if (edge === "hcenter") x = box.x + box.width / 2 - (b.x + b.width / 2);
    if (edge === "top") y = box.y - b.y;
    if (edge === "bottom") y = box.y + box.height - (b.y + b.height);
    if (edge === "vcenter") y = box.y + box.height / 2 - (b.y + b.height / 2);
    map.set(o.id, { x, y });
  }
  return map;
}

export function distributeDeltas(objs: VecObj[], axis: "h" | "v"): Map<string, { x: number; y: number }> {
  const map = new Map<string, { x: number; y: number }>();
  const free = objs.filter((o) => !o.locked);
  if (free.length < 3) return map;
  const items = free.map((o) => ({ o, b: objWorldBounds(o) }));
  items.sort((a, b) => (axis === "h" ? a.b.x - b.b.x : a.b.y - b.b.y));
  const first = items[0]!;
  const last = items[items.length - 1]!;
  const span =
    axis === "h"
      ? last.b.x + last.b.width - first.b.x - items.reduce((s, i) => s + i.b.width, 0)
      : last.b.y + last.b.height - first.b.y - items.reduce((s, i) => s + i.b.height, 0);
  const gap = span / (items.length - 1);
  let cursor = axis === "h" ? first.b.x : first.b.y;
  for (const it of items) {
    if (axis === "h") {
      map.set(it.o.id, { x: cursor - it.b.x, y: 0 });
      cursor += it.b.width + gap;
    } else {
      map.set(it.o.id, { x: 0, y: cursor - it.b.y });
      cursor += it.b.height + gap;
    }
  }
  return map;
}

export type MatchSizeAxis = "w" | "h" | "both";

export function matchSizeObjects(objs: VecObj[], axis: MatchSizeAxis): VecObj[] {
  const free = objs.filter((o) => !o.locked);
  if (free.length < 2) return [];
  const key = free[free.length - 1]!;
  const kb = objWorldBounds(key);
  const out: VecObj[] = [];
  for (const o of free) {
    if (o.id === key.id) continue;
    const b = objWorldBounds(o);
    const sx = axis === "h" ? 1 : kb.width / (b.width || 1);
    const sy = axis === "w" ? 1 : kb.height / (b.height || 1);
    if (Math.abs(sx - 1) < 1e-6 && Math.abs(sy - 1) < 1e-6) continue;
    out.push(scaleObj(o, sx, sy, { x: b.x, y: b.y }));
  }
  return out;
}
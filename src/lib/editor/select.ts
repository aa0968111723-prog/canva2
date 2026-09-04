import type { FolioDoc } from "@/lib/documents/types";
import { boundsContains, boundsIntersect, objCenter, objWorldBounds, pointInPolygon, type Bounds, type Pt } from "@/lib/editor/geometry";

export type MarqueeMode = "intersect" | "contain";

export function marqueeMode(start: Pt, current: Pt): MarqueeMode {
  return current.x < start.x ? "intersect" : "contain";
}

export function objectsInRect(doc: FolioDoc, rect: Bounds, mode: MarqueeMode = "intersect"): string[] {
  if (rect.width <= 0 || rect.height <= 0) return [];
  const ids: string[] = [];
  for (const l of doc.layers) {
    if (!l.visible || l.locked || l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (!o.visible || o.locked) continue;
      const b = objWorldBounds(o);
      const hit = mode === "contain" ? boundsContains(rect, b) : boundsIntersect(b, rect);
      if (hit) ids.push(o.id);
    }
  }
  return ids;
}

export function objectsInPolygon(doc: FolioDoc, verts: Pt[]): string[] {
  if (verts.length < 3) return [];
  const ids: string[] = [];
  for (const l of doc.layers) {
    if (!l.visible || l.locked || l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (!o.visible || o.locked) continue;
      if (pointInPolygon(objCenter(o), verts)) ids.push(o.id);
    }
  }
  return ids;
}

export function selectableOnArtboard(doc: FolioDoc, artboardId: string | null): string[] {
  const ids: string[] = [];
  for (const l of doc.layers) {
    if (!l.visible || l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (!o.visible) continue;
      if (artboardId && o.artboardId && o.artboardId !== artboardId) continue;
      ids.push(o.id);
    }
  }
  return ids;
}

export function marqueeTooSmall(rect: Bounds, zoom: number) {
  return rect.width * zoom < 4 && rect.height * zoom < 4;
}

export function toolUsesMarquee(tool: string) {
  return tool === "move" || tool === "marquee" || tool === "crop";
}

export function toggleSelectIds(current: string[], hit: string) {
  return current.includes(hit) ? current.filter((id) => id !== hit) : [...current, hit];
}

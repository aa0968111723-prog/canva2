import type { FolioDoc } from "@/lib/documents/types";
import { framesOf } from "@/lib/documents/artboards";
import { objBounds, type Bounds, type Pt } from "@/lib/editor/geometry";

export type SnapGuide = { axis: "x" | "y"; at: number };

const THRESH = 8;

export function snapPoint(doc: FolioDoc, p: Pt, zoom: number, excludeIds: string[], includeFrames = true): Pt {
  const t = THRESH / zoom;
  const xs: number[] = [];
  const ys: number[] = [];
  if (includeFrames) {
    for (const f of framesOf(doc)) {
      xs.push(f.x, f.x + f.width / 2, f.x + f.width);
      ys.push(f.y, f.y + f.height / 2, f.y + f.height);
    }
  }
  for (const l of doc.layers) {
    if (l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (excludeIds.includes(o.id)) continue;
      const b = objBounds(o);
      xs.push(b.x, b.x + b.width / 2, b.x + b.width);
      ys.push(b.y, b.y + b.height / 2, b.y + b.height);
    }
  }
  let x = p.x;
  let y = p.y;
  let bestX = t;
  let bestY = t;
  for (const v of xs) {
    const d = Math.abs(p.x - v);
    if (d < bestX) {
      bestX = d;
      x = v;
    }
  }
  for (const v of ys) {
    const d = Math.abs(p.y - v);
    if (d < bestY) {
      bestY = d;
      y = v;
    }
  }
  return { x, y };
}

export function snapBounds(
  doc: FolioDoc,
  b: Bounds,
  zoom: number,
  excludeIds: string[],
  includeFrames = true,
): { bounds: Bounds; guides: SnapGuide[] } {
  const tl = snapPoint(doc, { x: b.x, y: b.y }, zoom, excludeIds, includeFrames);
  const br = snapPoint(doc, { x: b.x + b.width, y: b.y + b.height }, zoom, excludeIds, includeFrames);
  const dx = Math.abs(tl.x - b.x) <= Math.abs(br.x - (b.x + b.width)) ? tl.x - b.x : br.x - (b.x + b.width);
  const dy = Math.abs(tl.y - b.y) <= Math.abs(br.y - (b.y + b.height)) ? tl.y - b.y : br.y - (b.y + b.height);
  const guides: SnapGuide[] = [];
  if (Math.abs(dx) < THRESH / zoom) guides.push({ axis: "x", at: b.x + dx });
  if (Math.abs(dy) < THRESH / zoom) guides.push({ axis: "y", at: b.y + dy });
  return { bounds: { ...b, x: b.x + dx, y: b.y + dy }, guides };
}

export function constrain45(dx: number, dy: number): Pt {
  if (Math.abs(dx) > Math.abs(dy) * 2) return { x: dx, y: 0 };
  if (Math.abs(dy) > Math.abs(dx) * 2) return { x: 0, y: dy };
  const s = Math.max(Math.abs(dx), Math.abs(dy));
  return { x: Math.sign(dx) * s, y: Math.sign(dy) * s };
}

export function constrainAngle15(ang: number) {
  const step = Math.PI / 12;
  return Math.round(ang / step) * step;
}

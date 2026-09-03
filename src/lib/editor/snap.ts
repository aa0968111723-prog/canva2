import type { FolioDoc } from "@/lib/documents/types";
import { artboardSafeRect, framesOf } from "@/lib/documents/artboards";
import { objWorldBounds, type Bounds, type Pt } from "@/lib/editor/geometry";

export type SnapGuide = { axis: "x" | "y"; at: number };

const THRESH = 8;

function collectAxes(doc: FolioDoc, excludeIds: string[], includeFrames: boolean) {
  const xs: number[] = [];
  const ys: number[] = [];
  if (includeFrames) {
    for (const f of framesOf(doc)) {
      xs.push(f.x, f.x + f.width / 2, f.x + f.width);
      ys.push(f.y, f.y + f.height / 2, f.y + f.height);
      const safe = artboardSafeRect(f);
      xs.push(safe.x, safe.x + safe.width / 2, safe.x + safe.width);
      ys.push(safe.y, safe.y + safe.height / 2, safe.y + safe.height);
    }
  }
  const skip = new Set(excludeIds);
  for (const l of doc.layers) {
    if (l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (skip.has(o.id) || !o.visible) continue;
      const b = objWorldBounds(o);
      xs.push(b.x, b.x + b.width / 2, b.x + b.width);
      ys.push(b.y, b.y + b.height / 2, b.y + b.height);
    }
  }
  return { xs, ys };
}

function nearest(value: number, candidates: number[], thresh: number) {
  let best = thresh;
  let at = value;
  for (const v of candidates) {
    const d = Math.abs(value - v);
    if (d < best) {
      best = d;
      at = v;
    }
  }
  return { at, delta: at - value, hit: best < thresh };
}

export function snapPoint(doc: FolioDoc, p: Pt, zoom: number, excludeIds: string[], includeFrames = true): Pt {
  const t = THRESH / zoom;
  const { xs, ys } = collectAxes(doc, excludeIds, includeFrames);
  const x = nearest(p.x, xs, t);
  const y = nearest(p.y, ys, t);
  return { x: x.hit ? x.at : p.x, y: y.hit ? y.at : p.y };
}

export function snapBounds(
  doc: FolioDoc,
  b: Bounds,
  zoom: number,
  excludeIds: string[],
  includeFrames = true,
): { bounds: Bounds; guides: SnapGuide[] } {
  const t = THRESH / zoom;
  const { xs, ys } = collectAxes(doc, excludeIds, includeFrames);
  const left = nearest(b.x, xs, t);
  const right = nearest(b.x + b.width, xs, t);
  const cx = nearest(b.x + b.width / 2, xs, t);
  const top = nearest(b.y, ys, t);
  const bottom = nearest(b.y + b.height, ys, t);
  const cy = nearest(b.y + b.height / 2, ys, t);
  const xCand = [left, right, cx].filter((c) => c.hit).sort((a, b2) => Math.abs(a.delta) - Math.abs(b2.delta));
  const yCand = [top, bottom, cy].filter((c) => c.hit).sort((a, b2) => Math.abs(a.delta) - Math.abs(b2.delta));
  const dx = xCand[0]?.delta ?? 0;
  const dy = yCand[0]?.delta ?? 0;
  const guides: SnapGuide[] = [];
  if (xCand[0]) guides.push({ axis: "x", at: xCand[0].at });
  if (yCand[0]) guides.push({ axis: "y", at: yCand[0].at });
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

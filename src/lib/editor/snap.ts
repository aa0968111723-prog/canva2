import type { FolioDoc } from "@/lib/documents/types";
import { artboardSafeRect, framesOf } from "@/lib/documents/artboards";
import { boundsOverlapAxis, objWorldBounds, type Bounds, type Pt } from "@/lib/editor/geometry";

export type SnapGuide = {
  axis: "x" | "y";
  at: number;
  kind?: "align" | "space";
  a?: number;
  b?: number;
  span0?: number;
  span1?: number;
};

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

function otherBounds(doc: FolioDoc, excludeIds: string[]): Bounds[] {
  const skip = new Set(excludeIds);
  const out: Bounds[] = [];
  for (const l of doc.layers) {
    if (l.kind !== "vector") continue;
    for (const o of l.objects) {
      if (skip.has(o.id) || !o.visible) continue;
      out.push(objWorldBounds(o));
    }
  }
  return out;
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

function pairGaps(others: Bounds[], axis: "x" | "y") {
  const gaps: { a: number; b: number; gap: number; span0: number; span1: number }[] = [];
  const perp = axis === "x" ? "y" : "x";
  for (let i = 0; i < others.length; i++) {
    for (let j = 0; j < others.length; j++) {
      if (i === j) continue;
      const p = others[i]!;
      const q = others[j]!;
      if (!boundsOverlapAxis(p, q, perp, 4)) continue;
      const p1 = axis === "x" ? p.x + p.width : p.y + p.height;
      const q0 = axis === "x" ? q.x : q.y;
      const gap = q0 - p1;
      if (gap <= 1) continue;
      const span0 = axis === "x" ? Math.max(p.y, q.y) : Math.max(p.x, q.x);
      const span1 = axis === "x" ? Math.min(p.y + p.height, q.y + q.height) : Math.min(p.x + p.width, q.x + q.width);
      gaps.push({ a: p1, b: q0, gap, span0, span1 });
    }
  }
  return gaps;
}

export function snapSpacing(moving: Bounds, others: Bounds[], thresh: number): { dx: number; dy: number; guides: SnapGuide[] } {
  let dx = 0;
  let dy = 0;
  let bestX = thresh;
  let bestY = thresh;
  const guides: SnapGuide[] = [];
  const gapsX = pairGaps(others, "x");
  const gapsY = pairGaps(others, "y");

  const consider = (
    axis: "x" | "y",
    delta: number,
    guide: SnapGuide,
  ) => {
    const ad = Math.abs(delta);
    if (ad > (axis === "x" ? bestX : bestY) || ad > thresh) return;
    if (axis === "x") {
      bestX = ad;
      dx = delta;
      const next = guides.filter((g) => g.axis !== "x");
      next.push(guide);
      guides.splice(0, guides.length, ...next);
    } else {
      bestY = ad;
      dy = delta;
      const next = guides.filter((g) => g.axis !== "y");
      next.push(guide);
      guides.splice(0, guides.length, ...next);
    }
  };

  for (const o of others) {
    if (boundsOverlapAxis(moving, o, "y", 8)) {
      for (const g of gapsX) {
        const right = o.x + o.width + g.gap - moving.x;
        consider("x", right, {
          axis: "x",
          at: o.x + o.width,
          kind: "space",
          a: o.x + o.width,
          b: o.x + o.width + g.gap,
          span0: Math.max(moving.y, o.y),
          span1: Math.min(moving.y + moving.height, o.y + o.height),
        });
        const left = o.x - g.gap - (moving.x + moving.width);
        consider("x", left, {
          axis: "x",
          at: o.x,
          kind: "space",
          a: o.x - g.gap,
          b: o.x,
          span0: Math.max(moving.y, o.y),
          span1: Math.min(moving.y + moving.height, o.y + o.height),
        });
      }
    }
    if (boundsOverlapAxis(moving, o, "x", 8)) {
      for (const g of gapsY) {
        const below = o.y + o.height + g.gap - moving.y;
        consider("y", below, {
          axis: "y",
          at: o.y + o.height,
          kind: "space",
          a: o.y + o.height,
          b: o.y + o.height + g.gap,
          span0: Math.max(moving.x, o.x),
          span1: Math.min(moving.x + moving.width, o.x + o.width),
        });
        const above = o.y - g.gap - (moving.y + moving.height);
        consider("y", above, {
          axis: "y",
          at: o.y,
          kind: "space",
          a: o.y - g.gap,
          b: o.y,
          span0: Math.max(moving.x, o.x),
          span1: Math.min(moving.x + moving.width, o.x + o.width),
        });
      }
    }
  }

  for (const g of gapsX) {
    const mid = (g.a + g.b) / 2;
    consider("x", mid - (moving.x + moving.width / 2), {
      axis: "x",
      at: mid,
      kind: "space",
      a: g.a,
      b: g.b,
      span0: g.span0,
      span1: g.span1,
    });
  }
  for (const g of gapsY) {
    const mid = (g.a + g.b) / 2;
    consider("y", mid - (moving.y + moving.height / 2), {
      axis: "y",
      at: mid,
      kind: "space",
      a: g.a,
      b: g.b,
      span0: g.span0,
      span1: g.span1,
    });
  }

  return { dx, dy, guides };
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
  if (xCand[0]) guides.push({ axis: "x", at: xCand[0].at, kind: "align" });
  if (yCand[0]) guides.push({ axis: "y", at: yCand[0].at, kind: "align" });
  const shifted = { ...b, x: b.x + dx, y: b.y + dy };
  const space = snapSpacing(shifted, otherBounds(doc, excludeIds), t);
  const next = { ...shifted, x: shifted.x + space.dx, y: shifted.y + space.dy };
  if (space.dx) {
    const filtered = guides.filter((g) => g.axis !== "x");
    guides.splice(0, guides.length, ...filtered, ...space.guides.filter((g) => g.axis === "x"));
  } else if (space.guides.some((g) => g.axis === "x" && g.kind === "space")) {
    /* keep align */
  }
  if (space.dy) {
    const filtered = guides.filter((g) => g.axis !== "y");
    guides.splice(0, guides.length, ...filtered, ...space.guides.filter((g) => g.axis === "y"));
  }
  return { bounds: next, guides };
}

export function snapResizedBounds(
  next: Bounds,
  handle: string,
  doc: FolioDoc,
  zoom: number,
  excludeIds: string[],
): { bounds: Bounds; guides: SnapGuide[] } {
  const t = THRESH / zoom;
  const { xs, ys } = collectAxes(doc, excludeIds, true);
  const b = { ...next };
  const guides: SnapGuide[] = [];
  const snapEdge = (value: number, axis: "x" | "y", apply: (at: number) => void) => {
    const hit = nearest(value, axis === "x" ? xs : ys, t);
    if (!hit.hit) return;
    apply(hit.at);
    guides.push({ axis, at: hit.at, kind: "align" });
  };
  if (handle.includes("w") || handle === "start") {
    snapEdge(b.x, "x", (at) => {
      b.width += b.x - at;
      b.x = at;
    });
  }
  if (handle.includes("e") || handle === "end") {
    snapEdge(b.x + b.width, "x", (at) => {
      b.width = Math.max(1, at - b.x);
    });
  }
  if (handle.includes("n")) {
    snapEdge(b.y, "y", (at) => {
      b.height += b.y - at;
      b.y = at;
    });
  }
  if (handle.includes("s")) {
    snapEdge(b.y + b.height, "y", (at) => {
      b.height = Math.max(1, at - b.y);
    });
  }
  return { bounds: b, guides };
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

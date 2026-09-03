import type { PathObj } from "@/lib/documents/types";
import { dist, type Pt } from "@/lib/editor/geometry";

export function smoothPoints(points: Pt[], closed: boolean): Pt[] {
  if (points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const out: Pt[] = [];
  const n = points.length;
  for (let i = 0; i < n; i++) {
    const prev = points[i === 0 ? (closed ? n - 1 : i) : i - 1]!;
    const cur = points[i]!;
    const next = points[i === n - 1 ? (closed ? 0 : i) : i + 1]!;
    out.push({ x: (prev.x + cur.x * 2 + next.x) / 4, y: (prev.y + cur.y * 2 + next.y) / 4 });
  }
  return out;
}

export function stabilizePoint(prev: Pt, next: Pt, amount: number): Pt {
  const a = Math.max(0, Math.min(0.95, amount));
  return { x: prev.x * a + next.x * (1 - a), y: prev.y * a + next.y * (1 - a) };
}

export function sculptPath(obj: PathObj, world: Pt, radius: number): PathObj {
  const points = obj.points.map((p) => {
    const d = dist(p, world);
    if (d > radius || d === 0) return p;
    const k = 1 - d / radius;
    return { ...p, x: p.x + (world.x - p.x) * k * 0.35, y: p.y + (world.y - p.y) * k * 0.35 };
  });
  return { ...obj, points };
}

import type { Pt } from "@/lib/editor/geometry";

export type MeasureHud =
  | { kind: "delta"; dx: number; dy: number; at: Pt }
  | { kind: "size"; width: number; height: number; at: Pt }
  | { kind: "angle"; deg: number; at: Pt };

export function formatMeasure(m: MeasureHud) {
  if (m.kind === "delta") return `${Math.round(m.dx)} × ${Math.round(m.dy)}`;
  if (m.kind === "size") return `${Math.round(m.width)} × ${Math.round(m.height)}`;
  const deg = ((m.deg % 360) + 360) % 360;
  return `${Math.round(deg)}°`;
}

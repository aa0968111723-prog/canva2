export type Unit = "px" | "mm" | "in";

export function unitToPx(value: number, unit: Unit, dpi: number): number {
  if (unit === "px") return value;
  if (unit === "in") return value * dpi;
  return (value / 25.4) * dpi;
}

export function pxToUnit(px: number, unit: Unit, dpi: number): number {
  if (unit === "px") return px;
  if (unit === "in") return px / dpi;
  return (px / dpi) * 25.4;
}

export function roundPx(n: number): number {
  return Math.max(1, Math.round(n));
}

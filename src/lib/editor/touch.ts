import type { Pt } from "@/lib/editor/geometry";

export const DRAG_THRESHOLD_MOUSE = 3;
export const DRAG_THRESHOLD_TOUCH = 12;
export const DOUBLE_TAP_MS = 400;
export const DOUBLE_TAP_PX = 35;
export const HOLD_MS = 500;

export function dragThreshold(pointerType?: string) {
  return pointerType === "touch" ? DRAG_THRESHOLD_TOUCH : DRAG_THRESHOLD_MOUSE;
}

export function movedPastThreshold(origin: Pt, current: Pt, pointerType?: string) {
  const t = dragThreshold(pointerType);
  return Math.hypot(current.x - origin.x, current.y - origin.y) >= t;
}

export type TapStamp = { id: string; t: number; x: number; y: number };

export function isDoubleTap(prev: TapStamp | null, next: TapStamp, pointerType?: string) {
  if (!prev || prev.id !== next.id) return false;
  if (next.t - prev.t > DOUBLE_TAP_MS || next.t - prev.t < 40) return false;
  const max = pointerType === "touch" ? DOUBLE_TAP_PX : 12;
  return Math.hypot(next.x - prev.x, next.y - prev.y) <= max;
}

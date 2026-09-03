import { clamp, type Pt } from "@/lib/editor/geometry";

export type ViewState = { zoom: number; panX: number; panY: number };

export type HostRect = { left: number; top: number; width: number; height: number };

export function clientToLocal(client: Pt, host: HostRect): Pt {
  return { x: client.x - host.left, y: client.y - host.top };
}

export function clientToWorld(client: Pt, host: HostRect, view: ViewState): Pt {
  const local = clientToLocal(client, host);
  return { x: (local.x - view.panX) / view.zoom, y: (local.y - view.panY) / view.zoom };
}

export function worldToLocal(world: Pt, view: ViewState): Pt {
  return { x: world.x * view.zoom + view.panX, y: world.y * view.zoom + view.panY };
}

export function worldToClient(world: Pt, host: HostRect, view: ViewState): Pt {
  const local = worldToLocal(world, view);
  return { x: local.x + host.left, y: local.y + host.top };
}

export function zoomAt(local: Pt, view: ViewState, nextZoom: number): ViewState {
  const zoom = clamp(nextZoom, 0.04, 16);
  const wx = (local.x - view.panX) / view.zoom;
  const wy = (local.y - view.panY) / view.zoom;
  return { zoom, panX: local.x - wx * zoom, panY: local.y - wy * zoom };
}

export type PinchStart = ViewState & { dist: number };

export function pinchView(start: PinchStart, a: Pt, b: Pt, host: HostRect): ViewState {
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const factor = dist / (start.dist || 1);
  const local = clientToLocal(mid, host);
  return zoomAt(local, { zoom: start.zoom, panX: start.panX, panY: start.panY }, start.zoom * factor);
}

export function isTwoFingerGesture(pointerCount: number) {
  return pointerCount >= 2;
}

export function shouldCancelDrawForPinch(pointerCount: number, drawing: boolean) {
  return drawing && pointerCount >= 2;
}

import { clamp, type Bounds, type Pt } from "@/lib/editor/geometry";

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

export type PinchStart = ViewState & { dist: number; midX: number; midY: number };

export function capturePinch(a: Pt, b: Pt, view: ViewState): PinchStart {
  return {
    zoom: view.zoom,
    panX: view.panX,
    panY: view.panY,
    dist: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    midX: (a.x + b.x) / 2,
    midY: (a.y + b.y) / 2,
  };
}

export function pinchView(start: PinchStart, a: Pt, b: Pt, host: HostRect): ViewState {
  const dist = Math.hypot(a.x - b.x, a.y - b.y);
  const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  const factor = dist / (start.dist || 1);
  const zoom = clamp(start.zoom * factor, 0.04, 16);
  const origin = clientToLocal({ x: start.midX, y: start.midY }, host);
  const worldX = (origin.x - start.panX) / start.zoom;
  const worldY = (origin.y - start.panY) / start.zoom;
  const local = clientToLocal(mid, host);
  return { zoom, panX: local.x - worldX * zoom, panY: local.y - worldY * zoom };
}

export function clampView(view: ViewState, content: Bounds, cssW: number, cssH: number, pad = 72): ViewState {
  const zoom = clamp(view.zoom, 0.04, 16);
  const minX = cssW - pad - (content.x + content.width) * zoom;
  const maxX = pad - content.x * zoom;
  const minY = cssH - pad - (content.y + content.height) * zoom;
  const maxY = pad - content.y * zoom;
  return {
    zoom,
    panX: clamp(view.panX, Math.min(minX, maxX), Math.max(minX, maxX)),
    panY: clamp(view.panY, Math.min(minY, maxY), Math.max(minY, maxY)),
  };
}

export function isTwoFingerGesture(pointerCount: number) {
  return pointerCount >= 2;
}

export function shouldCancelDrawForPinch(pointerCount: number, drawing: boolean) {
  return drawing && pointerCount >= 2;
}

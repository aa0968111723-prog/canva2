import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  capturePinch,
  clientToWorld,
  clampView,
  isTwoFingerGesture,
  pinchView,
  shouldCancelDrawForPinch,
  worldToClient,
  zoomAt,
} from "@/lib/editor/coords";
import { dragThreshold, isDoubleTap, movedPastThreshold } from "@/lib/editor/touch";

const host = { left: 24, top: 80, width: 390, height: 640 };

describe("touch coords", () => {
  it("two fingers cancel an in-progress draw and start a pinch", () => {
    assert.equal(isTwoFingerGesture(1), false);
    assert.equal(isTwoFingerGesture(2), true);
    assert.equal(shouldCancelDrawForPinch(2, true), true);
    assert.equal(shouldCancelDrawForPinch(1, true), false);
    assert.equal(shouldCancelDrawForPinch(2, false), false);
  });

  it("pinch pans and zooms around the original midpoint in CSS pixels, ignoring DPR", () => {
    const a0 = { x: host.left + 80, y: host.top + 120 };
    const b0 = { x: host.left + 180, y: host.top + 120 };
    const start = capturePinch(a0, b0, { zoom: 1, panX: 10, panY: 20 });
    const a = { x: host.left + 80, y: host.top + 120 };
    const b = { x: host.left + 280, y: host.top + 120 };
    const next = pinchView(start, a, b, host);
    assert.ok(next.zoom > start.zoom);
    const origin = { x: start.midX, y: start.midY };
    const before = clientToWorld(origin, host, start);
    const after = clientToWorld({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, host, next);
    assert.ok(Math.abs(before.x - after.x) < 1e-6);
    assert.ok(Math.abs(before.y - after.y) < 1e-6);
  });

  it("client↔world is independent of devicePixelRatio", () => {
    const view = { zoom: 1.5, panX: 12, panY: 8 };
    const client = { x: host.left + 90, y: host.top + 40 };
    const world = clientToWorld(client, host, view);
    const back = worldToClient(world, host, view);
    assert.ok(Math.abs(back.x - client.x) < 1e-9);
    assert.ok(Math.abs(back.y - client.y) < 1e-9);
    const zoomed = zoomAt({ x: 90, y: 40 }, view, view.zoom * 2);
    const local = { x: 90, y: 40 };
    const w0 = (local.x - view.panX) / view.zoom;
    const w1 = (local.x - zoomed.panX) / zoomed.zoom;
    assert.equal(w0, w1);
  });

  it("uses a larger drag threshold on touch than mouse", () => {
    assert.equal(dragThreshold("mouse"), 3);
    assert.equal(dragThreshold("touch"), 12);
    assert.equal(movedPastThreshold({ x: 0, y: 0 }, { x: 8, y: 0 }, "touch"), false);
    assert.equal(movedPastThreshold({ x: 0, y: 0 }, { x: 8, y: 0 }, "mouse"), true);
  });

  it("double-tap requires same id, short gap, and nearby position", () => {
    const first = { id: "a", t: 1000, x: 40, y: 40 };
    assert.equal(isDoubleTap(first, { id: "a", t: 1280, x: 48, y: 42 }, "touch"), true);
    assert.equal(isDoubleTap(first, { id: "a", t: 1800, x: 48, y: 42 }, "touch"), false);
    assert.equal(isDoubleTap(first, { id: "b", t: 1200, x: 48, y: 42 }, "touch"), false);
    assert.equal(isDoubleTap(first, { id: "a", t: 1200, x: 200, y: 40 }, "touch"), false);
  });

  it("clampView recovers a canvas panned off-screen", () => {
    const next = clampView({ zoom: 0.5, panX: -8000, panY: 9000 }, { x: 0, y: 0, width: 800, height: 600 }, 390, 720, 72);
    const left = next.panX;
    const top = next.panY;
    const right = left + 800 * next.zoom;
    const bottom = top + 600 * next.zoom;
    assert.ok(right >= 72);
    assert.ok(left <= 390 - 72);
    assert.ok(bottom >= 72);
    assert.ok(top <= 720 - 72);
  });
});

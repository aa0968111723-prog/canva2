import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  clientToWorld,
  isTwoFingerGesture,
  pinchView,
  shouldCancelDrawForPinch,
  worldToClient,
  zoomAt,
} from "@/lib/editor/coords";

const host = { left: 24, top: 80, width: 390, height: 640 };

describe("touch coords", () => {
  it("two fingers cancel an in-progress draw and start a pinch", () => {
    assert.equal(isTwoFingerGesture(1), false);
    assert.equal(isTwoFingerGesture(2), true);
    assert.equal(shouldCancelDrawForPinch(2, true), true);
    assert.equal(shouldCancelDrawForPinch(1, true), false);
    assert.equal(shouldCancelDrawForPinch(2, false), false);
  });

  it("pinch pans and zooms around the midpoint in CSS pixels, ignoring DPR", () => {
    const start = { zoom: 1, panX: 10, panY: 20, dist: 100 };
    const a = { x: host.left + 80, y: host.top + 120 };
    const b = { x: host.left + 280, y: host.top + 120 };
    const next = pinchView(start, a, b, host);
    assert.ok(next.zoom > start.zoom);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const before = clientToWorld(mid, host, start);
    const after = clientToWorld(mid, host, next);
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
});

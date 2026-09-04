import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientToWorld, capturePinch, clampView, isTwoFingerGesture, pinchView, shouldCancelDrawForPinch, worldToClient, zoomAt } from "@/lib/editor/coords";

const host = { left: 10, top: 20, width: 400, height: 300 };

describe("coords", () => {
  it("round-trips client ↔ world", () => {
    const view = { zoom: 2, panX: 40, panY: 10 };
    const client = { x: 110, y: 80 };
    const world = clientToWorld(client, host, view);
    const back = worldToClient(world, host, view);
    assert.ok(Math.abs(back.x - client.x) < 1e-9);
    assert.ok(Math.abs(back.y - client.y) < 1e-9);
    assert.equal(world.x, (110 - 10 - 40) / 2);
    assert.equal(world.y, (80 - 20 - 10) / 2);
  });

  it("zoomAt keeps the cursor world point stable", () => {
    const view = { zoom: 1, panX: 0, panY: 0 };
    const local = { x: 100, y: 50 };
    const next = zoomAt(local, view, 2);
    const before = (local.x - view.panX) / view.zoom;
    const after = (local.x - next.panX) / next.zoom;
    assert.equal(before, after);
    assert.equal(next.zoom, 2);
  });

  it("pinchView zooms around the midpoint", () => {
    const a = { x: host.left + 50, y: host.top + 50 };
    const b = { x: host.left + 250, y: host.top + 50 };
    const start = capturePinch(a, { x: a.x + 100, y: a.y }, { zoom: 1, panX: 0, panY: 0 });
    const next = pinchView(start, a, b, host);
    assert.ok(next.zoom > 1);
    assert.equal(isTwoFingerGesture(2), true);
    assert.equal(shouldCancelDrawForPinch(2, true), true);
    assert.equal(shouldCancelDrawForPinch(1, true), false);
  });

  it("two-finger pan keeps zoom and follows the midpoint", () => {
    const a0 = { x: host.left + 80, y: host.top + 80 };
    const b0 = { x: host.left + 180, y: host.top + 80 };
    const start = capturePinch(a0, b0, { zoom: 1.5, panX: 12, panY: 8 });
    const a1 = { x: a0.x + 40, y: a0.y + 10 };
    const b1 = { x: b0.x + 40, y: b0.y + 10 };
    const next = pinchView(start, a1, b1, host);
    assert.ok(Math.abs(next.zoom - start.zoom) < 1e-9);
    assert.ok(Math.abs(next.panX - (start.panX + 40)) < 1e-6);
    assert.ok(Math.abs(next.panY - (start.panY + 10)) < 1e-6);
  });

  it("clampView keeps content intersecting the viewport", () => {
    const content = { x: 0, y: 0, width: 200, height: 200 };
    const lost = clampView({ zoom: 1, panX: 4000, panY: -3000 }, content, 390, 640, 72);
    const left = content.x * lost.zoom + lost.panX;
    const right = left + content.width * lost.zoom;
    const top = content.y * lost.zoom + lost.panY;
    const bottom = top + content.height * lost.zoom;
    assert.ok(right >= 72);
    assert.ok(left <= 390 - 72);
    assert.ok(bottom >= 72);
    assert.ok(top <= 640 - 72);
  });
});

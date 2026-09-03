import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { clientToWorld, isTwoFingerGesture, pinchView, shouldCancelDrawForPinch, worldToClient, zoomAt } from "@/lib/editor/coords";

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
    const start = { zoom: 1, panX: 0, panY: 0, dist: 100 };
    const a = { x: host.left + 50, y: host.top + 50 };
    const b = { x: host.left + 250, y: host.top + 50 };
    const next = pinchView(start, a, b, host);
    assert.ok(next.zoom > 1);
    assert.equal(isTwoFingerGesture(2), true);
    assert.equal(shouldCancelDrawForPinch(2, true), true);
    assert.equal(shouldCancelDrawForPinch(1, true), false);
  });
});

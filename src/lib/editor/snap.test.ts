import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { artboardSafeRect } from "@/lib/documents/artboards";
import { constrain45, snapBounds, snapPoint, snapSpacing } from "@/lib/editor/snap";

describe("snap", () => {
  it("snaps a point to an artboard edge", () => {
    const doc = createDoc({ name: "t", width: 200, height: 100, dpi: 72, unit: "px" });
    doc.artboards = [{ id: "ab", name: "A", x: 0, y: 0, width: 200, height: 100, background: "#fff" }];
    const p = snapPoint(doc, { x: 3, y: 4 }, 1, [], true);
    assert.equal(p.x, 0);
    assert.equal(p.y, 0);
  });

  it("snapBounds shifts to nearest edge and reports guides", () => {
    const doc = createDoc({ name: "t", width: 200, height: 100, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "r", x: 50, y: 0, width: 20, height: 20 })];
    const { bounds, guides } = snapBounds(doc, { x: 48, y: 2, width: 10, height: 10 }, 1, ["moving"], true);
    assert.ok(guides.length >= 1);
    assert.equal(Math.round(bounds.x), 50);
  });

  it("constrain45 locks to axis or 45", () => {
    assert.deepEqual(constrain45(10, 1), { x: 10, y: 0 });
    assert.deepEqual(constrain45(1, 10), { x: 0, y: 10 });
    const d = constrain45(10, 9);
    assert.equal(Math.abs(d.x), Math.abs(d.y));
  });

  it("snaps to the artboard safe area", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const board = { id: "ab", name: "A", x: 0, y: 0, width: 200, height: 200, background: "#fff" };
    doc.artboards = [board];
    const safe = artboardSafeRect(board);
    const p = snapPoint(doc, { x: safe.x + 2, y: safe.y + 2 }, 1, [], true);
    assert.equal(Math.round(p.x), safe.x);
    assert.equal(Math.round(p.y), safe.y);
  });

  it("snaps to a rotated object's world bounds, not its local box", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.artboards = [];
    doc.layers[0]!.objects = [makeRect({ id: "r", x: 0, y: 0, width: 40, height: 20, rotation: 90 })];
    const p = snapPoint(doc, { x: 12, y: 50 }, 1, [], false);
    assert.ok(Math.abs(p.x - 10) < 1);
  });

  it("snapBounds can snap to centers", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    doc.artboards = [{ id: "ab", name: "A", x: 0, y: 0, width: 200, height: 200, background: "#fff" }];
    const { bounds, guides } = snapBounds(doc, { x: 96, y: 90, width: 10, height: 10 }, 1, [], true);
    assert.ok(guides.some((g) => g.axis === "x" && g.at === 100));
    assert.equal(Math.round(bounds.x + bounds.width / 2), 100);
  });

  it("snaps equal spacing copied from a neighboring gap", () => {
    const a = { x: 0, y: 0, width: 10, height: 10 };
    const b = { x: 30, y: 0, width: 10, height: 10 };
    const moving = { x: 52, y: 0, width: 10, height: 10 };
    const { dx, guides } = snapSpacing(moving, [a, b], 8);
    assert.equal(dx, 30 + 10 + 20 - 52);
    assert.ok(guides.some((g) => g.kind === "space" && g.axis === "x"));
  });
});

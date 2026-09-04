import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { formatMeasure } from "@/lib/editor/measure";

describe("measure hud", () => {
  it("formats delta, size and wrapped angle", () => {
    assert.equal(formatMeasure({ kind: "delta", dx: 12.4, dy: -3.6, at: { x: 0, y: 0 } }), "12 × -4");
    assert.equal(formatMeasure({ kind: "size", width: 320.2, height: 180.8, at: { x: 0, y: 0 } }), "320 × 181");
    assert.equal(formatMeasure({ kind: "angle", deg: -30, at: { x: 0, y: 0 } }), "330°");
  });
});

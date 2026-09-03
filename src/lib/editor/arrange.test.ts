import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeRect } from "@/lib/documents/factory";
import { alignDeltas, distributeDeltas } from "@/lib/editor/arrange";

describe("arrange", () => {
  it("aligns left to the leftmost edge", () => {
    const a = makeRect({ id: "a", x: 10, y: 0, width: 10, height: 10 });
    const b = makeRect({ id: "b", x: 40, y: 0, width: 10, height: 10 });
    const d = alignDeltas([a, b], "left");
    assert.equal(d.get("a")?.x, 0);
    assert.equal(d.get("b")?.x, -30);
  });

  it("aligns a single object to a frame", () => {
    const a = makeRect({ id: "a", x: 10, y: 10, width: 10, height: 10 });
    const d = alignDeltas([a], "hcenter", { x: 0, y: 0, width: 100, height: 40 });
    assert.equal(d.get("a")?.x, 35);
  });

  it("distributes three objects horizontally", () => {
    const a = makeRect({ id: "a", x: 0, y: 0, width: 10, height: 10 });
    const b = makeRect({ id: "b", x: 20, y: 0, width: 10, height: 10 });
    const c = makeRect({ id: "c", x: 80, y: 0, width: 10, height: 10 });
    const d = distributeDeltas([a, b, c], "h");
    assert.equal(d.get("a")?.x, 0);
    assert.equal(d.get("c")?.x, 0);
    assert.ok((d.get("b")?.x ?? 0) > 0);
  });

  it("needs three objects to distribute", () => {
    const a = makeRect({ id: "a", x: 0, y: 0, width: 10, height: 10 });
    const b = makeRect({ id: "b", x: 20, y: 0, width: 10, height: 10 });
    assert.equal(distributeDeltas([a, b], "h").size, 0);
  });
});

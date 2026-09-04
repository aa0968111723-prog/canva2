import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeGroup, makeRect } from "@/lib/documents/factory";
import { createDoc } from "@/lib/documents/factory";
import { handleHitRadius, hitHandle, hitObject, hitTestDoc } from "@/lib/editor/hit-test";

describe("hit-test", () => {
  it("hits a rect body and misses outside", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20 });
    assert.equal(hitObject(r, { x: 10, y: 10 }, 1), true);
    assert.equal(hitObject(r, { x: 80, y: 80 }, 1), false);
  });

  it("can still hit locked objects when asked", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20, locked: true });
    assert.equal(hitObject(r, { x: 10, y: 10 }, 1), false);
    assert.equal(hitObject(r, { x: 10, y: 10 }, 1, { includeLocked: true }), true);
  });

  it("does not hit hidden objects", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20, visible: false });
    assert.equal(hitObject(r, { x: 10, y: 10 }, 1, { includeLocked: true }), false);
  });

  it("handle se is near the corner", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20 });
    assert.equal(hitHandle(r, { x: 40, y: 20 }, 1), "se");
    assert.equal(hitHandle(r, { x: 20, y: 10 }, 1), "body");
    assert.ok(handleHitRadius(r, 1) < 8);
    assert.ok(handleHitRadius(r, 1, "coarse") > handleHitRadius(r, 1, "fine"));
  });

  it("rotated body uses degrees, not the AABB", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20, rotation: 90 });
    assert.equal(hitObject(r, { x: 20, y: 10 }, 1), true);
    assert.equal(hitObject(r, { x: 38, y: 10 }, 1), false);
  });

  it("hitTestDoc prefers topmost object and includes locked", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const a = makeRect({ id: "a", x: 0, y: 0, width: 40, height: 40 });
    const b = makeRect({ id: "b", x: 10, y: 10, width: 40, height: 40, locked: true });
    doc.layers[0]!.objects = [a, b];
    const hit = hitTestDoc(doc, { x: 15, y: 15 }, 1);
    assert.equal(hit?.obj.id, "b");
  });

  it("hits a group via its children", () => {
    const child = makeRect({ id: "c", x: 40, y: 40, width: 20, height: 20 });
    const g = makeGroup([child], { x: 40, y: 40, width: 20, height: 20 });
    assert.equal(hitObject(g, { x: 50, y: 50 }, 1), true);
    assert.equal(hitObject(g, { x: 10, y: 10 }, 1), false);
  });

  it("line endpoints win over the body", () => {
    const line = {
      ...makeRect({ x: 0, y: 0, width: 10, height: 10 }),
      type: "line" as const,
      x: 0,
      y: 0,
      x2: 80,
      y2: 0,
    };
    assert.equal(hitHandle(line, { x: 80, y: 0 }, 1), "end");
    assert.equal(hitHandle(line, { x: 0, y: 0 }, 1), "start");
    assert.equal(hitHandle(line, { x: 40, y: 0 }, 1), "body");
  });
});

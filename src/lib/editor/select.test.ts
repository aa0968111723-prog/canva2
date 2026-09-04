import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { marqueeMode, marqueeTooSmall, objectsInPolygon, objectsInRect, selectableOnArtboard, toggleSelectIds, toolUsesMarquee } from "@/lib/editor/select";
import { shapeDraft } from "@/lib/editor/draw";

describe("select", () => {
  it("objectsInRect selects intersecting shapes", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [
      makeRect({ id: "a", x: 0, y: 0, width: 20, height: 20 }),
      makeRect({ id: "b", x: 80, y: 80, width: 20, height: 20 }),
    ];
    const ids = objectsInRect(doc, { x: 10, y: 10, width: 20, height: 20 });
    assert.deepEqual(ids, ["a"]);
  });

  it("skips hidden objects", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 0, y: 0, width: 20, height: 20, visible: false })];
    assert.deepEqual(objectsInRect(doc, { x: 0, y: 0, width: 40, height: 40 }), []);
  });

  it("skips locked layers", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.locked = true;
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 0, y: 0, width: 20, height: 20 })];
    assert.deepEqual(objectsInRect(doc, { x: 0, y: 0, width: 40, height: 40 }), []);
  });

  it("skips locked objects", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 0, y: 0, width: 20, height: 20, locked: true })];
    assert.deepEqual(objectsInRect(doc, { x: 0, y: 0, width: 40, height: 40 }), []);
    assert.deepEqual(objectsInPolygon(doc, [{ x: 0, y: 0 }, { x: 40, y: 0 }, { x: 40, y: 40 }, { x: 0, y: 40 }]), []);
  });

  it("objectsInPolygon uses object centers", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [
      makeRect({ id: "in", x: 10, y: 10, width: 10, height: 10 }),
      makeRect({ id: "out", x: 200, y: 200, width: 10, height: 10 }),
    ];
    const ids = objectsInPolygon(doc, [
      { x: 0, y: 0 },
      { x: 40, y: 0 },
      { x: 40, y: 40 },
      { x: 0, y: 40 },
    ]);
    assert.deepEqual(ids, ["in"]);
  });

  it("selectableOnArtboard respects board id", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.artboards = [
      { id: "a", name: "A", x: 0, y: 0, width: 100, height: 100, background: "#fff" },
      { id: "b", name: "B", x: 200, y: 0, width: 100, height: 100, background: "#fff" },
    ];
    doc.layers[0]!.objects = [
      makeRect({ id: "1", x: 0, y: 0, width: 10, height: 10, artboardId: "a" }),
      makeRect({ id: "2", x: 200, y: 0, width: 10, height: 10, artboardId: "b" }),
    ];
    assert.deepEqual(selectableOnArtboard(doc, "a"), ["1"]);
  });

  it("marqueeTooSmall at zoom", () => {
    assert.equal(marqueeTooSmall({ x: 0, y: 0, width: 1, height: 1 }, 2), true);
    assert.equal(marqueeTooSmall({ x: 0, y: 0, width: 10, height: 10 }, 1), false);
  });

  it("move tool drafts a marquee, not a rectangle", () => {
    assert.equal(toolUsesMarquee("move"), true);
    const d = shapeDraft("move", { x: 0, y: 0 }, { x: 40, y: 20 }, false, false, 5, 0);
    assert.equal(d.kind, "marquee");
    const slice = shapeDraft("slice", { x: 0, y: 0 }, { x: 40, y: 20 }, false, false, 5, 0);
    assert.equal(slice.kind, "slice");
  });

  it("toggleSelectIds adds and removes", () => {
    assert.deepEqual(toggleSelectIds(["a"], "b"), ["a", "b"]);
    assert.deepEqual(toggleSelectIds(["a", "b"], "a"), ["b"]);
  });

  it("rightward marquee requires full containment, leftward intersects", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [
      makeRect({ id: "in", x: 10, y: 10, width: 10, height: 10 }),
      makeRect({ id: "edge", x: 25, y: 10, width: 20, height: 10 }),
    ];
    const rect = { x: 0, y: 0, width: 30, height: 30 };
    assert.deepEqual(objectsInRect(doc, rect, "contain"), ["in"]);
    assert.deepEqual(objectsInRect(doc, rect, "intersect"), ["in", "edge"]);
    assert.equal(marqueeMode({ x: 0, y: 0 }, { x: 40, y: 10 }), "contain");
    assert.equal(marqueeMode({ x: 40, y: 0 }, { x: 0, y: 10 }), "intersect");
  });
});

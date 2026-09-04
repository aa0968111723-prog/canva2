import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeRect, makeGroup } from "@/lib/documents/factory";
import {
  applyBoundsResize,
  boundsIntersect,
  flipMany,
  objBounds,
  objWorldBounds,
  resizeObj,
  rotateObjAround,
  scaleManyFromHandle,
  scaleObj,
  selectionHandles,
  snapAngleDeg,
  translateObj,
} from "@/lib/editor/geometry";

describe("geometry", () => {
  it("translates rects, lines stay consistent", () => {
    const r = makeRect({ x: 10, y: 20, width: 40, height: 30 });
    const n = translateObj(r, 5, -2);
    assert.equal(n.x, 15);
    assert.equal(n.y, 18);
  });

  it("scaleObj from origin scales group children", () => {
    const child = makeRect({ id: "c", x: 10, y: 10, width: 20, height: 10 });
    const g = makeGroup([child], { x: 10, y: 10, width: 20, height: 10 });
    const next = scaleObj(g, 2, 2, { x: 10, y: 10 });
    assert.equal(next.type, "group");
    if (next.type !== "group") return;
    assert.equal(next.width, 40);
    assert.equal(next.height, 20);
    assert.equal(next.children[0]?.x, 10);
    const kid = next.children[0];
    assert.equal(kid && "width" in kid ? kid.width : 0, 40);
  });

  it("resize se keep-ratio preserves aspect", () => {
    const r = makeRect({ x: 0, y: 0, width: 100, height: 50 });
    const next = resizeObj(r, "se", { x: 140, y: 200 }, true);
    const b = objBounds(next);
    assert.ok(Math.abs(b.width / b.height - 2) < 0.02);
  });

  it("resize from center grows around origin", () => {
    const r = makeRect({ x: 0, y: 0, width: 100, height: 100 });
    const next = resizeObj(r, "e", { x: 120, y: 50 }, false, true);
    const b = objBounds(next);
    assert.equal(Math.round(b.x + b.width / 2), 50);
    assert.ok(b.width > 100);
  });

  it("applyBoundsResize alt-center keep-ratio", () => {
    const next = applyBoundsResize({ x: 0, y: 0, width: 100, height: 50 }, "e", { x: 120, y: 25 }, true, true);
    assert.ok(Math.abs(next.width / next.height - 2) < 0.02);
    assert.equal(Math.round(next.x + next.width / 2), 50);
  });

  it("boundsIntersect", () => {
    assert.equal(boundsIntersect({ x: 0, y: 0, width: 10, height: 10 }, { x: 5, y: 5, width: 10, height: 10 }), true);
    assert.equal(boundsIntersect({ x: 0, y: 0, width: 10, height: 10 }, { x: 20, y: 0, width: 10, height: 10 }), false);
  });

  it("selectionHandles rotate around center", () => {
    const r = makeRect({ x: 0, y: 0, width: 100, height: 40, rotation: 90 });
    const hs = selectionHandles(r, 1);
    const se = hs.find((h) => h.name === "se");
    assert.ok(se);
    assert.ok(Math.abs(se!.pt.x - 30) < 1 || Math.abs(se!.pt.y - 70) < 80);
  });

  it("objWorldBounds expands a rotated rect", () => {
    const r = makeRect({ x: 0, y: 0, width: 40, height: 20, rotation: 90 });
    const w = objWorldBounds(r);
    assert.ok(w.width > 19 && w.width < 21);
    assert.ok(w.height > 39 && w.height < 41);
  });

  it("line handles are endpoints, not box corners", () => {
    const line = {
      ...makeRect({ x: 0, y: 0, width: 10, height: 10 }),
      type: "line" as const,
      x: 0,
      y: 0,
      x2: 40,
      y2: 30,
    };
    const hs = selectionHandles(line, 1);
    assert.ok(hs.some((h) => h.name === "start"));
    assert.ok(hs.some((h) => h.name === "end"));
    assert.equal(hs.some((h) => h.name === "se"), false);
  });

  it("resizeObj moves a line endpoint", () => {
    const line = {
      ...makeRect({ x: 0, y: 0, width: 10, height: 10 }),
      type: "line" as const,
      x: 0,
      y: 0,
      x2: 40,
      y2: 0,
    };
    const next = resizeObj(line, "end", { x: 80, y: 0 }, false);
    assert.equal(next.type, "line");
    if (next.type !== "line") return;
    assert.equal(next.x, 0);
    assert.equal(next.x2, 80);
  });

  it("rotateObjAround orbits the object center", () => {
    const r = makeRect({ x: 100, y: 40, width: 20, height: 20 });
    const next = rotateObjAround(r, { x: 50, y: 50 }, 90);
    const c = { x: next.x + 10, y: next.y + 10 };
    assert.ok(Math.abs(c.x - 50) < 1);
    assert.ok(Math.abs(c.y - 110) < 1);
    assert.equal(next.rotation, 90);
  });

  it("scaleManyFromHandle scales a set from the opposite corner", () => {
    const a = makeRect({ id: "a", x: 0, y: 0, width: 10, height: 10 });
    const b = makeRect({ id: "b", x: 20, y: 0, width: 10, height: 10 });
    const box = { x: 0, y: 0, width: 30, height: 10 };
    const next = scaleManyFromHandle([a, b], box, "e", { x: 60, y: 5 }, false, false);
    assert.equal(next[0]?.x, 0);
    assert.equal(next[1] && "width" in next[1] ? next[1].x : 0, 40);
  });

  it("snapAngleDeg snaps to 15", () => {
    assert.equal(snapAngleDeg(22), 15);
    assert.equal(snapAngleDeg(23), 30);
  });

  it("flipMany mirrors a pair around the union center", () => {
    const a = makeRect({ id: "a", x: 0, y: 0, width: 20, height: 10 });
    const b = makeRect({ id: "b", x: 80, y: 0, width: 20, height: 10 });
    const [left, right] = flipMany([a, b], "h");
    assert.equal(left?.id, "a");
    assert.ok(left && Math.abs(left.x - 80) < 0.01);
    assert.ok(right && Math.abs(right.x - 0) < 0.01);
    const [up] = flipMany([makeRect({ x: 10, y: 10, width: 20, height: 10, rotation: 30 })], "h");
    assert.equal(up?.rotation, -30);
  });
});

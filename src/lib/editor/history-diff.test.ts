import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeRect, makeText } from "@/lib/documents/factory";
import { diffDocs } from "@/lib/editor/history-diff";

describe("history-diff", () => {
  it("reports added, removed, and field changes", () => {
    const before = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    const a = makeRect({ id: "a", name: "塊", x: 10, y: 10, width: 20, height: 20 });
    const gone = makeRect({ id: "g", name: "舊塊", x: 40, y: 10, width: 10, height: 10 });
    before.layers[0]!.objects = [a, gone];

    const after = structuredClone(before);
    const nextA = after.layers[0]!.objects.find((o) => o.id === "a");
    assert.ok(nextA && nextA.type === "rect");
    nextA.x = 40;
    nextA.name = "主塊";
    after.layers[0]!.objects = after.layers[0]!.objects.filter((o) => o.id !== "g");
    after.layers[0]!.objects.push(makeText({ id: "t1", name: "標語", x: 8, y: 80, width: 120, text: "Hi" }));

    const diff = diffDocs(before, after);
    assert.equal(diff.added.some((i) => i.id === "t1"), true);
    assert.equal(diff.removed.some((i) => i.id === "g"), true);
    assert.equal(diff.changed.some((c) => c.id === "a" && c.field === "位置"), true);
    assert.equal(diff.changed.some((c) => c.id === "a" && c.field === "名稱"), true);
  });

  it("ignores identical docs", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 1, y: 1, width: 8, height: 8 })];
    const diff = diffDocs(doc, structuredClone(doc));
    assert.equal(diff.added.length, 0);
    assert.equal(diff.removed.length, 0);
    assert.equal(diff.changed.length, 0);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeGroup, makeRect, makeText } from "@/lib/documents/factory";
import { collectObjectRows, mixedValue, objectLabel, reorderInTree, reorderSiblings } from "@/lib/editor/layer-tree";

function sample() {
  const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
  const child = makeRect({ id: "c", name: "內層", x: 4, y: 4, width: 8, height: 8 });
  const group = makeGroup([child], { id: "g", name: "卡片", x: 4, y: 4, width: 8, height: 8 });
  const text = makeText({ id: "t", name: "標題", x: 20, y: 20, text: "Hi" });
  const rect = makeRect({ id: "r", name: "底", x: 0, y: 0, width: 40, height: 40 });
  doc.layers[0]!.objects = [rect, group, text];
  return doc;
}

describe("layer-tree", () => {
  it("lists objects in reverse z-order with group children indented", () => {
    const rows = collectObjectRows(sample());
    assert.deepEqual(
      rows.map((r) => `${r.depth}:${r.id}`),
      ["0:t", "0:g", "1:c", "0:r"],
    );
    assert.equal(rows.find((r) => r.id === "g")?.hasChildren, true);
    assert.equal(rows.find((r) => r.id === "c")?.parentId, "g");
    assert.equal(objectLabel(sample().layers[0]!.objects[0]!), "底");
  });

  it("hides collapsed group children unless searching", () => {
    const doc = sample();
    const collapsed = collectObjectRows(doc, { collapsed: new Set(["g"]) });
    assert.deepEqual(
      collapsed.map((r) => r.id),
      ["t", "g", "r"],
    );
    const found = collectObjectRows(doc, { query: "內層", collapsed: new Set(["g"]) });
    assert.ok(found.some((r) => r.id === "c"));
    assert.ok(found.some((r) => r.id === "g"));
  });

  it("filters by name or type and by artboard", () => {
    const doc = sample();
    const byName = collectObjectRows(doc, { query: "標題" });
    assert.deepEqual(
      byName.map((r) => r.id),
      ["t"],
    );
    const byType = collectObjectRows(doc, { query: "rect" });
    assert.ok(byType.some((r) => r.id === "r"));
    assert.ok(byType.some((r) => r.id === "c"));
    doc.layers[0]!.objects[0]!.artboardId = "ab-a";
    for (const o of doc.layers[0]!.objects) {
      if (o.id !== "r") o.artboardId = "ab-b";
    }
    const onBoard = collectObjectRows(doc, { boardId: "ab-a" });
    assert.deepEqual(
      onBoard.map((r) => r.id),
      ["r"],
    );
  });

  it("marks component groups and finds them by 主元件 / 實例", () => {
    const doc = sample();
    const group = doc.layers[0]!.objects.find((o) => o.id === "g")!;
    if (group.type === "group") {
      group.componentId = "comp-1";
      group.componentRole = "main";
    }
    const rows = collectObjectRows(doc);
    assert.equal(rows.find((r) => r.id === "g")?.componentRole, "main");
    const found = collectObjectRows(doc, { query: "主元件" });
    assert.ok(found.some((r) => r.id === "g"));
  });

  it("reorders siblings before/after and inside groups", () => {
    const list = [{ id: "a" }, { id: "b" }, { id: "c" }];
    assert.deepEqual(
      reorderSiblings(list, "a", "c", "after")?.map((x) => x.id),
      ["b", "c", "a"],
    );
    assert.equal(reorderSiblings(list, "a", "a", "after"), null);
    const doc = sample();
    const nested = reorderInTree(doc.layers[0]!.objects, "c", "c", "before");
    assert.equal(nested, null);
    const kids = makeRect({ id: "d", x: 1, y: 1, width: 2, height: 2 });
    const g = makeGroup([makeRect({ id: "c", x: 0, y: 0, width: 2, height: 2 }), kids], { id: "g" });
    const next = reorderInTree([g], "c", "d", "after");
    assert.ok(next);
    const group = next![0];
    assert.equal(group?.type, "group");
    if (group?.type === "group") assert.deepEqual(group.children.map((o) => o.id), ["d", "c"]);
  });

  it("detects mixed inspector values", () => {
    assert.deepEqual(mixedValue([1, 1, 1]), { mixed: false, value: 1 });
    assert.deepEqual(mixedValue([1, 2]), { mixed: true, value: undefined });
    assert.deepEqual(mixedValue([]), { mixed: false, value: undefined });
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { filterPalette, matchHotkey, paletteItems, shortcutGroups } from "@/lib/editor/shortcuts";

function key(partial: Partial<{ key: string; code: string; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean }> & { key: string }) {
  return {
    code: partial.code ?? "",
    metaKey: !!partial.metaKey,
    ctrlKey: !!partial.ctrlKey,
    shiftKey: !!partial.shiftKey,
    altKey: !!partial.altKey,
    key: partial.key,
  };
}

describe("shortcuts", () => {
  it("maps letter keys to tools in the active persona", () => {
    assert.deepEqual(matchHotkey(key({ key: "r" }), "vector"), { kind: "tool", tool: "rect" });
    assert.deepEqual(matchHotkey(key({ key: "t" }), "vector"), { kind: "tool", tool: "text" });
    assert.deepEqual(matchHotkey(key({ key: "b" }), "pixel"), { kind: "tool", tool: "brush" });
    assert.equal(matchHotkey(key({ key: "r" }), "pixel"), null);
    assert.deepEqual(matchHotkey(key({ key: "s" }), "export"), { kind: "tool", tool: "slice" });
  });

  it("keeps command combos for edit, not tools", () => {
    assert.deepEqual(matchHotkey(key({ key: "z", metaKey: true }), "vector"), { kind: "undo" });
    assert.deepEqual(matchHotkey(key({ key: "z", metaKey: true, shiftKey: true }), "vector"), { kind: "redo" });
    assert.deepEqual(matchHotkey(key({ key: "v", metaKey: true }), "vector"), { kind: "paste" });
    assert.deepEqual(matchHotkey(key({ key: "g", metaKey: true }), "vector"), { kind: "group" });
    assert.deepEqual(matchHotkey(key({ key: "k", metaKey: true }), "vector"), { kind: "palette" });
  });

  it("zooms with 0/1/2 and plus minus", () => {
    assert.deepEqual(matchHotkey(key({ key: "0" }), "vector"), { kind: "fit" });
    assert.deepEqual(matchHotkey(key({ key: "1" }), "vector"), { kind: "zoom100" });
    assert.deepEqual(matchHotkey(key({ key: "2" }), "vector"), { kind: "zoomSelection" });
    assert.deepEqual(matchHotkey(key({ key: "=" }), "vector"), { kind: "zoomIn" });
    assert.deepEqual(matchHotkey(key({ key: "-" }), "vector"), { kind: "zoomOut" });
  });

  it("flips with shift+h / shift+v and does not steal plain v", () => {
    assert.deepEqual(matchHotkey(key({ key: "h", shiftKey: true }), "vector"), { kind: "flip", axis: "h" });
    assert.deepEqual(matchHotkey(key({ key: "v", shiftKey: true }), "vector"), { kind: "flip", axis: "v" });
    assert.deepEqual(matchHotkey(key({ key: "v" }), "vector"), { kind: "tool", tool: "move" });
  });

  it("nudges with arrows and larger steps with shift", () => {
    assert.deepEqual(matchHotkey(key({ key: "ArrowRight" }), "vector"), { kind: "nudge", dx: 1, dy: 0 });
    assert.deepEqual(matchHotkey(key({ key: "ArrowUp", shiftKey: true }), "vector"), { kind: "nudge", dx: 0, dy: -10 });
  });

  it("enters text edit with Enter and lists it in help", () => {
    assert.deepEqual(matchHotkey(key({ key: "Enter" }), "vector"), { kind: "editText" });
    const groups = shortcutGroups("vector");
    const edit = groups.find((g) => g.title === "編輯");
    assert.ok(edit?.rows.some((r) => r.label === "編輯文字"));
  });

  it("lists chinese help rows and a searchable palette", () => {
    const groups = shortcutGroups("vector");
    assert.ok(groups.some((g) => g.title === "手勢"));
    assert.ok(groups[0]!.rows.some((r) => r.label === "矩形"));
    const items = paletteItems("vector");
    const hit = filterPalette(items, "翻轉");
    assert.ok(hit.some((i) => i.id === "flip-h"));
    assert.equal(filterPalette(items, "xyz-not-found").length, 0);
  });
});

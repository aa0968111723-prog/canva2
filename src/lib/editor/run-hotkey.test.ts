import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { runHotkey } from "@/lib/editor/run-hotkey";
import { useEditor } from "@/lib/editor/store";

describe("runHotkey", () => {
  afterEach(() => {
    useEditor.setState({
      doc: null,
      selectedIds: [],
      tool: "move",
      persona: "vector",
      helpOpen: false,
      paletteOpen: false,
    });
  });

  it("switches tools and flips via the shared dispatcher", () => {
    const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 10, y: 10, width: 20, height: 20, rotation: 20 })];
    useEditor.setState({ doc, status: "ready", selectedIds: ["a"], persona: "vector", tool: "move", past: [], future: [] });
    runHotkey({ kind: "tool", tool: "rect" });
    assert.equal(useEditor.getState().tool, "rect");
    runHotkey({ kind: "flip", axis: "h" });
    assert.equal(useEditor.getState().doc!.layers[0]!.objects[0]!.rotation, -20);
    runHotkey({ kind: "help" });
    assert.equal(useEditor.getState().helpOpen, true);
    runHotkey({ kind: "escape" });
    assert.equal(useEditor.getState().helpOpen, false);
  });
});

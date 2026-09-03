import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { useEditor } from "@/lib/editor/store";

function seed() {
  const doc = createDoc({ name: "t", width: 400, height: 400, dpi: 72, unit: "px" });
  const a = makeRect({ id: "a", x: 10, y: 10, width: 20, height: 20 });
  const b = makeRect({ id: "b", x: 80, y: 10, width: 20, height: 20 });
  doc.layers[0]!.objects = [a, b];
  useEditor.setState({
    doc,
    status: "ready",
    selectedIds: ["a"],
    past: [],
    future: [],
    commandLog: [],
    lastCommand: null,
    proposal: null,
    proposalDoc: null,
    proposalPreview: false,
  });
  return doc;
}

describe("store edit ops", () => {
  afterEach(() => {
    useEditor.setState({ doc: null, selectedIds: [], past: [], future: [], lastCommand: null, proposal: null, proposalDoc: null, proposalPreview: false });
  });

  it("nudges and merges consecutive arrow steps into one undo", () => {
    seed();
    useEditor.getState().nudgeSelection(1, 0);
    const pastAfterFirst = useEditor.getState().past.length;
    useEditor.getState().nudgeSelection(1, 0);
    assert.equal(useEditor.getState().past.length, pastAfterFirst);
    const obj = useEditor.getState().doc!.layers[0]!.objects[0]!;
    assert.equal(obj.x, 12);
    useEditor.getState().undo();
    const restored = useEditor.getState().doc!.layers[0]!.objects[0]!;
    assert.equal(restored.x, 10);
  });

  it("locks selection so nudge does nothing", () => {
    seed();
    useEditor.getState().toggleSelectionLock();
    const locked = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a");
    assert.equal(locked?.locked, true);
    useEditor.getState().nudgeSelection(5, 0);
    const after = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a");
    assert.equal(after?.x, 10);
  });

  it("copy paste duplicates onto the clipboard path", () => {
    seed();
    useEditor.getState().copySelection();
    useEditor.getState().pasteClipboard();
    const objs = useEditor.getState().doc!.layers[0]!.objects;
    assert.ok(objs.length >= 3);
  });

  it("groups, ungroups, and hides through history", () => {
    seed();
    useEditor.setState({ selectedIds: ["a", "b"] });
    useEditor.getState().groupSelection();
    const grouped = useEditor.getState().doc!.layers[0]!.objects;
    assert.equal(grouped.length, 1);
    assert.equal(grouped[0]?.type, "group");
    useEditor.getState().ungroupSelection();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.length, 2);
    useEditor.setState({ selectedIds: ["a"] });
    useEditor.getState().toggleSelectionVisible();
    const hidden = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a");
    assert.equal(hidden?.visible, false);
  });

  it("checkpoint plus patchLive is a single undo step", () => {
    seed();
    const st = useEditor.getState();
    st.checkpoint("移動");
    st.patchLive((o) => (o.id === "a" ? { ...o, x: o.x + 10 } : o));
    st.markDirty();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 20);
    assert.equal(useEditor.getState().past.length, 1);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("proposeChanges does not mutate until applyProposal", () => {
    seed();
    const st = useEditor.getState();
    st.dispatch(
      {
        op: "proposeChanges",
        title: "移動",
        commands: [{ op: "moveObjects", ids: ["a"], dx: 40, dy: 0 }],
      },
      "agent",
    );
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
    assert.ok(useEditor.getState().proposal);
    useEditor.getState().applyProposal();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 50);
    assert.equal(useEditor.getState().proposal, null);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });
});

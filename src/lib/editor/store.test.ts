import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createDoc, makeGroup, makeRect, makeText } from "@/lib/documents/factory";
import { selectedObjects } from "@/lib/editor/arrange";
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
    useEditor.setState({
      doc: null,
      selectedIds: [],
      past: [],
      future: [],
      lastCommand: null,
      proposal: null,
      proposalDoc: null,
      proposalPreview: false,
      commandLog: [],
      versions: [],
      historyCompare: null,
      pendingRecovery: null,
    });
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

  it("agent adaptArtboard becomes a proposal and does not reflow until apply", () => {
    const start = seed();
    const board = start.artboards![0]!;
    const beforeW = board.width;
    useEditor.getState().dispatch(
      {
        op: "adaptArtboard",
        sourceId: board.id,
        width: 390,
        height: 844,
        mode: "reflow",
        kind: "phone",
      },
      "agent",
    );
    assert.ok(useEditor.getState().proposal);
    assert.equal(useEditor.getState().doc!.artboards!.length, 1);
    assert.equal(useEditor.getState().doc!.artboards![0]!.width, beforeW);
    useEditor.getState().applyProposal();
    assert.equal(useEditor.getState().proposal, null);
    assert.ok((useEditor.getState().doc!.artboards?.length ?? 0) >= 2);
  });

  it("flips selection around the group center and undoes", () => {
    seed();
    useEditor.setState({ selectedIds: ["a", "b"] });
    useEditor.getState().flipSelection("h");
    const objs = useEditor.getState().doc!.layers[0]!.objects;
    const a = objs.find((o) => o.id === "a")!;
    const b = objs.find((o) => o.id === "b")!;
    assert.ok(Math.abs(a.x - 80) < 0.5);
    assert.ok(Math.abs(b.x - 10) < 0.5);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("nudgeZ swaps order within the layer", () => {
    seed();
    useEditor.setState({ selectedIds: ["a"] });
    useEditor.getState().nudgeZ(1);
    const ids = useEditor.getState().doc!.layers[0]!.objects.map((o) => o.id);
    assert.deepEqual(ids, ["b", "a"]);
    useEditor.getState().nudgeZ(-1);
    assert.deepEqual(useEditor.getState().doc!.layers[0]!.objects.map((o) => o.id), ["a", "b"]);
  });

  it("merges repeated nudgeZ into one undo", () => {
    seed();
    useEditor.setState({ selectedIds: ["a"] });
    useEditor.getState().nudgeZ(1);
    const past = useEditor.getState().past.length;
    useEditor.getState().nudgeZ(1);
    assert.equal(useEditor.getState().past.length, past);
  });

  it("aligns two objects to each other, not the artboard", () => {
    const doc = seed();
    doc.artboards = [{ id: "ab", name: "A", x: 0, y: 0, width: 400, height: 400, background: "#fff" }];
    useEditor.setState({ doc, selectedIds: ["a", "b"], selectedArtboardId: "ab" });
    useEditor.getState().alignSelection("left");
    const a = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")!;
    const b = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "b")!;
    assert.equal(a.x, 10);
    assert.equal(b.x, 10);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "b")?.x, 80);
  });

  it("matchSizeSelection copies the last selected width", () => {
    const doc = seed();
    const objs = doc.layers[0]!.objects;
    const wide = objs.find((o) => o.id === "b");
    if (wide && "width" in wide) wide.width = 48;
    useEditor.setState({ doc, selectedIds: ["a", "b"] });
    useEditor.getState().matchSizeSelection("w");
    const a = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")!;
    assert.ok("width" in a && a.width === 48);
  });

  it("fitSelection zooms onto the selected bounds", () => {
    seed();
    useEditor.setState({ selectedIds: ["a"], zoom: 0.2, panX: 0, panY: 0 });
    useEditor.getState().fitSelection(400, 400);
    assert.ok(useEditor.getState().zoom > 1);
  });

  it("renames, reorders, and batches nested inspector fields", () => {
    const doc = seed();
    useEditor.getState().renameObject("a", "主按鈕");
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.name, "主按鈕");
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.name, "矩形");
    useEditor.getState().reorderNode("a", "b", "after");
    assert.deepEqual(
      useEditor.getState().doc!.layers[0]!.objects.map((o) => o.id),
      ["b", "a"],
    );
    useEditor.getState().undo();

    const child = makeRect({
      id: "c",
      name: "內層",
      x: 12,
      y: 12,
      width: 8,
      height: 8,
      fill: { kind: "solid", color: "#c45c5c", opacity: 1 },
    });
    const g = makeGroup([child], { id: "g", x: 12, y: 12, width: 8, height: 8 });
    doc.layers[0]!.objects = [g];
    useEditor.setState({ doc, selectedIds: [] });
    useEditor.getState().select(["c"]);
    const fill = useEditor.getState().fill;
    assert.equal(fill.kind === "solid" ? fill.color : "", "#c45c5c");
    useEditor.getState().updateObjects("透明", (o) => (o.id === "c" ? { ...o, opacity: 0.4, shadow: { dx: 0, dy: 4, blur: 8, color: "#161618", opacity: 0.2 } } : o));
    const nested = selectedObjects(useEditor.getState().doc!, ["c"])[0];
    assert.equal(nested?.opacity, 0.4);
    assert.equal(nested?.shadow?.blur, 8);
    useEditor.getState().undo();
    assert.equal(selectedObjects(useEditor.getState().doc!, ["c"])[0]?.opacity, 1);

    useEditor.setState({ selectedIds: ["a", "b"] });
    useEditor.getState().beginRename("a");
    assert.equal(useEditor.getState().pendingRenameId, "a");
    useEditor.getState().select(["b"]);
    assert.equal(useEditor.getState().pendingRenameId, null);
  });

  it("agent updateComponent sync becomes a proposal and does not mutate until apply", () => {
    seed();
    const created = useEditor.getState().dispatch({ op: "createComponent", ids: ["a"], name: "鈕" }, "canvas");
    assert.equal(created.ok, true);
    const componentId = created.result?.componentId as string;
    assert.ok(componentId);
    const main = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.type === "group")!;
    useEditor.getState().dispatch({ op: "instantiateComponent", componentId, x: 80, y: 80 }, "canvas");
    const canvasSync = useEditor.getState().dispatch({ op: "updateComponent", componentId, instanceId: main.id, sync: true }, "canvas");
    assert.equal(canvasSync.ok, true);
    assert.equal(useEditor.getState().proposal, null);
    const before = useEditor.getState().doc!.updatedAt;
    useEditor.getState().dispatch({ op: "updateComponent", componentId, sync: true }, "agent");
    assert.ok(useEditor.getState().proposal);
    assert.match(useEditor.getState().proposal!.title, /同步/);
    assert.equal(useEditor.getState().doc!.updatedAt, before);
    useEditor.getState().applyProposal();
    assert.equal(useEditor.getState().proposal, null);
  });

  it("duplicating a main component yields a linked instance with new child ids", () => {
    seed();
    useEditor.getState().dispatch({ op: "createComponent", ids: ["a"], name: "鈕" }, "canvas");
    const main = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.type === "group")!;
    assert.equal(main.type, "group");
    if (main.type !== "group") return;
    const childId = main.children[0]!.id;
    useEditor.setState({ selectedIds: [main.id] });
    useEditor.getState().duplicateSelection(24, 0);
    const objs = useEditor.getState().doc!.layers[0]!.objects.filter((o) => o.type === "group");
    assert.equal(objs.length, 2);
    const copy = objs.find((o) => o.id !== main.id)!;
    assert.equal(copy.type, "group");
    if (copy.type !== "group") return;
    assert.equal(copy.componentId, main.componentId);
    assert.equal(copy.componentRole, "instance");
    assert.notEqual(copy.children[0]!.id, childId);
    assert.equal(copy.x, main.x + 24);
    assert.equal(copy.children[0]!.x, main.children[0]!.x + 24);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.filter((o) => o.type === "group").length, 1);
  });

  it("deleteAsset removes the image from canvas and history snapshots", () => {
    seed();
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const added = useEditor.getState().dispatch(
      {
        op: "addImage",
        asset: { id: "as1", name: "點", kind: "raster", mime: "image/png", width: 1, height: 1, preview: png, source: "upload", createdAt: 1 },
      },
      "canvas",
    );
    assert.equal(added.ok, true);
    assert.ok(useEditor.getState().doc!.assets?.some((a) => a.id === "as1"));
    useEditor.getState().dispatch({ op: "deleteAsset", id: "as1" }, "canvas");
    const live = useEditor.getState().doc!;
    assert.equal(live.assets?.some((a) => a.id === "as1"), false);
    assert.equal(live.layers[0]!.objects.some((o) => o.type === "image"), false);
    assert.equal(useEditor.getState().past.every((h) => !(h.assets ?? []).some((a) => a.id === "as1")), true);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.assets?.some((a) => a.id === "as1"), false);
  });

  it("stress: 80 consecutive nudges collapse to one undo", () => {
    seed();
    for (let i = 0; i < 80; i++) useEditor.getState().nudgeSelection(1, 0);
    assert.equal(useEditor.getState().past.length, 1);
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 90);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("merges consecutive canvas text edits into one undo", () => {
    const doc = seed();
    const t = makeText({ id: "t1", x: 10, y: 80, width: 120, text: "" });
    doc.layers[0]!.objects.push(t);
    useEditor.setState({ doc, selectedIds: ["t1"] });
    const st = useEditor.getState();
    st.dispatch({ op: "updateText", id: "t1", text: "一" }, "canvas");
    const past = useEditor.getState().past.length;
    st.dispatch({ op: "updateText", id: "t1", text: "一二" }, "canvas");
    st.dispatch({ op: "updateText", id: "t1", text: "一二三" }, "canvas");
    assert.equal(useEditor.getState().past.length, past);
    const live = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "t1");
    assert.equal(live && live.type === "text" ? live.text : "", "一二三");
    useEditor.getState().undo();
    const restored = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "t1");
    assert.equal(restored && restored.type === "text" ? restored.text : "x", "");
  });

  it("merges consecutive canvas checkpoints of the same drag", () => {
    seed();
    const st = useEditor.getState();
    st.checkpoint("移動");
    st.patchLive((o) => (o.id === "a" ? { ...o, x: o.x + 8 } : o));
    const past = useEditor.getState().past.length;
    st.checkpoint("移動");
    st.patchLive((o) => (o.id === "a" ? { ...o, x: o.x + 8 } : o));
    assert.equal(useEditor.getState().past.length, past);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("one AI burst is a single undo step", () => {
    const doc = seed();
    const t = makeText({ id: "t1", x: 10, y: 80, width: 120, text: "Hi" });
    doc.layers[0]!.objects.push(t);
    useEditor.setState({ doc, selectedIds: ["t1"] });
    useEditor.getState().dispatch({ op: "updateText", id: "t1", text: "A" }, "agent");
    const past = useEditor.getState().past.length;
    useEditor.getState().dispatch({ op: "moveObjects", ids: ["a"], dx: 5, dy: 0 }, "agent");
    useEditor.getState().dispatch({ op: "updateColor", ids: ["a"], target: "fill", color: "#111111" }, "agent");
    assert.equal(useEditor.getState().past.length, past);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
    const restored = useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "t1");
    assert.equal(restored && restored.type === "text" ? restored.text : "", "Hi");
  });

  it("applied AI proposal is one undo and a named version", async () => {
    seed();
    useEditor.getState().dispatch(
      {
        op: "proposeChanges",
        title: "對齊標語",
        commands: [
          { op: "moveObjects", ids: ["a"], dx: 12, dy: 0 },
          { op: "moveObjects", ids: ["b"], dx: -4, dy: 0 },
        ],
      },
      "agent",
    );
    assert.ok(useEditor.getState().proposal);
    const beforePast = useEditor.getState().past.length;
    useEditor.getState().applyProposal();
    assert.equal(useEditor.getState().proposal, null);
    assert.equal(useEditor.getState().past.length, beforePast + 1);
    await new Promise((r) => setTimeout(r, 20));
    assert.ok(useEditor.getState().versions.some((v) => v.name.includes("對齊標語")));
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("named version restore is itself undoable", async () => {
    seed();
    useEditor.getState().nudgeSelection(20, 0);
    await useEditor.getState().nameVersion("送印前", "manual");
    const id = useEditor.getState().versions[0]!.id;
    useEditor.getState().nudgeSelection(5, 0);
    const ok = await useEditor.getState().restoreVersion(id);
    assert.equal(ok, true);
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 30);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 35);
  });

  it("comparePast reports moved objects", () => {
    seed();
    useEditor.getState().nudgeSelection(40, 0);
    useEditor.getState().comparePast(0);
    const cmp = useEditor.getState().historyCompare;
    assert.ok(cmp);
    assert.ok(cmp!.diff.changed.some((c) => c.field === "位置"));
  });

  it("resetSession drops ghost command log, proposal and last merge record", () => {
    seed();
    useEditor.getState().dispatch(
      {
        op: "proposeChanges",
        title: "舊任務",
        commands: [{ op: "moveObjects", ids: ["a"], dx: 1, dy: 0 }],
      },
      "agent",
    );
    assert.ok(useEditor.getState().proposal);
    useEditor.getState().resetSession();
    assert.equal(useEditor.getState().proposal, null);
    assert.equal(useEditor.getState().lastCommand, null);
    assert.equal(useEditor.getState().commandLog.length, 0);
    assert.equal(useEditor.getState().past.length, 0);
    useEditor.setState({
      doc: useEditor.getState().doc ?? seed(),
      status: "ready",
      selectedIds: ["a"],
    });
    useEditor.getState().nudgeSelection(1, 0);
    assert.equal(useEditor.getState().past.length, 1);
  });

  it("abortPending rejects a proposal without writing the canvas", () => {
    seed();
    useEditor.getState().dispatch(
      {
        op: "proposeChanges",
        title: "幽靈",
        commands: [{ op: "moveObjects", ids: ["a"], dx: 90, dy: 0 }],
      },
      "agent",
    );
    useEditor.getState().abortPending();
    assert.equal(useEditor.getState().proposal, null);
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("load of another id clears lastCommand so merge cannot replay onto the new doc", async () => {
    seed();
    useEditor.getState().nudgeSelection(3, 0);
    assert.ok(useEditor.getState().lastCommand);
    await useEditor.getState().load("missing-doc");
    assert.equal(useEditor.getState().lastCommand, null);
    assert.equal(useEditor.getState().proposal, null);
    assert.equal(useEditor.getState().commandLog.length, 0);
    assert.equal(useEditor.getState().past.length, 0);
  });

  it("draft restore puts crash content on an undoable step", async () => {
    const doc = seed();
    useEditor.getState().nudgeSelection(15, 0);
    await useEditor.getState().flushDraft();
    useEditor.setState({
      doc: { ...doc, layers: structuredClone(doc.layers) },
      pendingRecovery: { updatedAt: Date.now(), summary: "草稿" },
      past: [],
      future: [],
    });
    const ok = await useEditor.getState().restoreDraft();
    assert.equal(ok, true);
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 25);
    useEditor.getState().undo();
    assert.equal(useEditor.getState().doc!.layers[0]!.objects.find((o) => o.id === "a")?.x, 10);
  });

  it("flushDraft does not overwrite a pending crash draft", async () => {
    seed();
    useEditor.getState().nudgeSelection(15, 0);
    await useEditor.getState().flushDraft();
    const id = useEditor.getState().doc!.id;
    const reverted = structuredClone(useEditor.getState().doc!);
    const obj = reverted.layers[0]!.objects.find((o) => o.id === "a");
    if (obj) obj.x = 10;
    useEditor.setState({ pendingRecovery: { updatedAt: Date.now(), summary: "草稿" }, doc: reverted });
    await useEditor.getState().flushDraft();
    const { loadDraft } = await import("@/lib/documents/storage");
    const rec = await loadDraft(id);
    assert.ok(rec);
    assert.equal(rec!.packed.layers[0]!.objects.find((o) => o.id === "a")?.x, 25);
  });

  it("restoreVersion then a drag is a new undo step", async () => {
    seed();
    const st = useEditor.getState();
    st.checkpoint("移動");
    st.patchLive((o) => (o.id === "a" ? { ...o, x: o.x + 8 } : o));
    st.markDirty();
    await st.nameVersion("錨點", "manual");
    const id = useEditor.getState().versions[0]!.id;
    const ok = await useEditor.getState().restoreVersion(id);
    assert.equal(ok, true);
    const past = useEditor.getState().past.length;
    useEditor.getState().checkpoint("移動");
    useEditor.getState().patchLive((o) => (o.id === "a" ? { ...o, x: o.x + 3 } : o));
    assert.equal(useEditor.getState().past.length, past + 1);
  });

  it("abortPending clears lastCommand so the next edit is a new step", () => {
    seed();
    useEditor.getState().nudgeSelection(4, 0);
    assert.ok(useEditor.getState().lastCommand);
    const past = useEditor.getState().past.length;
    useEditor.getState().abortPending();
    assert.equal(useEditor.getState().lastCommand, null);
    useEditor.getState().nudgeSelection(4, 0);
    assert.equal(useEditor.getState().past.length, past + 1);
  });
});

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "@/lib/commands/apply";
import { parseAndApply } from "@/lib/commands/run";
import { parseCommand } from "@/lib/commands/parse";
import { findObject } from "@/lib/commands/walk";
import { inspectDoc } from "@/lib/commands/inspect";
import { makeLayer, makeRect, makeText, solid } from "@/lib/documents/factory";
import type { FolioDoc, GroupObj, TextObj, VecObj } from "@/lib/documents/types";
import { auditDoc } from "@/lib/design/audit";
import { applyConstraints } from "@/lib/design/constraints";
import { defaultSystemTokens } from "@/lib/design/tokens";
import { componentSyncProposal } from "@/lib/design/components";

function docOf(objects: VecObj[] = [makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618") })]): FolioDoc {
  const board = { id: "ab1", name: "海報", x: 0, y: 0, width: 800, height: 600, background: "#f3f1ec" };
  const placed = objects.map((o) => ({ ...o, artboardId: o.artboardId ?? "ab1" }));
  const now = 1;
  return {
    id: "doc1",
    name: "測試稿",
    width: 800,
    height: 600,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [makeLayer("vector", "圖層 1", placed)],
    artboards: [board],
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

describe("legacy documents stay intact", () => {
  it("moves and updates a document with no tokens, styles, or components", () => {
    const start = docOf();
    assert.equal(start.tokens, undefined);
    assert.equal(start.styles, undefined);
    assert.equal(start.components, undefined);
    const moved = applyCommand(start, { op: "moveObjects", ids: ["r1"], dx: 10, dy: 0 });
    assert.equal(moved.ok, true);
    assert.equal(findObject(moved.doc!, "r1")?.obj.x, 50);
    assert.equal(moved.doc?.tokens, undefined);
    const colored = applyCommand(moved.doc!, { op: "updateColor", ids: ["r1"], target: "fill", color: "#c5ccd6" });
    assert.equal(colored.ok, true);
    const obj = findObject(colored.doc!, "r1")!.obj;
    assert.equal(obj.fill.kind, "solid");
    if (obj.fill.kind === "solid") assert.equal(obj.fill.color, "#c5ccd6");
  });
});

describe("tokens", () => {
  it("applies a color token and binds fillTokenId", () => {
    const start: FolioDoc = { ...docOf(), tokens: [{ id: "ink", name: "墨色", kind: "color", value: "#161618" }] };
    const next = applyCommand(start, { op: "applyToken", ids: ["r1"], tokenId: "ink", target: "fill" });
    assert.equal(next.ok, true);
    const obj = findObject(next.doc!, "r1")!.obj;
    assert.equal(obj.fillTokenId, "ink");
    assert.equal(obj.fill.kind, "solid");
    if (obj.fill.kind === "solid") assert.equal(obj.fill.color, "#161618");
  });

  it("updating a bound token recolors the object and can undo via a second doc snapshot", () => {
    const start: FolioDoc = {
      ...docOf(),
      tokens: [{ id: "ink", name: "墨色", kind: "color", value: "#161618" }],
    };
    const bound = applyCommand(start, { op: "applyToken", ids: ["r1"], tokenId: "ink" });
    const updated = applyCommand(bound.doc!, {
      op: "updateToken",
      token: { id: "ink", name: "墨色", kind: "color", value: "#c45c5c" },
      replaceUsage: true,
    });
    assert.equal(updated.ok, true);
    const obj = findObject(updated.doc!, "r1")!.obj;
    assert.equal(obj.fill.kind, "solid");
    if (obj.fill.kind === "solid") assert.equal(obj.fill.color, "#c45c5c");
  });

  it("parses radius and shadow token kinds", () => {
    const parsed = parseCommand({
      op: "updateToken",
      token: { id: "radius-md", name: "中", kind: "radius", value: "12" },
    });
    assert.equal(parsed.ok, true);
    if (parsed.ok) {
      assert.equal(parsed.command.op, "updateToken");
      if (parsed.command.op === "updateToken") assert.equal(parsed.command.token.kind, "radius");
    }
  });

  it("ensureSystem adds missing tokens without overwriting", () => {
    const start: FolioDoc = { ...docOf(), tokens: [{ id: "ink", name: "墨色", kind: "color", value: "#111111" }] };
    const next = applyCommand(start, { op: "ensureSystem" });
    assert.equal(next.ok, true);
    const ink = next.doc?.tokens?.find((t) => t.id === "ink");
    assert.equal(ink?.value, "#111111");
    assert.ok((next.doc?.tokens?.length ?? 0) >= defaultSystemTokens().length);
  });
});

describe("styles", () => {
  it("creates a style from text and applies it to another", () => {
    const start = docOf([
      makeText({ id: "t1", name: "標", x: 20, y: 20, text: "Hello", width: 200, fontSize: 32, fontWeight: 600 }),
      makeText({ id: "t2", name: "內", x: 20, y: 80, text: "Body", width: 200, fontSize: 14 }),
    ]);
    const created = applyCommand(start, { op: "createStyle", objectId: "t1", name: "標題" });
    assert.equal(created.ok, true);
    const styleId = created.doc?.styles?.[0]?.id;
    assert.ok(styleId);
    const t1 = findObject(created.doc!, "t1")!.obj as TextObj;
    assert.equal(t1.styleId, styleId);
    const applied = applyCommand(created.doc!, { op: "applyStyle", ids: ["t2"], styleId: styleId! });
    const t2 = findObject(applied.doc!, "t2")!.obj as TextObj;
    assert.equal(t2.fontSize, 32);
    assert.equal(t2.styleId, styleId);
  });
});

describe("components", () => {
  it("creates a component instance and can add a variant", () => {
    const start = docOf([
      makeRect({ id: "a", name: "A", x: 10, y: 10, width: 40, height: 24, fill: solid("#161618") }),
      makeRect({ id: "b", name: "B", x: 10, y: 40, width: 40, height: 24, fill: solid("#c5ccd6") }),
    ]);
    const created = applyCommand(start, { op: "createComponent", ids: ["a"], name: "鈕" });
    assert.equal(created.ok, true);
    const comp = created.doc?.components?.[0];
    assert.ok(comp);
    const inst = created.doc!.layers[0]!.objects.find((o) => o.type === "group") as GroupObj;
    assert.equal(inst.componentId, comp!.id);
    assert.equal(inst.componentRole, "main");
    assert.ok(comp!.thumbnail?.startsWith("data:image/svg+xml"));
    assert.ok(comp!.variants[0]?.thumbnail?.startsWith("data:image/svg+xml"));
    const placed = applyCommand(created.doc!, { op: "instantiateComponent", componentId: comp!.id, x: 200, y: 10 });
    assert.equal(placed.ok, true);
    const copy = placed.doc!.layers[0]!.objects.find((o) => o.type === "group" && o.componentRole !== "main") as GroupObj;
    assert.equal(copy.componentRole, "instance");
    assert.notEqual(copy.id, inst.id);
    const variant = applyCommand(placed.doc!, { op: "addVariant", componentId: comp!.id, ids: ["b"], name: "次要" });
    assert.equal(variant.ok, true);
    assert.equal(variant.doc?.components?.[0]?.variants.length, 2);
  });

  it("writes back from an instance without syncing other copies until sync is true", () => {
    const start = docOf([makeRect({ id: "a", name: "A", x: 10, y: 10, width: 40, height: 24, fill: solid("#161618") })]);
    const created = applyCommand(start, { op: "createComponent", ids: ["a"], name: "鈕" });
    const def = created.doc!.components![0]!;
    const main = created.doc!.layers[0]!.objects.find((o) => o.type === "group") as GroupObj;
    const placed = applyCommand(created.doc!, { op: "instantiateComponent", componentId: def.id, x: 200, y: 10 });
    const copy = placed.doc!.layers[0]!.objects.find((o) => o.type === "group" && o.id !== main.id) as GroupObj;
    const recolored = applyCommand(placed.doc!, { op: "updateColor", ids: [copy.children[0]!.id], target: "fill", color: "#c45c5c" });
    const written = applyCommand(recolored.doc!, {
      op: "updateComponent",
      componentId: def.id,
      instanceId: copy.id,
      sync: false,
    });
    assert.equal(written.ok, true);
    const afterWrite = written.doc!;
    const childFill = (obj: VecObj) => (obj.fill.kind === "solid" ? obj.fill.color : "");
    const mainAfter = afterWrite.layers[0]!.objects.find((o) => o.id === main.id) as GroupObj;
    const copyAfter = afterWrite.layers[0]!.objects.find((o) => o.id === copy.id) as GroupObj;
    assert.equal(childFill(copyAfter.children[0]!), "#c45c5c");
    assert.equal(childFill(mainAfter.children[0]!), "#161618");
    const variantObj = afterWrite.components![0]!.variants[0]!.objects[0]!;
    assert.equal(childFill(variantObj), "#c45c5c");

    const synced = applyCommand(afterWrite, { op: "updateComponent", componentId: def.id, sync: true });
    const mainSynced = synced.doc!.layers[0]!.objects.find((o) => o.id === main.id) as GroupObj;
    assert.equal(childFill(mainSynced.children[0]!), "#c45c5c");
  });

  it("detaches an instance so it no longer follows the component", () => {
    const start = docOf([makeRect({ id: "a", name: "A", x: 10, y: 10, width: 40, height: 24 })]);
    const created = applyCommand(start, { op: "createComponent", ids: ["a"], name: "鈕" });
    const def = created.doc!.components![0]!;
    const main = created.doc!.layers[0]!.objects.find((o) => o.type === "group") as GroupObj;
    const placed = applyCommand(created.doc!, { op: "instantiateComponent", componentId: def.id, x: 120, y: 10 });
    const copy = placed.doc!.layers[0]!.objects.find((o) => o.type === "group" && o.id !== main.id)!;
    const detached = applyCommand(placed.doc!, { op: "detachInstance", ids: [copy.id] });
    const after = findObject(detached.doc!, copy.id)!.obj as GroupObj;
    assert.equal(after.componentId, undefined);
    assert.equal(after.componentRole, undefined);
    assert.equal(after.type, "group");
    assert.ok(after.children.length >= 1);
  });

  it("inspect reports instance counts and roles; legacy docs without thumbs still apply", () => {
    const start = docOf([makeRect({ id: "a", name: "A", x: 10, y: 10, width: 40, height: 24 })]);
    const created = applyCommand(start, { op: "createComponent", ids: ["a"], name: "鈕" });
    const info = inspectDoc(created.doc!);
    assert.equal(info.components[0]?.instanceCount, 1);
    assert.ok(info.components[0]?.thumbnail);
    assert.ok(info.objects.some((o) => o.componentRole === "main"));

    const legacy: FolioDoc = {
      ...start,
      components: [{ id: "old", name: "舊鈕", variants: [{ id: "default", name: "預設", objects: [makeRect({ id: "v", x: 0, y: 0, width: 10, height: 10 })] }] }],
    };
    const placed = applyCommand(legacy, { op: "instantiateComponent", componentId: "old", x: 40, y: 40 });
    assert.equal(placed.ok, true);
    const inst = placed.doc!.layers[0]!.objects.find((o) => o.type === "group" && o.componentId === "old") as GroupObj;
    assert.equal(inst.componentRole, "instance");
    const renamed = applyCommand(placed.doc!, { op: "updateComponent", componentId: "old", name: "還能改" });
    assert.equal(renamed.ok, true);
    assert.equal(renamed.doc?.components?.[0]?.name, "還能改");
    assert.ok(renamed.doc?.components?.[0]?.thumbnail);
  });

  it("parses unlink_instance as detachInstance", () => {
    const parsed = parseCommand({ op: "unlink_instance", ids: ["g1"] });
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.command.op, "detachInstance");
  });

  it("wraps agent/mcp sync as proposeChanges and leaves canvas sync alone", () => {
    const start = docOf([makeRect({ id: "a", name: "A", x: 10, y: 10, width: 40, height: 24 })]);
    const created = applyCommand(start, { op: "createComponent", ids: ["a"], name: "鈕" });
    const id = created.doc!.components![0]!.id;
    const agent = componentSyncProposal(created.doc!, { op: "updateComponent", componentId: id, sync: true }, "agent");
    assert.ok(agent);
    assert.equal(agent!.op, "proposeChanges");
    assert.match(agent!.summary ?? "", /實例/);
    assert.equal(agent!.commands[0]?.op, "updateComponent");
    const canvas = componentSyncProposal(created.doc!, { op: "updateComponent", componentId: id, sync: true }, "canvas");
    assert.equal(canvas, null);
    const mcpBatch = componentSyncProposal(
      created.doc!,
      { op: "batch", commands: [{ op: "updateComponent", componentId: id, sync: true }] },
      "mcp",
    );
    assert.ok(mcpBatch);
    assert.equal(mcpBatch!.op, "proposeChanges");
    const already = componentSyncProposal(created.doc!, agent!, "agent");
    assert.equal(already, null);
  });
});

describe("templates", () => {
  it("inserts an editable poster artboard, not an image", () => {
    const start = docOf();
    const next = applyCommand(start, { op: "insertTemplate", template: "poster" });
    assert.equal(next.ok, true);
    const boards = next.doc?.artboards ?? [];
    assert.ok(boards.some((b) => b.name.startsWith("海報")));
    const texts = [];
    for (const l of next.doc!.layers) {
      for (const o of l.objects) if (o.type === "text") texts.push(o);
    }
    assert.ok(texts.length >= 2);
    const title = texts.find((t) => t.bindKey === "title");
    assert.ok(title);
    const edited = applyCommand(next.doc!, { op: "updateText", id: title!.id, text: "改過的標題" });
    const after = findObject(edited.doc!, title!.id)!.obj as TextObj;
    assert.equal(after.text, "改過的標題");
  });

  it("inserts a button as a reusable component instance", () => {
    const start = docOf();
    const next = applyCommand(start, { op: "insertTemplate", template: "button" });
    assert.equal(next.ok, true);
    assert.ok((next.doc?.components?.length ?? 0) >= 1);
    assert.ok(next.doc?.components?.[0]?.thumbnail?.startsWith("data:image/svg+xml"));
    const inst = next.doc!.layers[0]!.objects.find((o) => o.type === "group" && o.componentId);
    assert.ok(inst);
  });
});

describe("constraints", () => {
  it("keeps a right-pinned object on the right after the artboard grows", () => {
    const start = docOf([makeRect({ id: "r1", name: "塊", x: 700, y: 40, width: 80, height: 40, artboardId: "ab1" })]);
    const pinned = applyCommand(start, {
      op: "setConstraints",
      ids: ["r1"],
      constraints: { horizontal: "right", vertical: "top" },
    });
    const board = pinned.doc!.artboards![0]!;
    const grown = { ...board, width: 1000 };
    const next = applyConstraints({ ...pinned.doc!, artboards: [grown] }, board, grown);
    const obj = findObject(next, "r1")!.obj;
    assert.equal(obj.x, 900);
  });
});

describe("audit", () => {
  it("flags tiny text and the fix command actually updates size", () => {
    const start = docOf([makeText({ id: "t1", name: "小字", x: 40, y: 40, text: "Hi", width: 120, fontSize: 8 })]);
    const issues = auditDoc(start);
    const tiny = issues.find((i) => i.kind === "text-size");
    assert.ok(tiny);
    assert.ok(tiny!.fix);
    const fixed = applyCommand(start, tiny!.fix!.commands[0]!);
    const t = findObject(fixed.doc!, "t1")!.obj as TextObj;
    assert.equal(t.fontSize, 12);
  });

  it("flags clipped text in a fixed box and the fix restores auto height", () => {
    const start = docOf([
      makeText({
        id: "t1",
        name: "長文",
        x: 40,
        y: 40,
        text: "第一行\n第二行\n第三行",
        width: 120,
        fontSize: 20,
        lineHeight: 1,
        autoHeight: false,
        height: 22,
      }),
    ]);
    const issues = auditDoc(start);
    const clip = issues.find((i) => i.kind === "text-overflow");
    assert.ok(clip);
    assert.ok(clip!.fix);
    const fixed = applyCommand(start, clip!.fix!.commands[0]!);
    const t = findObject(fixed.doc!, "t1")!.obj as TextObj;
    assert.equal(t.autoHeight, true);
  });

  it("flags a too-small shape", () => {
    const start = docOf([makeRect({ id: "dot", name: "點", x: 40, y: 40, width: 4, height: 4, artboardId: "ab1" })]);
    const issues = auditDoc(start);
    assert.ok(issues.some((i) => i.kind === "too-small"));
  });

  it("inspect includes audit issues for agents", () => {
    const start = docOf([makeText({ id: "t1", name: "小字", x: 40, y: 40, text: "Hi", width: 120, fontSize: 8 })]);
    const info = inspectDoc(start);
    assert.ok(info.audit.total >= 1);
    assert.ok(info.audit.issues.some((i) => i.kind === "text-size"));
  });
});

describe("batch and proposals", () => {
  it("batch applies multiple commands as one result", () => {
    const start = docOf();
    const next = applyCommand(start, {
      op: "batch",
      label: "整理",
      commands: [
        { op: "moveObjects", ids: ["r1"], dx: 5, dy: 0 },
        { op: "updateColor", ids: ["r1"], target: "fill", color: "#c5ccd6" },
      ],
    });
    assert.equal(next.ok, true);
    assert.equal(findObject(next.doc!, "r1")?.obj.x, 45);
  });

  it("proposeChanges returns a preview without the caller needing to treat it as committed", () => {
    const start = docOf();
    const result = applyCommand(start, {
      op: "proposeChanges",
      title: "改色",
      summary: "把塊改成鋼色",
      commands: [{ op: "updateColor", ids: ["r1"], target: "fill", color: "#c5ccd6" }],
    });
    assert.equal(result.ok, true);
    assert.equal(result.result?.isProposal, true);
    assert.ok(result.doc);
    const preview = findObject(result.doc!, "r1")!.obj;
    assert.equal(preview.fill.kind, "solid");
    if (preview.fill.kind === "solid") assert.equal(preview.fill.color, "#c5ccd6");
    const live = findObject(start, "r1")!.obj;
    assert.equal(live.fill.kind, "solid");
    if (live.fill.kind === "solid") assert.equal(live.fill.color, "#161618");
  });

  it("parseAndApply still rejects unknown ops", () => {
    const result = parseAndApply(docOf(), { op: "explode" });
    assert.equal(result.ok, false);
  });
});

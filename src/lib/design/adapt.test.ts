import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "@/lib/commands/apply";
import { parseCommand } from "@/lib/commands/parse";
import { findObject } from "@/lib/commands/walk";
import { adaptSyncProposal, uniformScaleFactor } from "@/lib/design/adapt";
import { auditDoc } from "@/lib/design/audit";
import { makeLayer, makeRect, makeText, solid } from "@/lib/documents/factory";
import type { FolioDoc, TextObj, VecObj } from "@/lib/documents/types";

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

describe("legacy documents stay intact when adapting", () => {
  it("resizeArtboard does not invent tokens or styles", () => {
    const start = docOf();
    assert.equal(start.tokens, undefined);
    const next = applyCommand(start, { op: "resizeArtboard", id: "ab1", width: 600, height: 600, mode: "fixed" });
    assert.equal(next.ok, true);
    assert.equal(next.doc?.tokens, undefined);
    assert.equal(next.doc?.styles, undefined);
    assert.equal(findObject(next.doc!, "r1")?.obj.x, 40);
  });
});

describe("resize modes", () => {
  it("fixed keeps object coordinates and can crop", () => {
    const start = docOf([makeRect({ id: "r1", name: "塊", x: 700, y: 40, width: 80, height: 40, artboardId: "ab1" })]);
    const next = applyCommand(start, { op: "resizeArtboard", id: "ab1", width: 390, height: 844, mode: "fixed" });
    assert.equal(next.ok, true);
    const board = next.doc!.artboards!.find((a) => a.id === "ab1")!;
    assert.equal(board.width, 390);
    assert.equal(findObject(next.doc!, "r1")?.obj.x, 700);
    const issues = auditDoc(next.doc!);
    assert.ok(issues.some((i) => i.kind === "overflow" && i.objectIds.includes("r1")));
  });

  it("scale shrinks objects proportionally from the artboard origin", () => {
    const start = docOf([makeRect({ id: "r1", name: "塊", x: 0, y: 0, width: 100, height: 80, artboardId: "ab1" })]);
    const next = applyCommand(start, { op: "resizeArtboard", id: "ab1", width: 400, height: 300, mode: "scale" });
    assert.equal(next.ok, true);
    const s = uniformScaleFactor(800, 600, 400, 300);
    assert.equal(s, 0.5);
    const obj = findObject(next.doc!, "r1")!.obj;
    assert.equal(obj.x, 0);
    assert.ok("width" in obj && Math.abs(obj.width - 50) < 0.5);
  });

  it("reflow keeps a right-pinned object on the right", () => {
    const start = docOf([makeRect({ id: "r1", name: "塊", x: 700, y: 40, width: 80, height: 40, artboardId: "ab1" })]);
    const pinned = applyCommand(start, {
      op: "setConstraints",
      ids: ["r1"],
      constraints: { horizontal: "right", vertical: "top" },
    });
    const next = applyCommand(pinned.doc!, { op: "resizeArtboard", id: "ab1", width: 1000, height: 600, mode: "reflow" });
    assert.equal(next.ok, true);
    assert.equal(findObject(next.doc!, "r1")?.obj.x, 900);
  });
});

describe("adaptArtboard copy variants", () => {
  it("independent copies onto a new board and leaves the source untouched", () => {
    const start = docOf();
    const next = applyCommand(start, {
      op: "adaptArtboard",
      sourceId: "ab1",
      width: 390,
      height: 844,
      mode: "independent",
      name: "手機",
      kind: "phone",
    });
    assert.equal(next.ok, true);
    assert.equal(next.doc!.artboards!.length, 2);
    const phone = next.doc!.artboards!.find((a) => a.name.startsWith("手機"));
    assert.ok(phone);
    assert.equal(phone!.kind, "phone");
    assert.equal(phone!.parentId, "ab1");
    assert.equal(next.doc!.artboards!.find((a) => a.id === "ab1")?.width, 800);
    assert.equal(findObject(next.doc!, "r1")?.obj.x, 40);
    const clones = next.doc!.layers[0]!.objects.filter((o) => o.artboardId === phone!.id);
    assert.equal(clones.length, 1);
    assert.notEqual(clones[0]!.id, "r1");
  });

  it("scale copy does not mutate the source object size", () => {
    const start = docOf();
    const next = applyCommand(start, {
      op: "adaptArtboard",
      sourceId: "ab1",
      width: 400,
      height: 300,
      mode: "scale",
      placement: "copy",
    });
    const src = findObject(next.doc!, "r1")!.obj;
    assert.ok("width" in src && src.width === 100);
    const destId = next.result?.artboardId as string;
    const clone = next.doc!.layers[0]!.objects.find((o) => o.artboardId === destId)!;
    assert.ok("width" in clone && Math.abs(clone.width - 50) < 0.5);
  });
});

describe("agent cannot auto-reflow", () => {
  it("wraps adaptArtboard from mcp/agent as proposeChanges", () => {
    const start = docOf();
    const cmd = {
      op: "adaptArtboard" as const,
      sourceId: "ab1",
      width: 390,
      height: 844,
      mode: "reflow" as const,
    };
    assert.equal(adaptSyncProposal(start, cmd, "canvas"), null);
    const gated = adaptSyncProposal(start, cmd, "agent");
    assert.ok(gated);
    assert.equal(gated!.op, "proposeChanges");
    assert.equal(gated!.commands[0]?.op, "adaptArtboard");
    const mcp = adaptSyncProposal(start, { op: "batch", commands: [cmd] }, "mcp");
    assert.ok(mcp);
    assert.equal(mcp!.op, "proposeChanges");
  });
});

describe("parse aliases", () => {
  it("accepts pin/proportional/layout aliases and rejects independent on resize", () => {
    const pin = parseCommand({ op: "resize_artboard", id: "ab1", width: 390, height: 844, mode: "pin" });
    assert.equal(pin.ok, true);
    if (pin.ok) {
      assert.equal(pin.command.op, "resizeArtboard");
      if (pin.command.op === "resizeArtboard") assert.equal(pin.command.mode, "fixed");
    }
    const bad = parseCommand({ op: "resizeArtboard", id: "ab1", width: 390, height: 844, mode: "independent" });
    assert.equal(bad.ok, false);
  });
});

describe("responsive audit", () => {
  it("flags a tiny control on a phone board as a touch target", () => {
    const start = docOf([makeRect({ id: "btn", name: "按鈕", x: 20, y: 20, width: 24, height: 24, artboardId: "ab1" })]);
    start.artboards = [{ id: "ab1", name: "手機", x: 0, y: 0, width: 390, height: 844, background: "#f3f1ec", kind: "phone" }];
    const issues = auditDoc(start);
    const touch = issues.find((i) => i.kind === "touch-target");
    assert.ok(touch);
    assert.ok(touch!.fix);
    const fixed = applyCommand(start, touch!.fix!.commands[0]!);
    const obj = findObject(fixed.doc!, "btn")!.obj;
    assert.ok("width" in obj && obj.width >= 43);
  });

  it("flags overflowing text after a fixed shrink", () => {
    const start = docOf([
      makeText({
        id: "t1",
        name: "長文",
        x: 20,
        y: 20,
        text: "第一行\n第二行\n第三行",
        width: 200,
        fontSize: 20,
        lineHeight: 1,
        autoHeight: false,
        height: 22,
        artboardId: "ab1",
      }),
    ]);
    const issues = auditDoc(start);
    assert.ok(issues.some((i) => i.kind === "text-overflow"));
    const t = findObject(start, "t1")!.obj as TextObj;
    assert.equal(t.autoHeight, false);
  });
});

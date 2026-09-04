import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import { useMcp } from "@/lib/editor/mcp-store";
import { useEditor } from "@/lib/editor/store";
import type { McpDesignPatch } from "@/lib/mcp/types";

function patch(): McpDesignPatch {
  return {
    verified: true,
    title: "幽靈修正",
    summary: "舊任務",
    kind: "commands",
    commands: [{ op: "moveObjects", ids: ["a"], dx: 9, dy: 0 }],
    citations: [],
  };
}

describe("mcp session abort", () => {
  afterEach(() => {
    useMcp.setState({
      pending: null,
      lastPatch: null,
      lastResource: null,
      busy: false,
      error: null,
      logs: [],
      callGeneration: 0,
    });
    useEditor.setState({ doc: null, proposal: null, proposalDoc: null, lastCommand: null });
  });

  it("stopSession bumps generation and drops pending plus last patch", () => {
    const p = patch();
    useMcp.setState({ lastPatch: p, pending: null, callGeneration: 3, lastResource: null, busy: true });
    useMcp.getState().stopSession();
    assert.equal(useMcp.getState().callGeneration, 4);
    assert.equal(useMcp.getState().lastPatch, null);
    assert.equal(useMcp.getState().pending, null);
    assert.equal(useMcp.getState().busy, false);
    assert.equal(useMcp.getState().applyPatch(p), false);
  });

  it("clearTranscript also stops the live session", () => {
    useMcp.setState({ lastPatch: patch(), logs: [], callGeneration: 1 });
    useMcp.getState().clearTranscript();
    assert.equal(useMcp.getState().lastPatch, null);
    assert.equal(useMcp.getState().logs.length, 0);
    assert.ok(useMcp.getState().callGeneration > 1);
  });

  it("applyPatch refuses a stale patch after stop even with a live doc", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    doc.layers[0]!.objects = [makeRect({ id: "a", x: 10, y: 10, width: 12, height: 12 })];
    useEditor.setState({ doc, status: "ready", proposal: null });
    const p = patch();
    useMcp.setState({ lastPatch: p, callGeneration: 1 });
    useMcp.getState().stopSession();
    assert.equal(useMcp.getState().applyPatch(p), false);
    assert.equal(useEditor.getState().proposal, null);
    assert.equal(useEditor.getState().doc!.layers[0]!.objects[0]?.x, 10);
  });
});

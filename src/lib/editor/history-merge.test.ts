import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  shouldMergeAgentBurst,
  shouldMergeCanvasGesture,
  shouldMergeNudge,
  shouldMergeRepeat,
  shouldMergeText,
  sameIds,
  gestureOpFromLabel,
  NUDGE_MERGE_MS,
  TEXT_MERGE_MS,
  AGENT_BURST_MS,
} from "@/lib/editor/history-merge";

const base = { ok: true, op: "moveObjects", source: "shortcut", at: 1000, affectedIds: ["a"] };

describe("history-merge", () => {
  it("merges consecutive shortcut nudges on the same ids", () => {
    const last = { ok: true, op: "moveObjects", source: "shortcut", at: 1000, affectedIds: ["a", "b"] };
    assert.equal(shouldMergeNudge(last, ["a", "b"], 1400), true);
  });

  it("does not merge after the window, different ids, or canvas drags", () => {
    const last = { ok: true, op: "moveObjects", source: "shortcut", at: 1000, affectedIds: ["a"] };
    assert.equal(shouldMergeNudge(last, ["a"], 2000), false);
    assert.equal(shouldMergeNudge(last, ["b"], 1100), false);
    assert.equal(shouldMergeNudge({ ...last, source: "canvas" }, ["a"], 1100), false);
    assert.equal(shouldMergeNudge(null, ["a"], 1100), false);
  });

  it("merges repeated z-order nudges", () => {
    const last = { ok: true, op: "nudgeZ", source: "shortcut", at: 1000, affectedIds: ["a"] };
    assert.equal(shouldMergeRepeat(last, ["a"], "nudgeZ", 1300), true);
    assert.equal(shouldMergeRepeat(last, ["a"], "moveObjects", 1300), false);
  });

  it("stress: 500 nudges inside the window stay mergeable", () => {
    let last = { ...base };
    for (let i = 1; i <= 500; i++) {
      const now = 1000 + i * 10;
      assert.equal(shouldMergeNudge(last, ["a"], now), true, `step ${i}`);
      last = { ...last, at: now };
    }
  });

  it("stress: 200 nudges outside the window never merge", () => {
    let last = { ...base };
    for (let i = 1; i <= 200; i++) {
      const now = last.at + NUDGE_MERGE_MS + 1;
      assert.equal(shouldMergeNudge(last, ["a"], now), false);
      last = { ...last, at: now };
    }
  });

  it("merges canvas gestures on the same ids and op", () => {
    const last = { ok: true, op: "moveObjects", source: "canvas", at: 1000, affectedIds: ["a"] };
    assert.equal(shouldMergeCanvasGesture(last, ["a"], "moveObjects", 1500), true);
    assert.equal(shouldMergeCanvasGesture(last, ["a"], "scaleObjects", 1500), false);
    assert.equal(shouldMergeCanvasGesture({ ...last, source: "shortcut" }, ["a"], "moveObjects", 1500), false);
    assert.equal(shouldMergeCanvasGesture(last, ["b"], "moveObjects", 1500), false);
  });

  it("maps drag labels to mergeable ops", () => {
    assert.equal(gestureOpFromLabel("移動"), "moveObjects");
    assert.equal(gestureOpFromLabel("縮放"), "scaleObjects");
    assert.equal(gestureOpFromLabel("旋轉"), "rotateObjects");
    assert.equal(gestureOpFromLabel("筆刷"), null);
  });

  it("merges text edits on the same ids within the typing window", () => {
    const last = { ok: true, op: "updateText", source: "canvas", at: 1000, affectedIds: ["t1"] };
    assert.equal(shouldMergeText(last, ["t1"], 2500), true);
    assert.equal(shouldMergeText(last, ["t1"], 1000 + TEXT_MERGE_MS + 1), false);
    assert.equal(shouldMergeText(last, ["t2"], 1100), false);
    assert.equal(shouldMergeText(last, ["t1"], 1100, undefined, "agent"), false);
  });

  it("stress: 300 text keystrokes on the same object merge", () => {
    let last = { ok: true, op: "updateText", source: "canvas", at: 0, affectedIds: ["t"] };
    for (let i = 1; i <= 300; i++) {
      const now = i * 20;
      assert.equal(shouldMergeText(last, ["t"], now), true);
      last = { ...last, at: now };
    }
  });

  it("one AI burst merges regardless of op, never with canvas", () => {
    const last = { ok: true, op: "updateText", source: "agent", at: 1000, affectedIds: ["a"] };
    assert.equal(shouldMergeAgentBurst(last, "agent", 2000), true);
    assert.equal(shouldMergeAgentBurst(last, "agent", 1000 + AGENT_BURST_MS + 1), false);
    assert.equal(shouldMergeAgentBurst(last, "canvas", 1100), false);
    assert.equal(shouldMergeAgentBurst(last, "mcp", 1100), false);
    assert.equal(shouldMergeAgentBurst({ ...last, source: "mcp" }, "mcp", 1800), true);
  });

  it("sameIds is order-insensitive and empty-safe", () => {
    assert.equal(sameIds(["a", "b"], ["b", "a"]), true);
    assert.equal(sameIds([], []), true);
    assert.equal(sameIds(["a"], ["a", "b"]), false);
  });

  it("stress: 200 canvas gestures on the same ids stay mergeable", () => {
    let last = { ok: true, op: "moveObjects", source: "canvas", at: 0, affectedIds: ["a"] };
    for (let i = 1; i <= 200; i++) {
      const now = i * 10;
      assert.equal(shouldMergeCanvasGesture(last, ["a"], "moveObjects", now), true, `gesture ${i}`);
      last = { ...last, at: now };
    }
  });

  it("stress: 100 AI commands in one burst merge, then a canvas op does not", () => {
    let last = { ok: true, op: "updateText", source: "agent", at: 0, affectedIds: ["a"] };
    for (let i = 1; i <= 100; i++) {
      const now = i * 5;
      assert.equal(shouldMergeAgentBurst(last, "agent", now), true, `burst ${i}`);
      last = { ...last, at: now, op: i % 2 ? "moveObjects" : "updateColor" };
    }
    assert.equal(shouldMergeAgentBurst(last, "canvas", last.at + 10), false);
    assert.equal(shouldMergeCanvasGesture(last, ["a"], "moveObjects", last.at + 10), false);
  });

  it("does not merge brush or fill canvas ops", () => {
    const last = { ok: true, op: "筆刷", source: "canvas", at: 1000, affectedIds: ["px"] };
    assert.equal(shouldMergeCanvasGesture(last, ["px"], "筆刷", 1100), false);
    assert.equal(gestureOpFromLabel("橡皮擦"), null);
    assert.equal(gestureOpFromLabel("填色"), null);
  });

  it("failed records never merge", () => {
    const last = { ok: false, op: "moveObjects", source: "shortcut", at: 1000, affectedIds: ["a"] };
    assert.equal(shouldMergeNudge(last, ["a"], 1100), false);
    assert.equal(shouldMergeText({ ...last, op: "updateText", source: "canvas" }, ["a"], 1100), false);
    assert.equal(shouldMergeAgentBurst({ ...last, source: "agent" }, "agent", 1100), false);
  });
});

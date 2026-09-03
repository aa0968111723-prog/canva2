import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { shouldMergeNudge } from "@/lib/editor/history-merge";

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
});

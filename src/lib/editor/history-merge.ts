export const NUDGE_MERGE_MS = 800;
export const GESTURE_MERGE_MS = 800;
export const TEXT_MERGE_MS = 2000;
export const AGENT_BURST_MS = 1500;

export type MergeRecord = {
  ok: boolean;
  op: string;
  source?: string;
  at: number;
  affectedIds: string[];
} | null;

export const MERGEABLE_GESTURE_OPS = new Set([
  "moveObjects",
  "scaleObjects",
  "rotateObjects",
  "resizeArtboard",
  "moveArtboard",
  "updateObject",
  "node",
  "gradient",
]);

export const GESTURE_LABEL_OP: Record<string, string> = {
  移動: "moveObjects",
  旋轉: "rotateObjects",
  縮放: "scaleObjects",
  調整畫板: "resizeArtboard",
  移動畫板: "moveArtboard",
  節點: "node",
  漸層: "gradient",
};

export function sameIds(a: string[], b: string[]) {
  if (a.length !== b.length) return false;
  if (a.length === 0) return true;
  const set = new Set(a);
  return b.every((id) => set.has(id));
}

export function shouldMergeNudge(
  last: MergeRecord,
  ids: string[],
  now: number,
  windowMs = NUDGE_MERGE_MS,
) {
  return shouldMergeRepeat(last, ids, "moveObjects", now, windowMs);
}

export function shouldMergeRepeat(
  last: MergeRecord,
  ids: string[],
  op: string,
  now: number,
  windowMs = NUDGE_MERGE_MS,
) {
  if (!last?.ok || last.op !== op || last.source !== "shortcut") return false;
  if (now - last.at > windowMs) return false;
  if (last.affectedIds.length !== ids.length) return false;
  const set = new Set(ids);
  return last.affectedIds.every((id) => set.has(id));
}

/** Consecutive pointer gestures (drag / resize / rotate) on the same ids. Unlike shortcut merge, source must be canvas. */
export function shouldMergeCanvasGesture(
  last: MergeRecord,
  ids: string[],
  op: string,
  now: number,
  windowMs = GESTURE_MERGE_MS,
) {
  if (!last?.ok || last.source !== "canvas") return false;
  if (last.op !== op) return false;
  if (!MERGEABLE_GESTURE_OPS.has(op)) return false;
  if (now - last.at > windowMs) return false;
  return sameIds(last.affectedIds, ids);
}

/** Inspector / overlay text edits on the same objects within a typing session. Never merges AI sources. */
export function shouldMergeText(
  last: MergeRecord,
  ids: string[],
  now: number,
  windowMs = TEXT_MERGE_MS,
  source?: string,
) {
  if (!last?.ok || last.op !== "updateText") return false;
  if (source === "agent" || source === "mcp" || last.source === "agent" || last.source === "mcp") return false;
  if (now - last.at > windowMs) return false;
  if (!ids.length) return false;
  return sameIds(last.affectedIds, ids);
}

/** One AI / MCP turn is a single undo step. Does not merge with canvas or shortcuts. */
export function shouldMergeAgentBurst(
  last: MergeRecord,
  source: string | undefined,
  now: number,
  windowMs = AGENT_BURST_MS,
) {
  if (source !== "agent" && source !== "mcp") return false;
  if (!last?.ok) return false;
  if (last.source !== source) return false;
  if (now - last.at > windowMs) return false;
  return true;
}

export function gestureOpFromLabel(label: string) {
  return GESTURE_LABEL_OP[label] ?? null;
}

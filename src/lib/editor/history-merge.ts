export function shouldMergeNudge(
  last: { ok: boolean; op: string; source?: string; at: number; affectedIds: string[] } | null,
  ids: string[],
  now: number,
  windowMs = 800,
) {
  if (!last?.ok || last.op !== "moveObjects" || last.source !== "shortcut") return false;
  if (now - last.at > windowMs) return false;
  if (last.affectedIds.length !== ids.length) return false;
  const set = new Set(ids);
  return last.affectedIds.every((id) => set.has(id));
}

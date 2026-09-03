export type KeyMods = { shift: boolean; alt: boolean; meta: boolean; ctrl: boolean };
export type ModId = "constrain" | "center" | "nosnap" | "duplicate";

export function effectiveMods(locked: ModId[], held: ModId[], keys: KeyMods) {
  const set = new Set<ModId>([...locked, ...held]);
  if (keys.shift) set.add("constrain");
  if (keys.alt) set.add("center");
  if (keys.meta || keys.ctrl) set.add("duplicate");
  return {
    constrain: set.has("constrain"),
    center: set.has("center"),
    nosnap: set.has("nosnap"),
    duplicate: set.has("duplicate"),
  };
}

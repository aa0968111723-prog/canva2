const KEY = "folio-workspace-prefs";

export type WorkspacePrefs = {
  snapOn?: boolean;
  showGuides?: boolean;
  showGrid?: boolean;
  cmdPos?: { left: number; bottom: number };
  ignoredAudit?: Record<string, string[]>;
};

export function loadWorkspacePrefs(): WorkspacePrefs {
  if (typeof localStorage === "undefined") return {};
  try {
    return JSON.parse(localStorage.getItem(KEY) || "{}") as WorkspacePrefs;
  } catch {
    return {};
  }
}

export function saveWorkspacePrefs(patch: WorkspacePrefs) {
  if (typeof localStorage === "undefined") return;
  try {
    const cur = loadWorkspacePrefs();
    localStorage.setItem(KEY, JSON.stringify({ ...cur, ...patch }));
  } catch {
    /* ignore */
  }
}

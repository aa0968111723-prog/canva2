import { shortcutGroups } from "@/lib/editor/shortcuts";
import { useEditor } from "@/lib/editor/store";

export function ShortcutOverlay() {
  const open = useEditor((s) => s.helpOpen);
  const persona = useEditor((s) => s.persona);
  if (!open) return null;
  const groups = shortcutGroups(persona);
  return (
    <div
      className="absolute inset-0 z-40 flex items-end justify-center bg-bg/55 p-3 sm:items-center"
      data-testid="shortcut-overlay"
      onPointerDown={() => useEditor.getState().setHelpOpen(false)}
    >
      <div
        role="dialog"
        aria-label="快捷鍵"
        className="max-h-[78dvh] w-full max-w-2xl overflow-y-auto rounded-lg border border-border bg-elevated p-4 shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-medium">快捷鍵與手勢</h2>
            <p className="mt-1 text-xs text-muted">單指選取拖曳、雙指縮放平移、長按開物件選單。空白鍵平移畫布。</p>
          </div>
          <button
            type="button"
            className="h-11 rounded-md px-3 text-xs text-muted hover:bg-surface hover:text-fg"
            onClick={() => useEditor.getState().setHelpOpen(false)}
          >
            關閉
          </button>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          {groups.map((g) => (
            <section key={g.title}>
              <h3 className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">{g.title}</h3>
              <ul className="flex flex-col gap-1">
                {g.rows.map((row) => (
                  <li key={`${g.title}-${row.label}`} className="flex items-center justify-between gap-3 py-0.5">
                    <span className="text-xs text-fg">{row.label}</span>
                    <kbd className="shrink-0 rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-micro text-muted">
                      {row.keys}
                    </kbd>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}

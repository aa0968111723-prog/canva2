import { useEffect, useMemo, useState } from "react";
import { filterPalette, paletteItems } from "@/lib/editor/shortcuts";
import { runHotkey } from "@/lib/editor/run-hotkey";
import { useEditor } from "@/lib/editor/store";

export function CommandPalette() {
  const open = useEditor((s) => s.paletteOpen);
  const persona = useEditor((s) => s.persona);
  const [q, setQ] = useState("");
  const [active, setActive] = useState(0);
  const items = useMemo(() => filterPalette(paletteItems(persona), q), [persona, q]);

  useEffect(() => {
    if (!open) {
      setQ("");
      setActive(0);
    }
  }, [open]);

  useEffect(() => {
    setActive(0);
  }, [q]);

  if (!open) return null;

  const run = (index: number) => {
    const item = items[index];
    if (!item) return;
    useEditor.getState().setPaletteOpen(false);
    runHotkey(item.action);
  };

  return (
    <div
      className="absolute inset-0 z-40 flex items-start justify-center bg-bg/55 px-3 pt-[12vh]"
      data-testid="command-palette"
      onPointerDown={() => useEditor.getState().setPaletteOpen(false)}
    >
      <div
        role="dialog"
        aria-label="指令搜尋"
        className="w-full max-w-lg overflow-hidden rounded-lg border border-border bg-elevated shadow-xl"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <input
          autoFocus
          value={q}
          aria-label="搜尋指令"
          placeholder="搜尋工具、翻轉、縮放…"
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((i) => Math.min(items.length - 1, i + 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((i) => Math.max(0, i - 1));
            } else if (e.key === "Enter") {
              e.preventDefault();
              run(active);
            }
          }}
          className="h-12 w-full border-b border-hairline bg-transparent px-4 text-sm outline-none"
        />
        <ul className="max-h-[46dvh] overflow-y-auto p-1">
          {items.length ? (
            items.map((item, i) => (
              <li key={item.id}>
                <button
                  type="button"
                  data-active={i === active ? "true" : "false"}
                  className={`flex h-11 w-full items-center justify-between rounded-md px-3 text-left text-sm ${
                    i === active ? "bg-surface text-fg" : "text-muted hover:bg-surface/70 hover:text-fg"
                  }`}
                  onMouseEnter={() => setActive(i)}
                  onClick={() => run(i)}
                >
                  <span>{item.label}</span>
                  {item.hint ? <kbd className="font-mono text-micro text-subtle">{item.hint}</kbd> : null}
                </button>
              </li>
            ))
          ) : (
            <li className="px-3 py-6 text-center text-sm text-muted">沒有符合的指令。</li>
          )}
        </ul>
      </div>
    </div>
  );
}

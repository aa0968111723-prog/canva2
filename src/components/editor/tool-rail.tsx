import { useEffect, useRef, useState } from "react";
import { ChevronLeft } from "lucide-react";
import { ToolGlyph } from "@/components/editor/tool-icons";
import { groupsFor, TOOL_LABEL } from "@/lib/editor/catalog";
import { toolShortcutLabel } from "@/lib/editor/shortcuts";
import { useEditor } from "@/lib/editor/store";
import type { ToolId } from "@/lib/documents/types";
import { cn } from "@/lib/utils";

export function ToolRail({ onPicked }: { onPicked?: () => void }) {
  const persona = useEditor((s) => s.persona);
  const tool = useEditor((s) => s.tool);
  const groups = groupsFor(persona);
  const [fly, setFly] = useState<{ tools: ToolId[]; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const close = () => setFly(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, []);

  const pick = (id: ToolId) => {
    useEditor.getState().setTool(id);
    onPicked?.();
    setFly(null);
  };

  return (
    <div className="flex h-full flex-col items-center gap-1 border-r border-hairline bg-surface py-2" data-testid="tool-rail">
      {groups.map((g) => {
        const active = g.tools.includes(tool) ? tool : g.tools[0]!;
        const shortcut = toolShortcutLabel(active, persona);
        const title = shortcut ? `${TOOL_LABEL[active]}（${shortcut}）` : TOOL_LABEL[active];
        return (
          <button
            key={g.id}
            type="button"
            data-testid={`tool-${active}`}
            aria-label={title}
            title={title}
            onPointerDown={(e) => {
              e.stopPropagation();
              if (g.tools.length > 1) {
                const el = e.currentTarget;
                timer.current = setTimeout(() => {
                  const r = el.getBoundingClientRect();
                  setFly({ tools: g.tools, x: r.right + 8, y: r.top });
                }, 380);
              }
            }}
            onPointerUp={() => {
              if (timer.current) {
                clearTimeout(timer.current);
                timer.current = null;
              }
            }}
            onClick={() => pick(active)}
            className={cn(
              "flex size-11 items-center justify-center rounded-md",
              g.tools.includes(tool) ? "bg-elevated text-fg" : "text-muted hover:bg-elevated/70 hover:text-fg",
            )}
          >
            <ToolGlyph id={active} />
          </button>
        );
      })}
      <div className="mt-auto">
        <button
          type="button"
          aria-label="收合工具列"
          onClick={() => useEditor.getState().toggleRail("left")}
          className="hidden size-11 items-center justify-center text-subtle hover:text-fg lg:flex"
        >
          <ChevronLeft className="size-4" />
        </button>
      </div>
      {fly ? (
        <div
          className="fixed z-50 flex flex-col gap-1 rounded-md border border-border bg-elevated p-1 shadow-xl"
          style={{ left: fly.x, top: fly.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {fly.tools.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => pick(id)}
              className={cn(
                "flex h-10 items-center gap-2 rounded-sm px-2 text-xs",
                tool === id ? "bg-surface text-fg" : "text-muted hover:bg-surface",
              )}
            >
              <ToolGlyph id={id} className="size-3.5" />
              <span className="flex-1">{TOOL_LABEL[id]}</span>
              {toolShortcutLabel(id, persona) ? (
                <kbd className="font-mono text-micro text-subtle">{toolShortcutLabel(id, persona)}</kbd>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

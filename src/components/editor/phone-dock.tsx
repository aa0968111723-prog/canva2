import { useEffect, useRef, useState } from "react";
import { Layers, MousePointer2, Shapes, Type, Brush } from "lucide-react";
import { ToolGlyph } from "@/components/editor/tool-icons";
import type { InspectTab } from "@/components/editor/inspector";
import { groupsFor, TOOL_LABEL } from "@/lib/editor/catalog";
import type { ToolId } from "@/lib/documents/types";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

type DockId = "select" | "shape" | "type" | "draw" | "inspect";

const DOCK: { id: DockId; label: string; group?: string }[] = [
  { id: "select", label: "選取", group: "select" },
  { id: "shape", label: "形狀", group: "shape" },
  { id: "type", label: "文字", group: "type" },
  { id: "draw", label: "繪製", group: "draw" },
  { id: "inspect", label: "檢查" },
];

function toolsFor(groupId: string, persona: "vector" | "pixel" | "export"): ToolId[] {
  const groups = groupsFor(persona);
  const hit = groups.find((g) => g.id === groupId);
  if (hit) return hit.tools;
  if (groupId === "draw") {
    const paint = groups.find((g) => g.id === "paint");
    if (paint) return paint.tools;
  }
  if (groupId === "shape") return ["rect", "ellipse", "polygon", "star", "line"];
  if (groupId === "type") return ["text"];
  if (groupId === "select") return ["move"];
  return [];
}

export function PhoneDock({
  sheetOpen,
  onInspect,
  onTool,
  showInspect = true,
}: {
  sheetOpen: boolean;
  onInspect: (tab: InspectTab) => void;
  onTool?: () => void;
  showInspect?: boolean;
}) {
  const persona = useEditor((s) => s.persona);
  const tool = useEditor((s) => s.tool);
  const [fly, setFly] = useState<{ tools: ToolId[]; x: number; y: number } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const last = useRef<Partial<Record<DockId, ToolId>>>({});

  useEffect(() => {
    const close = () => setFly(null);
    window.addEventListener("pointerdown", close);
    return () => window.removeEventListener("pointerdown", close);
  }, []);

  const pick = (id: ToolId) => {
    useEditor.getState().setTool(id);
    setFly(null);
    onTool?.();
  };

  return (
    <nav
      className="safe-bottom z-30 flex shrink-0 border-t border-hairline bg-surface px-1 pt-1"
      data-testid="phone-dock"
      aria-label="編輯工具"
    >
      {(showInspect ? DOCK : DOCK.filter((d) => d.id !== "inspect")).map((item) => {
        const tools = item.group ? toolsFor(item.group, persona) : [];
        const activeTool = tools.includes(tool) ? tool : (last.current[item.id] ?? tools[0]);
        const on = item.id === "inspect" ? sheetOpen : tools.includes(tool);
        const Icon =
          item.id === "select" ? MousePointer2 : item.id === "shape" ? Shapes : item.id === "type" ? Type : item.id === "draw" ? Brush : Layers;
        return (
          <button
            key={item.id}
            type="button"
            data-testid={item.id === "inspect" ? "open-studio" : item.id === "select" ? `tool-${activeTool ?? "move"}` : item.id === "shape" ? "open-tools" : undefined}
            aria-label={item.label}
            aria-pressed={on}
            aria-expanded={item.id === "inspect" ? sheetOpen : undefined}
            onPointerDown={(e) => {
              if (item.id === "inspect" || tools.length <= 1) return;
              e.stopPropagation();
              const el = e.currentTarget;
              timer.current = setTimeout(() => {
                const r = el.getBoundingClientRect();
                setFly({ tools, x: r.left + r.width / 2, y: r.top - 8 });
              }, 380);
            }}
            onPointerUp={() => {
              if (timer.current) {
                clearTimeout(timer.current);
                timer.current = null;
              }
            }}
            onClick={() => {
              if (item.id === "inspect") {
                onInspect("props");
                return;
              }
              if (!activeTool) return;
              last.current[item.id] = activeTool;
              pick(activeTool);
            }}
            className={cn(
              "flex h-16 min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-md",
              on ? "text-fg" : "text-muted",
            )}
          >
            {item.id === "select" && activeTool ? <ToolGlyph id={activeTool} className="size-4" /> : <Icon className="size-4" strokeWidth={1.6} />}
            <span className="text-micro font-medium">{item.label}</span>
          </button>
        );
      })}
      {fly ? (
        <div
          className="fixed z-50 flex -translate-x-1/2 -translate-y-full flex-col gap-1 rounded-lg border border-border bg-elevated p-1 shadow-xl"
          style={{ left: fly.x, top: fly.y }}
          onPointerDown={(e) => e.stopPropagation()}
        >
          {fly.tools.map((id) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                const group = DOCK.find((d) => d.group && toolsFor(d.group, persona).includes(id));
                if (group) last.current[group.id] = id;
                pick(id);
              }}
              className={cn(
                "flex h-11 items-center gap-2 rounded-md px-3 text-xs",
                tool === id ? "bg-surface text-fg" : "text-muted hover:bg-surface",
              )}
            >
              <ToolGlyph id={id} className="size-3.5" />
              {TOOL_LABEL[id]}
            </button>
          ))}
        </div>
      ) : null}
    </nav>
  );
}

import { History, Images, Layers, Map, Palette, PenLine, Plug, Scaling, SwatchBook, ScanSearch } from "lucide-react";
import type { StudioId } from "@/lib/documents/types";
import { STUDIO_LABEL } from "@/lib/editor/catalog";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

const ITEMS: { id: StudioId; icon: typeof Layers }[] = [
  { id: "layers", icon: Layers },
  { id: "assets", icon: Images },
  { id: "color", icon: Palette },
  { id: "stroke", icon: PenLine },
  { id: "transform", icon: Scaling },
  { id: "system", icon: SwatchBook },
  { id: "audit", icon: ScanSearch },
  { id: "mcp", icon: Plug },
  { id: "navigator", icon: Map },
  { id: "history", icon: History },
];

export function StudioRail() {
  const pinned = useEditor((s) => s.pinnedStudio);
  return (
    <div className="flex h-full flex-col items-center gap-1 border-l border-hairline bg-surface py-2" data-testid="studio-rail">
      {ITEMS.map((it) => {
        const Icon = it.icon;
        return (
          <button
            key={it.id}
            type="button"
            data-testid={`studio-${it.id}`}
            aria-label={STUDIO_LABEL[it.id]}
            onClick={() => useEditor.getState().setPinnedStudio(pinned === it.id ? null : it.id)}
            className={cn(
              "flex size-11 items-center justify-center rounded-md",
              pinned === it.id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated/70 hover:text-fg",
            )}
          >
            <Icon className="size-4" strokeWidth={1.6} />
          </button>
        );
      })}
    </div>
  );
}

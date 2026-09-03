import { useEffect, useRef } from "react";
import { Plus } from "lucide-react";
import { hasArtboards } from "@/lib/documents/artboards";
import type { Artboard, FolioDoc } from "@/lib/documents/types";
import { sourceOfArtboard, SITE_MODE_META } from "@/lib/site/source";
import { rasterizeRegion } from "@/lib/editor/draw";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function ArtboardStrip() {
  const doc = useEditor((s) => s.doc);
  const selected = useEditor((s) => s.selectedArtboardId);
  const tick = useEditor((s) => s.tick);
  if (!doc || !hasArtboards(doc)) return null;
  const boards = doc.artboards ?? [];

  const pick = (id: string) => {
    const host = document.querySelector("[data-canvas-host]");
    const r = host?.getBoundingClientRect();
    if (r) useEditor.getState().focusArtboard(id, r.width, r.height);
    else useEditor.getState().selectArtboard(id);
  };

  return (
    <div
      className="flex h-[4.75rem] shrink-0 items-center gap-2 overflow-x-auto border-t border-hairline bg-surface px-2 touch-pan-x"
      data-testid="artboard-strip"
    >
      {boards.map((b) => (
        <button
          key={b.id}
          type="button"
          data-testid={`artboard-thumb-${b.name}`}
          onClick={() => pick(b.id)}
          className={cn(
            "flex h-[3.75rem] shrink-0 flex-col items-center justify-end gap-1 rounded-md px-1.5 pt-1",
            selected === b.id ? "bg-elevated" : "hover:bg-elevated/60",
          )}
        >
          <Thumb doc={doc} board={b} selected={selected === b.id} tick={tick} />
          <span className="max-w-16 truncate font-mono text-micro text-muted">
            {doc && sourceOfArtboard(doc, b) ? `${SITE_MODE_META[sourceOfArtboard(doc, b)!.mode].short} · ${b.name}` : b.name}
          </span>
        </button>
      ))}
      <button
        type="button"
        data-testid="add-artboard-strip"
        aria-label="新增畫板"
        onClick={() => useEditor.getState().setAddBoardOpen(true)}
        className="flex size-11 shrink-0 items-center justify-center rounded-md border border-dashed border-border text-muted hover:bg-elevated hover:text-fg"
      >
        <Plus className="size-4" />
      </button>
    </div>
  );
}

function Thumb({ doc, board, selected, tick }: { doc: FolioDoc; board: Artboard; selected: boolean; tick: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const maxH = 36;
    const maxW = 56;
    const scale = Math.min(maxW / board.width, maxH / board.height);
    try {
      const src = rasterizeRegion(doc, board, scale, board.background);
      canvas.width = src.width;
      canvas.height = src.height;
      const ctx = canvas.getContext("2d");
      ctx?.drawImage(src, 0, 0);
    } catch {
      /* empty */
    }
  }, [doc, board, doc.updatedAt, tick]);

  return (
    <canvas
      ref={ref}
      className={cn("max-h-9 max-w-14 rounded-xs bg-paper shadow-sm", selected ? "ring-1 ring-accent" : "ring-1 ring-border")}
    />
  );
}

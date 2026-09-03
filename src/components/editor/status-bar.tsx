import { Grid3x3, Magnet, Ruler } from "lucide-react";
import { ChromeBtn } from "@/components/editor/chrome-btn";
import { exportFrame, hasArtboards } from "@/lib/documents/artboards";
import { sourceOfArtboard, SITE_MODE_META } from "@/lib/site/source";
import { McpStatusChip } from "@/components/editor/mcp-panel";
import { TOOL_LABEL } from "@/lib/editor/catalog";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function StatusBar({ compact }: { compact?: boolean }) {
  const tool = useEditor((s) => s.tool);
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const abId = useEditor((s) => s.selectedArtboardId);
  const zoom = useEditor((s) => s.zoom);
  const snapOn = useEditor((s) => s.snapOn);
  const showGuides = useEditor((s) => s.showGuides);
  const showGrid = useEditor((s) => s.showGrid);
  const persona = useEditor((s) => s.persona);
  const saveState = useEditor((s) => s.saveState);
  const persistHint = useEditor((s) => s.persistHint);
  const last = useEditor((s) => s.lastCommand);
  const frame = doc ? exportFrame(doc, abId) : null;
  const source = doc && frame ? sourceOfArtboard(doc, frame.id === "__page__" ? null : frame) : null;
  const personaLabel = persona === "pixel" ? "像素" : persona === "export" ? "匯出" : "向量";
  const saveLabel =
    saveState === "saving" ? "保存中" : saveState === "unsaved" ? "未保存" : saveState === "error" ? "保存失敗" : "已保存";
  const selection = ids.length ? `${ids.length} 個物件` : "未選取";

  if (compact) {
    return (
      <footer
        className="flex h-8 shrink-0 items-center gap-2 overflow-hidden border-t border-hairline bg-surface px-3 text-2xs text-muted"
        data-testid="status-bar"
      >
        <span className="font-medium text-fg">{TOOL_LABEL[tool]}</span>
        <span className="text-subtle">·</span>
        <span className="truncate">{selection}</span>
        {frame && hasArtboards(doc!) ? (
          <>
            <span className="text-subtle">·</span>
            <span className="truncate font-mono tabular-nums" data-testid="export-frame">
              {frame.name}
            </span>
          </>
        ) : null}
        {source ? (
          <>
            <span className="text-subtle">·</span>
            <span className="shrink-0 font-mono uppercase tracking-wider" data-testid="status-site-mode">
              {SITE_MODE_META[source.mode].short}
            </span>
          </>
        ) : null}
        <McpStatusChip />
        <span className="ml-auto shrink-0 font-mono tabular-nums text-fg">{Math.round(zoom * 100)}%</span>
        {last && !last.ok ? <span className="shrink-0 text-danger">{last.error ?? "失敗"}</span> : null}
      </footer>
    );
  }

  return (
    <footer
      className="flex h-10 shrink-0 items-center gap-2 border-t border-hairline bg-surface px-3 text-2xs text-muted"
      data-testid="status-bar"
    >
      <span className="font-medium text-fg">{TOOL_LABEL[tool]}</span>
      <span className="text-subtle">·</span>
      <span>{selection}</span>
      {frame && hasArtboards(doc!) ? (
        <>
          <span className="text-subtle">·</span>
          <span className="truncate font-mono tabular-nums" data-testid="export-frame">
            {frame.name} · {Math.round(frame.width)}×{Math.round(frame.height)}
          </span>
        </>
      ) : null}
      {source ? (
        <>
          <span className="text-subtle">·</span>
          <span className="font-mono uppercase tracking-wider" data-testid="status-site-mode">
            {SITE_MODE_META[source.mode].short}
          </span>
        </>
      ) : null}
      <McpStatusChip />
      <span className="text-subtle">·</span>
      <span className="font-mono tabular-nums">{Math.round(zoom * 100)}%</span>
      <span className="ml-auto flex items-center gap-1">
        {last && !last.ok ? <span className="mr-2 text-danger">{last.error ?? "指令失敗"}</span> : null}
        <span className={cn(saveState === "error" ? "text-danger" : "text-subtle")}>
          {persistHint ? saveLabel : "暫存於此工作階段"}
        </span>
        <ChromeBtn label="吸附" pressed={snapOn} testId="toggle-snap" className="size-8" onClick={() => useEditor.getState().toggleSnap()}>
          <Magnet className="size-3.5" />
        </ChromeBtn>
        <ChromeBtn
          label="參考線"
          pressed={showGuides}
          testId="toggle-guides"
          className="size-8"
          onClick={() => useEditor.getState().toggleGuides()}
        >
          <Ruler className="size-3.5" />
        </ChromeBtn>
        <ChromeBtn label="格線" pressed={showGrid} testId="toggle-grid" className="size-8" onClick={() => useEditor.getState().toggleGrid()}>
          <Grid3x3 className="size-3.5" />
        </ChromeBtn>
        <span className="px-1 text-subtle">{personaLabel}</span>
      </span>
    </footer>
  );
}

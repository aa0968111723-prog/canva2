import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceAround,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceAround,
  Copy,
  Group,
  Plus,
  Trash2,
  Ungroup,
} from "lucide-react";
import type { ReactNode } from "react";
import { exportFrame, hasArtboards } from "@/lib/documents/artboards";
import { FONT_CHOICES, TOOL_LABEL } from "@/lib/editor/catalog";
import { runExport } from "@/lib/editor/export-doc";
import { selectedObjects } from "@/lib/editor/arrange";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

const OPTION_TOOLS = new Set([
  "pen",
  "pencil",
  "rect",
  "ellipse",
  "polygon",
  "star",
  "line",
  "text",
  "brush",
  "pixel-pencil",
  "eraser",
  "gradient",
  "fill",
  "crop",
  "marquee",
  "lasso",
  "node",
]);

export function ContextBar({ compact }: { compact?: boolean }) {
  const tool = useEditor((s) => s.tool);
  const persona = useEditor((s) => s.persona);
  const selected = useEditor((s) => s.selectedIds.length);
  const useful = persona === "export" || OPTION_TOOLS.has(tool) || selected > 0;
  if (compact && !useful) return null;
  return (
    <div
      className={cn(
        "flex items-center gap-2 overflow-x-auto px-2 no-callout",
        compact ? "h-11 shrink-0 border-t border-hairline bg-surface" : "h-10 shrink-0 border-b border-hairline bg-surface",
      )}
      data-testid="context-bar"
    >
      <span className="shrink-0 px-1.5 font-mono text-2xs uppercase tracking-wider text-subtle">{TOOL_LABEL[tool]}</span>
      <div className="h-4 w-px shrink-0 bg-border" />
      {persona === "export" ? <ExportBits /> : null}
      {tool === "move" || tool === "node" ? <SelectBits compact={compact} /> : null}
      {tool === "pen" ? <PenBits /> : null}
      {tool === "pencil" ? <PencilBits /> : null}
      {tool === "rect" || tool === "ellipse" || tool === "polygon" || tool === "star" || tool === "line" ? (
        <ShapeBits tool={tool} />
      ) : null}
      {tool === "text" ? <TextBits /> : null}
      {tool === "pen" || tool === "pencil" ? <DrawBits /> : null}
      {tool === "brush" || tool === "pixel-pencil" || tool === "eraser" ? <BrushBits /> : null}
      {tool === "crop" ? <span className="text-2xs text-muted">裁切尚未支援</span> : null}
      {tool === "marquee" ? <span className="text-2xs text-muted">拖出方框選取，Shift 加選</span> : null}
      {tool === "lasso" ? <span className="text-2xs text-muted">圈選物件</span> : null}
      {tool === "gradient" || tool === "fill" ? (
        <span className="text-2xs text-muted">在物件上拖曳套用漸層，點一下填色</span>
      ) : null}
    </div>
  );
}

function FrameChip() {
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => s.selectedArtboardId);
  if (!doc || !hasArtboards(doc)) return null;
  const frame = exportFrame(doc, ab);
  return (
    <span className="truncate font-mono text-2xs text-muted" data-testid="export-frame">
      {frame.name} · {Math.round(frame.width)}×{Math.round(frame.height)}
    </span>
  );
}

function SelectBits({ compact }: { compact?: boolean }) {
  const n = useEditor((s) => s.selectedIds.length);
  const abId = useEditor((s) => s.selectedArtboardId);
  const doc = useEditor((s) => s.doc);
  const persona = useEditor((s) => s.persona);
  const ids = useEditor((s) => s.selectedIds);
  const board = doc?.artboards?.find((a) => a.id === abId);
  const canBoard = !!doc;
  const obj = doc && ids[0] ? selectedObjects(doc, ids)[0] : null;
  const rot = obj ? Math.round(obj.rotation) : 0;
  const boardOnly = !!board && n === 0;
  const hit = compact ? "size-11" : "size-8";
  return (
    <>
      {persona !== "export" ? <FrameChip /> : null}
      {n ? <span className="text-2xs text-muted">{n} 個物件</span> : null}
      <BindBits />
      {!n && !board && persona !== "export" ? <span className="text-2xs text-muted">點選或拖曳</span> : null}
      {n ? (
        <>
          <IconBtn label="左對齊" className={hit} onClick={() => useEditor.getState().alignSelection("left")}>
            <AlignStartVertical className="size-3.5" />
          </IconBtn>
          <IconBtn label="水平置中" className={hit} onClick={() => useEditor.getState().alignSelection("hcenter")}>
            <AlignCenterVertical className="size-3.5" />
          </IconBtn>
          <IconBtn label="右對齊" className={hit} onClick={() => useEditor.getState().alignSelection("right")}>
            <AlignEndVertical className="size-3.5" />
          </IconBtn>
          <IconBtn label="上對齊" className={hit} onClick={() => useEditor.getState().alignSelection("top")}>
            <AlignStartHorizontal className="size-3.5" />
          </IconBtn>
          <IconBtn label="垂直置中" className={hit} onClick={() => useEditor.getState().alignSelection("vcenter")}>
            <AlignCenterHorizontal className="size-3.5" />
          </IconBtn>
          <IconBtn label="下對齊" className={hit} onClick={() => useEditor.getState().alignSelection("bottom")}>
            <AlignEndHorizontal className="size-3.5" />
          </IconBtn>
          <label className="flex shrink-0 items-center gap-1.5">
            <span className="text-2xs text-subtle">旋轉</span>
            <input
              type="number"
              value={rot}
              aria-label="旋轉角度"
              onChange={(e) => {
                const v = Number(e.target.value) || 0;
                useEditor.getState().dispatch({ op: "rotateObjects", ids, rotation: v, absolute: true }, "canvas");
              }}
              className="h-8 w-12 rounded-sm border border-border bg-elevated px-1 font-mono text-2xs tabular-nums"
            />
          </label>
          {n >= 3 ? (
            <>
              <IconBtn label="水平分布" className={hit} onClick={() => useEditor.getState().distributeSelection("h")}>
                <AlignHorizontalSpaceAround className="size-3.5" />
              </IconBtn>
              <IconBtn label="垂直分布" className={hit} onClick={() => useEditor.getState().distributeSelection("v")}>
                <AlignVerticalSpaceAround className="size-3.5" />
              </IconBtn>
            </>
          ) : null}
          <IconBtn label="複製" className={hit} onClick={() => useEditor.getState().duplicateSelection()}>
            <Copy className="size-3.5" />
          </IconBtn>
          {n >= 2 ? (
            <IconBtn label="群組" testId="group-selection" className={hit} onClick={() => useEditor.getState().groupSelection()}>
              <Group className="size-3.5" />
            </IconBtn>
          ) : null}
          <IconBtn label="解組" testId="ungroup-selection" className={hit} onClick={() => useEditor.getState().ungroupSelection()}>
            <Ungroup className="size-3.5" />
          </IconBtn>
          <IconBtn label="刪除" className={hit} onClick={() => useEditor.getState().deleteSelection()}>
            <Trash2 className="size-3.5" />
          </IconBtn>
        </>
      ) : null}
      {boardOnly ? (
        <>
          <IconBtn label="複製畫板" testId="duplicate-artboard" className={hit} onClick={() => useEditor.getState().duplicateArtboard(board.id)}>
            <Copy className="size-3.5" />
          </IconBtn>
          <IconBtn label="刪除畫板" testId="delete-artboard" className={hit} onClick={() => useEditor.getState().deleteArtboard(board.id)}>
            <Trash2 className="size-3.5" />
          </IconBtn>
        </>
      ) : null}
      {canBoard ? (
        <button
          type="button"
          data-testid="add-artboard"
          aria-label="新增畫板"
          title="新增畫板"
          onClick={() => useEditor.getState().setAddBoardOpen(true)}
          className="flex h-11 shrink-0 items-center gap-1 rounded-md px-2 text-muted hover:bg-elevated hover:text-fg"
        >
          <Plus className="size-3.5" />
          <span className="text-2xs">畫板</span>
        </button>
      ) : null}
    </>
  );
}

function ShapeBits({ tool }: { tool: string }) {
  const fill = useEditor((s) => s.fill);
  const stroke = useEditor((s) => s.stroke);
  const corner = useEditor((s) => s.rectCorner);
  const sides = useEditor((s) => s.polygonSides);
  const fillColor = fill.kind === "solid" ? fill.color : fill.kind === "none" ? "transparent" : "#161618";
  return (
    <>
      <Swatch color={fillColor} title="填色" onChange={(c) => useEditor.getState().setFill({ kind: "solid", color: c, opacity: 1 })} />
      <Swatch
        color={stroke.color}
        title="筆畫"
        onChange={(c) => useEditor.getState().setStroke({ color: c, width: Math.max(stroke.width, 1) })}
      />
      {tool === "rect" ? (
        <Slider label="圓角" value={corner} min={0} max={120} onChange={(v) => useEditor.getState().setOption({ rectCorner: v })} />
      ) : null}
      {tool === "polygon" || tool === "star" ? (
        <Slider label="邊數" value={sides} min={3} max={12} onChange={(v) => useEditor.getState().setOption({ polygonSides: v })} />
      ) : null}
    </>
  );
}

function TextBits() {
  const size = useEditor((s) => s.fontSize);
  const weight = useEditor((s) => s.fontWeight);
  const family = useEditor((s) => s.fontFamily);
  return (
    <>
      {FONT_CHOICES.map((f) => (
        <Chip key={f.id} on={family === f.id} onClick={() => useEditor.getState().setOption({ fontFamily: f.id })}>
          {f.label}
        </Chip>
      ))}
      <Slider label="字級" value={size} min={8} max={200} onChange={(v) => useEditor.getState().setOption({ fontSize: v })} />
      {([400, 500, 600] as const).map((w) => (
        <Chip key={w} on={weight === w} onClick={() => useEditor.getState().setOption({ fontWeight: w })}>
          {w === 400 ? "Reg" : w === 500 ? "Med" : "Sem"}
        </Chip>
      ))}
      <BindBits />
    </>
  );
}

function BindBits() {
  const ids = useEditor((s) => s.selectedIds);
  const doc = useEditor((s) => s.doc);
  const obj = doc && ids[0] ? selectedObjects(doc, ids)[0] : null;
  if (!obj || obj.type !== "text") return null;
  return (
    <label className="flex shrink-0 items-center gap-1.5">
      <span className="text-2xs text-subtle">參數</span>
      <input
        data-testid="bind-key"
        value={obj.bindKey ?? ""}
        placeholder="title"
        aria-label="綁定參數"
        onChange={(e) => {
          const key = e.target.value.replace(/[^\w]/g, "");
          useEditor.getState().dispatch({ op: "updateText", id: obj.id, bindKey: key || null }, "canvas");
        }}
        className="h-8 w-24 rounded-sm border border-border bg-elevated px-2 font-mono text-2xs text-fg"
      />
    </label>
  );
}

function PenBits() {
  const mode = useEditor((s) => s.penMode);
  return (
    <>
      <Chip on={mode === "sharp"} onClick={() => useEditor.getState().setPenMode("sharp")}>
        銳角
      </Chip>
      <Chip on={mode === "smooth"} onClick={() => useEditor.getState().setPenMode("smooth")}>
        平滑
      </Chip>
      <Chip on={mode === "curve"} onClick={() => useEditor.getState().setPenMode("curve")}>
        曲線
      </Chip>
    </>
  );
}

function PencilBits() {
  const stab = useEditor((s) => s.pencilStab);
  const close = useEditor((s) => s.pencilClose);
  return (
    <>
      <Slider label="穩筆" value={stab} min={0} max={0.9} step={0.05} onChange={(v) => useEditor.getState().setPencil({ pencilStab: v })} />
      <Chip on={close} onClick={() => useEditor.getState().setPencil({ pencilClose: !close })}>
        自動閉合
      </Chip>
    </>
  );
}

function DrawBits() {
  const stroke = useEditor((s) => s.stroke);
  return (
    <>
      <Swatch color={stroke.color} title="筆畫" onChange={(c) => useEditor.getState().setStroke({ color: c })} />
      <Slider
        label="粗細"
        value={stroke.width || 2}
        min={0.5}
        max={24}
        step={0.5}
        onChange={(v) => useEditor.getState().setStroke({ width: v })}
      />
    </>
  );
}

function BrushBits() {
  const size = useEditor((s) => s.brushSize);
  const hard = useEditor((s) => s.brushHardness);
  const op = useEditor((s) => s.brushOpacity);
  const fill = useEditor((s) => s.fill);
  const color = fill.kind === "solid" ? fill.color : "#ececec";
  return (
    <>
      <Swatch color={color} title="顏色" onChange={(c) => useEditor.getState().setFill({ kind: "solid", color: c, opacity: 1 })} />
      <Slider label="尺寸" value={size} min={1} max={120} onChange={(v) => useEditor.getState().setBrush({ brushSize: v })} />
      <Slider label="硬度" value={hard} min={0} max={1} step={0.01} onChange={(v) => useEditor.getState().setBrush({ brushHardness: v })} />
      <Slider label="透明" value={op} min={0.05} max={1} step={0.01} onChange={(v) => useEditor.getState().setBrush({ brushOpacity: v })} />
    </>
  );
}

function ExportBits() {
  const format = useEditor((s) => s.exportFormat);
  const scale = useEditor((s) => s.exportScale);
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => s.selectedArtboardId);
  const bg = useEditor((s) => s.exportBg);
  return (
    <>
      <FrameChip />
      {(["png", "jpg", "svg"] as const).map((f) => (
        <Chip key={f} on={format === f} onClick={() => useEditor.getState().setExport({ exportFormat: f })}>
          {f.toUpperCase()}
        </Chip>
      ))}
      {[1, 2, 3].map((n) => (
        <Chip key={n} on={scale === n} onClick={() => useEditor.getState().setExport({ exportScale: n })}>
          {n}×
        </Chip>
      ))}
      <button
        type="button"
        className="ml-auto h-11 shrink-0 rounded-md bg-accent px-3 text-xs font-medium text-accent-fg"
        onClick={() => {
          if (doc) runExport(doc, { format, scale, background: bg }, ab);
        }}
      >
        匯出
      </button>
      <button
        type="button"
        data-testid="publish-open-bar"
        className="h-11 shrink-0 rounded-md border border-border px-3 text-xs font-medium text-fg"
        onClick={() => useEditor.getState().setPublishOpen(true)}
      >
        發布
      </button>
    </>
  );
}

function Swatch({ color, title, onChange }: { color: string; title: string; onChange: (c: string) => void }) {
  return (
    <label className="relative flex size-11 shrink-0 items-center justify-center overflow-hidden rounded-sm border border-border" title={title}>
      <span className="absolute inset-0" style={{ background: color }} />
      <input
        type="color"
        aria-label={title}
        value={color === "transparent" ? "#f3f1ec" : color}
        onChange={(e) => onChange(e.target.value)}
        className="absolute inset-0 cursor-pointer opacity-0"
      />
    </label>
  );
}

function Slider({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (v: number) => void;
}) {
  return (
    <label className="flex h-11 shrink-0 items-center gap-2">
      <span className="text-2xs text-subtle">{label}</span>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="folio-slider w-20" />
      <span className="w-8 font-mono text-2xs tabular-nums text-muted">{Number.isInteger(value) ? value : value.toFixed(1)}</span>
    </label>
  );
}

function Chip({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("h-11 shrink-0 rounded-sm px-2.5 font-mono text-2xs", on ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
    >
      {children}
    </button>
  );
}

function IconBtn({
  label,
  onClick,
  children,
  testId,
  className,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      data-testid={testId}
      onClick={onClick}
      className={cn("flex size-8 shrink-0 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg", className)}
    >
      {children}
    </button>
  );
}

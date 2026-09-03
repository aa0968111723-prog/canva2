import { type ReactNode } from "react";
import { Copy, Eye, EyeOff, Lock, LockOpen, PanelRightClose, Trash2 } from "lucide-react";
import {
  ColorPanel,
  ExportBlock,
  HistoryPanel,
  LayersPanel,
  NavigatorPanel,
  StrokePanel,
  TransformPanel,
} from "@/components/editor/studio-panels";
import { DesignSystemPanel } from "@/components/editor/design-system-panel";
import { AuditPanel } from "@/components/editor/audit-panel";
import { McpPanel } from "@/components/editor/mcp-panel";
import { PersonaSwitch } from "@/components/editor/persona-switch";
import { ImportSiteForm } from "@/components/editor/import-site-form";
import { SitePanel } from "@/components/editor/site-panel";
import { Button } from "@/components/ui/button";
import { exportFrame } from "@/lib/documents/artboards";
import { sourceOfArtboard } from "@/lib/site/source";
import { TOOL_LABEL } from "@/lib/editor/catalog";
import { selectedObjects } from "@/lib/editor/arrange";
import { auditDoc, auditSummary } from "@/lib/design/audit";
import { CONSTRAINT_H, CONSTRAINT_V } from "@/lib/design/constraints";
import type { Constraints } from "@/lib/documents/types";
import { useEditor } from "@/lib/editor/store";
import { fitCanvas } from "@/components/editor/use-layout";
import { cn } from "@/lib/utils";

export type InspectTab = "props" | "layers" | "boards" | "system" | "audit" | "mcp";

const TABS: { id: InspectTab; label: string }[] = [
  { id: "props", label: "屬性" },
  { id: "layers", label: "圖層" },
  { id: "boards", label: "畫板" },
  { id: "system", label: "系統" },
  { id: "audit", label: "檢查" },
  { id: "mcp", label: "代理" },
];

const TYPE_LABEL: Record<string, string> = {
  rect: "矩形",
  ellipse: "橢圓",
  line: "直線",
  path: "路徑",
  polygon: "多邊形",
  text: "文字",
  slice: "切片",
  group: "群組",
};

export function Inspector({
  tab,
  onTab,
  onClose,
  variant = "docked",
}: {
  tab: InspectTab;
  onTab: (t: InspectTab) => void;
  onClose?: () => void;
  variant?: "docked" | "sheet";
}) {
  const doc = useEditor((s) => s.doc);
  const issues = doc ? auditSummary(auditDoc(doc)) : { error: 0, warn: 0, info: 0, total: 0 };
  return (
    <aside
      className={cn(
        variant === "docked"
          ? "flex h-full w-64 shrink-0 flex-col overflow-hidden border-l border-hairline bg-panel lg:w-80"
          : "flex w-full flex-col bg-panel",
      )}
      data-testid="inspector"
      data-inspect-variant={variant}
    >
      <div className={cn("flex shrink-0 items-center gap-0.5 overflow-x-auto border-b border-hairline bg-panel px-1.5 py-1", variant === "sheet" && "sticky top-11 z-10")} role="tablist" aria-label="檢查器">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            title={t.label}
            data-testid={`inspector-tab-${t.id}`}
            onClick={() => onTab(t.id)}
            className={cn(
              "relative min-w-11 shrink-0 rounded-md px-1.5 text-2xs font-medium",
              variant === "sheet" ? "h-11" : "h-8",
              tab === t.id ? "bg-elevated text-fg" : "text-muted hover:text-fg",
            )}
          >
            {t.label}
            {t.id === "audit" && issues.error > 0 ? (
              <span className="absolute top-1 right-1 size-1.5 rounded-full bg-danger" />
            ) : null}
          </button>
        ))}
        {variant === "docked" ? (
          <button
            type="button"
            aria-label="收合檢查器"
            title="收合檢查器"
            data-testid="collapse-inspector"
            onClick={() => useEditor.getState().toggleRail("right")}
            className="flex size-8 shrink-0 items-center justify-center rounded-md text-subtle hover:bg-elevated hover:text-fg"
          >
            <PanelRightClose className="size-4" />
          </button>
        ) : (
          <button
            type="button"
            aria-label="關閉檢查器"
            title="關閉檢查器"
            data-testid="command-sheet-close"
            onClick={onClose}
            className="h-11 shrink-0 rounded-md px-2.5 text-xs font-medium text-muted hover:bg-elevated hover:text-fg"
          >
            關閉
          </button>
        )}
      </div>
      <div className={cn("min-h-0 p-3", variant === "docked" ? "flex-1 overflow-y-auto" : "")}>
        {tab === "props" ? <PropsTab /> : null}
        {tab === "layers" ? <LayersPanel /> : null}
        {tab === "boards" ? <NavigatorPanel /> : null}
        {tab === "system" ? <DesignSystemPanel /> : null}
        {tab === "audit" ? <AuditAndMore /> : null}
        {tab === "mcp" ? <McpPanel /> : null}
      </div>
    </aside>
  );
}

function PropsTab() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const abId = useEditor((s) => s.selectedArtboardId);
  const tool = useEditor((s) => s.tool);
  const persona = useEditor((s) => s.persona);
  const obj = doc && ids[0] ? selectedObjects(doc, ids)[0] : null;
  const board = doc?.artboards?.find((a) => a.id === abId);
  const frame = doc ? exportFrame(doc, abId) : null;
  const source = doc && board ? sourceOfArtboard(doc, board) : null;

  if (!doc) {
    return <p className="text-sm text-muted">文件載入中…</p>;
  }

  if (!obj) {
    return (
      <div className="flex flex-col gap-4">
        <div>
          <p className="text-sm font-medium">{board?.name ?? "尚未選取"}</p>
          <p className="mt-1 text-sm leading-relaxed text-muted">
            {frame
              ? `${Math.round(frame.width)}×${Math.round(frame.height)} · 點物件編輯屬性，或選形狀／文字開始畫。`
              : `點畫布選物件，或選「${TOOL_LABEL[tool]}」開始畫。雙指縮放移動畫布。`}
          </p>
        </div>
        {source ? <SitePanel source={source} /> : null}
        {board ? <TransformPanel /> : null}
        {persona === "export" ? <ExportBlock /> : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <p className="text-sm font-medium">{ids.length > 1 ? `${ids.length} 個物件` : obj.name}</p>
        <p className="mt-0.5 font-mono text-2xs text-muted">
          {TYPE_LABEL[obj.type] ?? obj.type}
          {obj.type === "group" && obj.componentId ? " · 元件實例" : ""}
          {obj.styleId ? " · 樣式" : ""}
        </p>
      </div>
      <div className="flex gap-1">
        <button
          type="button"
          className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated text-2xs text-fg"
          onClick={() => useEditor.getState().duplicateSelection()}
        >
          <Copy className="size-3.5" />
          複製
        </button>
        <button
          type="button"
          className="flex h-11 items-center justify-center gap-1 rounded-md bg-elevated px-3 text-2xs text-fg"
          title={obj.locked ? "解鎖" : "鎖定"}
          aria-label={obj.locked ? "解鎖" : "鎖定"}
          onClick={() => useEditor.getState().toggleSelectionLock()}
        >
          {obj.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
        </button>
        <button
          type="button"
          className="flex h-11 items-center justify-center gap-1 rounded-md bg-elevated px-3 text-2xs text-fg"
          title={obj.visible ? "隱藏" : "顯示"}
          aria-label={obj.visible ? "隱藏" : "顯示"}
          onClick={() => useEditor.getState().toggleSelectionVisible()}
        >
          {obj.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
        </button>
        <button
          type="button"
          className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated text-2xs text-fg hover:text-danger"
          onClick={() => useEditor.getState().deleteSelection()}
        >
          <Trash2 className="size-3.5" />
          刪除
        </button>
      </div>
      <div className="flex flex-col gap-1">
        {obj.type === "text" ? (
          <button
            type="button"
            className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
            onClick={() => useEditor.getState().dispatch({ op: "createStyle", objectId: obj.id }, "canvas")}
          >
            從選取建立文字樣式
          </button>
        ) : null}
        <button
          type="button"
          className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
          onClick={() => useEditor.getState().dispatch({ op: "createComponent", ids }, "canvas")}
        >
          從選取建立元件
        </button>
      </div>
      <TransformPanel />
      <ConstraintBits ids={ids} constraints={obj.constraints} />
      <ColorPanel />
      <StrokePanel />
      {persona === "export" ? <ExportBlock /> : null}
    </div>
  );
}

function ConstraintBits({ ids, constraints }: { ids: string[]; constraints?: Constraints }) {
  const c: Constraints = constraints ?? { horizontal: "left", vertical: "top" };
  const set = (patch: Partial<Constraints>) => {
    useEditor.getState().dispatch({ op: "setConstraints", ids, constraints: { ...c, ...patch } }, "canvas");
  };
  return (
    <section>
      <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">約束</p>
      <div className="mb-1 flex flex-wrap gap-1">
        {CONSTRAINT_H.map((h) => (
          <button
            key={h.id}
            type="button"
            onClick={() => set({ horizontal: h.id })}
            className={cn("h-11 rounded-sm px-2 text-2xs", c.horizontal === h.id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
          >
            {h.label}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap gap-1">
        {CONSTRAINT_V.map((v) => (
          <button
            key={v.id}
            type="button"
            onClick={() => set({ vertical: v.id })}
            className={cn("h-11 rounded-sm px-2 text-2xs", c.vertical === v.id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
          >
            {v.label}
          </button>
        ))}
      </div>
    </section>
  );
}

function AuditAndMore() {
  return (
    <div className="flex flex-col gap-8">
      <AuditPanel />
      <WorkspaceBits />
    </div>
  );
}

function WorkspaceBits() {
  const persona = useEditor((s) => s.persona);
  const snapOn = useEditor((s) => s.snapOn);
  const showGuides = useEditor((s) => s.showGuides);
  const showGrid = useEditor((s) => s.showGrid);
  const zoom = useEditor((s) => s.zoom);
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);

  return (
    <div className="flex flex-col gap-6 border-t border-hairline pt-6">
      <section>
        <p className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">工作模式</p>
        <PersonaSwitch value={persona} onChange={(p) => useEditor.getState().setPersona(p)} />
      </section>

      <section>
        <p className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">畫布</p>
        <p className="mb-2 font-mono text-sm tabular-nums text-muted">{Math.round(zoom * 100)}%</p>
        <div className="flex flex-wrap gap-1">
          <Mini onClick={() => fitCanvas()}>符合畫面</Mini>
          <Mini onClick={() => useEditor.getState().setView({ zoom: 1 })}>100%</Mini>
          <Mini pressed={snapOn} onClick={() => useEditor.getState().toggleSnap()}>
            吸附
          </Mini>
          <Mini pressed={showGuides} onClick={() => useEditor.getState().toggleGuides()}>
            參考線
          </Mini>
          <Mini pressed={showGrid} onClick={() => useEditor.getState().toggleGrid()}>
            格線
          </Mini>
        </div>
        <div className="mt-2 flex gap-1">
          <Mini disabled={!past.length} onClick={() => useEditor.getState().undo()}>
            復原
          </Mini>
          <Mini disabled={!future.length} onClick={() => useEditor.getState().redo()}>
            重做
          </Mini>
        </div>
      </section>

      <section>
        <p className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">外部網站</p>
        <p className="mb-3 text-sm leading-relaxed text-muted">
          把自架網站放進畫板。Live 是 iframe，Snapshot 是你上傳的截圖，Cooperative 要對方安裝 SDK。這與已發布設計的 /embed 頁分開。
        </p>
        <ImportSiteForm />
      </section>

      <section>
        <p className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">指令紀錄</p>
        <HistoryPanel />
        <Button
          className="mt-3 w-full"
          variant="outline"
          data-testid="publish-open"
          onClick={() => useEditor.getState().setPublishOpen(true)}
        >
          預覽與發布
        </Button>
      </section>
    </div>
  );
}

function Mini({
  onClick,
  children,
  disabled,
  pressed,
}: {
  onClick: () => void;
  children: ReactNode;
  disabled?: boolean;
  pressed?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "h-11 rounded-md px-3 text-2xs font-medium disabled:opacity-40",
        pressed ? "bg-elevated text-fg" : "bg-surface text-muted hover:bg-elevated hover:text-fg",
      )}
    >
      {children}
    </button>
  );
}

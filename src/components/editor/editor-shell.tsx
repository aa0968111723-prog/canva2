import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronLeft, ChevronRight, Eye, Maximize2, Minus, Plus, Redo2, Undo2, X } from "lucide-react";
import { AddArtboardSheet } from "@/components/editor/add-artboard-sheet";
import { ArtboardStrip } from "@/components/editor/artboard-strip";
import { CanvasStage } from "@/components/editor/canvas-stage";
import { ChromeBtn } from "@/components/editor/chrome-btn";
import { CommandSheet } from "@/components/editor/command-sheet";
import { ContextBar } from "@/components/editor/context-bar";
import { Inspector, type InspectTab } from "@/components/editor/inspector";
import { PhoneDock } from "@/components/editor/phone-dock";
import { ProposalBanner } from "@/components/editor/proposal-banner";
import { PublishSheet } from "@/components/editor/publish-sheet";
import { StatusBar } from "@/components/editor/status-bar";
import { ToolRail } from "@/components/editor/tool-rail";
import { fitCanvas, useWorkspaceLayout } from "@/components/editor/use-layout";
import { exportFrame, hasArtboards } from "@/lib/documents/artboards";
import { sourceOfArtboard, SITE_MODE_META } from "@/lib/site/source";
import { clamp } from "@/lib/editor/geometry";
import { useEditor } from "@/lib/editor/store";
import { useMcp } from "@/lib/editor/mcp-store";
import { cn } from "@/lib/utils";

export function EditorShell({ docId }: { docId: string }) {
  const navigate = useNavigate();
  const layout = useWorkspaceLayout();
  const { phone, tablet, desktop, dockTools, dockInspector } = layout;
  const status = useEditor((s) => s.status);
  const doc = useEditor((s) => s.doc);
  const preview = useEditor((s) => s.preview);
  const persona = useEditor((s) => s.persona);
  const leftCollapsed = useEditor((s) => s.leftCollapsed);
  const rightCollapsed = useEditor((s) => s.rightCollapsed);
  const addBoardOpen = useEditor((s) => s.addBoardOpen);
  const publishOpen = useEditor((s) => s.publishOpen);
  const selectedArtboardId = useEditor((s) => s.selectedArtboardId);
  const snapOn = useEditor((s) => s.snapOn);
  const showGuides = useEditor((s) => s.showGuides);
  const showGrid = useEditor((s) => s.showGrid);
  const editingTextId = useEditor((s) => s.editingTextId);
  const load = useEditor((s) => s.load);
  const close = useEditor((s) => s.close);
  const [inspectTab, setInspectTab] = useState<InspectTab>("props");
  const [sheet, setSheet] = useState<InspectTab | null>(null);

  useEffect(() => {
    void load(docId);
    void useMcp.getState().hydrate();
    return () => {
      void close();
    };
  }, [docId, load, close]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  useEffect(() => {
    if (preview) setSheet(null);
  }, [preview]);

  useEffect(() => {
    if (editingTextId) setSheet(null);
  }, [editingTextId]);

  useEffect(() => {
    if (!phone) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => fitCanvas(true));
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [sheet, phone]);

  useEffect(() => {
    if (!editingTextId) {
      document.documentElement.style.setProperty("--kb-inset", "0px");
      return;
    }
    const vv = window.visualViewport;
    if (!vv) return;
    const update = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--kb-inset", `${inset}px`);
    };
    vv.addEventListener("resize", update);
    vv.addEventListener("scroll", update);
    update();
    return () => {
      vv.removeEventListener("resize", update);
      vv.removeEventListener("scroll", update);
      document.documentElement.style.setProperty("--kb-inset", "0px");
    };
  }, [editingTextId]);

  const goHome = async () => {
    await close();
    void navigate({ to: "/" });
  };

  if (status === "missing") {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center">
        <p className="text-lg font-medium">找不到這份文件</p>
        <p className="text-sm text-muted">它可能已被刪除，或還在這台裝置以外。</p>
        <button type="button" className="h-11 text-sm text-muted underline" onClick={() => void goHome()}>
          回到文件櫃
        </button>
      </main>
    );
  }

  const showStrip = phone && !preview && !!doc && hasArtboards(doc) && !sheet;
  const exportBoard = doc ? exportFrame(doc, selectedArtboardId) : null;
  const siteSource = doc && exportBoard ? sourceOfArtboard(doc, exportBoard.id === "__page__" ? null : exportBoard) : null;
  const mode = phone ? "phone" : tablet ? "tablet" : "desktop";

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden bg-bg text-fg no-callout"
      style={{ paddingBottom: "var(--kb-inset, 0px)" }}
      data-testid="editor-shell"
      data-layout={mode}
      data-sheet={sheet ?? ""}
      data-persona={persona}
      data-snap={snapOn ? "on" : "off"}
      data-guides={showGuides ? "on" : "off"}
      data-grid={showGrid ? "on" : "off"}
      data-artboard-count={doc?.artboards?.length ?? 0}
      data-artboard-name={exportBoard && exportBoard.id !== "__page__" ? exportBoard.name : ""}
      data-export-size={exportBoard ? `${Math.round(exportBoard.width)}x${Math.round(exportBoard.height)}` : ""}
      data-site-mode={siteSource?.mode ?? ""}
      data-site-id={siteSource?.id ?? ""}
    >
      {preview ? (
        <button
          type="button"
          data-testid="preview-exit"
          onClick={() => useEditor.getState().setPreview(false)}
          className="absolute top-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-border bg-surface/90 px-4 py-2 text-xs font-medium text-fg"
        >
          完成
        </button>
      ) : (
        <TopBar desktop={desktop} tablet={tablet} phone={phone} name={doc?.name ?? "開啟中…"} onBack={() => void goHome()} siteMode={siteSource?.mode} />
      )}

      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        {dockTools && !preview && !leftCollapsed ? (
          <div className="w-14 shrink-0">
            <ToolRail />
          </div>
        ) : null}
        {dockTools && !preview && leftCollapsed ? (
          <button
            type="button"
            aria-label="展開工具列"
            data-testid="expand-tools"
            onClick={() => useEditor.getState().toggleRail("left")}
            className="flex w-3 shrink-0 items-center justify-center border-r border-hairline bg-surface text-subtle hover:text-fg"
          >
            <ChevronRight className="size-3" />
          </button>
        ) : null}

        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          {desktop && !preview ? <ContextBar /> : null}
          <div className="relative flex min-h-0 flex-1 flex-col">
            <CanvasStage />
            {!preview ? <ProposalBanner /> : null}
          </div>
          {!desktop && !preview && !sheet ? <ContextBar compact /> : null}
          {showStrip ? <ArtboardStrip /> : null}
          {phone && !preview && sheet ? (
            <CommandSheet
              tab={sheet}
              onTab={setSheet}
              onClose={() => setSheet(null)}
            />
          ) : null}
        </div>

        {dockInspector && !preview && !rightCollapsed ? (
          <Inspector tab={inspectTab} onTab={setInspectTab} />
        ) : null}
        {dockInspector && !preview && rightCollapsed ? (
          <button
            type="button"
            aria-label="展開檢查器"
            title="展開檢查器"
            data-testid="expand-inspector"
            onClick={() => useEditor.getState().toggleRail("right")}
            className={cn(
              "flex shrink-0 items-center justify-center border-l border-hairline bg-surface text-subtle hover:text-fg",
              tablet ? "w-11" : "w-3",
            )}
          >
            <ChevronLeft className="size-3 rotate-180" />
          </button>
        ) : null}
      </div>

      {desktop && !preview ? <StatusBar /> : null}
      {!desktop && !preview ? (
        <>
          <StatusBar compact />
          <PhoneDock
            sheetOpen={!!sheet}
            showInspect={phone}
            onInspect={(tab) => setSheet((cur) => (cur ? null : tab))}
            onTool={() => setSheet(null)}
          />
        </>
      ) : null}

      <AddArtboardSheet
        open={addBoardOpen}
        onClose={() => useEditor.getState().setAddBoardOpen(false)}
        onAdd={(preset, name) => {
          useEditor.getState().addArtboard(preset, name);
          fitCanvas(phone);
        }}
      />
      <PublishSheet open={publishOpen} onClose={() => useEditor.getState().setPublishOpen(false)} />
    </div>
  );
}

function TopBar({
  desktop,
  tablet,
  phone,
  name,
  onBack,
  siteMode,
}: {
  desktop: boolean;
  tablet: boolean;
  phone: boolean;
  name: string;
  onBack: () => void;
  siteMode?: "live" | "snapshot" | "cooperative";
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const saveState = useEditor((s) => s.saveState);
  const persistHint = useEditor((s) => s.persistHint);
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);
  const zoom = useEditor((s) => s.zoom);
  const last = useEditor((s) => s.lastCommand);
  useEffect(() => setDraft(name), [name]);

  const saveLabel =
    saveState === "saving"
      ? "保存中"
      : saveState === "unsaved"
        ? "未保存"
        : saveState === "error"
          ? "保存失敗"
          : persistHint
            ? "已保存"
            : "暫存";

  return (
    <header className="safe-top flex h-12 shrink-0 items-center gap-1 overflow-hidden border-b border-hairline bg-surface px-1.5">
      <ChromeBtn label="回到文件櫃" testId="back-cabinet" onClick={onBack}>
        <X className="size-5" />
      </ChromeBtn>
      {editing ? (
        <input
          autoFocus
          value={draft}
          aria-label="文件名稱"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            setEditing(false);
            const next = draft.trim();
            if (next) useEditor.getState().renameDoc(next);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") (e.target as HTMLInputElement).blur();
          }}
          className="h-9 min-w-0 flex-1 rounded-md border border-border bg-elevated px-2 text-sm"
        />
      ) : (
        <button
          type="button"
          onClick={() => setEditing(true)}
          className="min-w-0 flex-1 truncate px-1 text-left"
          title="重新命名"
        >
          <span className="block truncate text-sm font-medium">{name}</span>
          <span
            className={cn(
              "block font-mono text-micro",
              saveState === "error" ? "text-danger" : last && !last.ok ? "text-danger" : "text-subtle",
            )}
          >
            {saveState === "error" ? "保存失敗" : last && !last.ok ? last.error : saveLabel}
          </span>
        </button>
      )}
      {siteMode ? (
        <span
          className="hidden shrink-0 rounded-sm border border-border px-2 py-0.5 font-mono text-micro uppercase tracking-wider text-muted sm:inline"
          data-testid="topbar-site-mode"
        >
          {SITE_MODE_META[siteMode].short}
        </span>
      ) : null}
      <ChromeBtn label="復原" testId="undo" disabled={!past.length} onClick={() => useEditor.getState().undo()}>
        <Undo2 className="size-4" />
      </ChromeBtn>
      <ChromeBtn label="重做" testId="redo" disabled={!future.length} onClick={() => useEditor.getState().redo()}>
        <Redo2 className="size-4" />
      </ChromeBtn>
      {desktop || tablet ? (
        <ZoomCluster zoom={zoom} touch={tablet} />
      ) : (
        <ChromeBtn
          label="符合畫面"
          testId="fit-view"
          onClick={() => fitCanvas(true)}
        >
          <Maximize2 className="size-4" />
        </ChromeBtn>
      )}
      <ChromeBtn
        label="預覽"
        testId="preview-toggle"
        onClick={() => useEditor.getState().setPreview(true)}
      >
        <Eye className="size-4" />
      </ChromeBtn>
      <button
        type="button"
        data-testid="publish-open-bar"
        title="發布"
        aria-label="發布"
        onClick={() => useEditor.getState().setPublishOpen(true)}
        className={cn(
          "mr-1 shrink-0 rounded-md bg-accent font-medium text-accent-fg",
          phone || tablet ? "h-11 px-2.5 text-xs" : "h-9 px-3 text-xs",
        )}
      >
        發布
      </button>
    </header>
  );
}

function ZoomCluster({ zoom, touch }: { zoom: number; touch?: boolean }) {
  const bump = (factor: number) => {
    const st = useEditor.getState();
    st.setView({ zoom: clamp(st.zoom * factor, 0.04, 16) });
  };
  const hit = touch ? "size-11" : "size-8";
  return (
    <div className="mr-1 flex items-center rounded-md bg-elevated px-0.5" data-testid="zoom-cluster">
      <ChromeBtn label="縮小" className={hit} onClick={() => bump(0.9)}>
        <Minus className="size-3.5" />
      </ChromeBtn>
      <button
        type="button"
        title="符合畫面"
        data-testid="fit-view"
        onClick={() => fitCanvas(false)}
        className={cn("min-w-12 px-1 font-mono text-2xs tabular-nums text-muted hover:text-fg", touch ? "h-11" : "h-8")}
      >
        {Math.round(zoom * 100)}%
      </button>
      <ChromeBtn label="放大" className={hit} onClick={() => bump(1.1)}>
        <Plus className="size-3.5" />
      </ChromeBtn>
    </div>
  );
}

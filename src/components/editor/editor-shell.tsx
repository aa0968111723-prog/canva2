import { useEffect, useState, type ReactNode } from "react";
import { useNavigate } from "@tanstack/react-router";
import { ChevronRight, Eye, Grid3x3, Layers, Magnet, Maximize2, PanelLeft, Ruler, X } from "lucide-react";
import { AddArtboardSheet } from "@/components/editor/add-artboard-sheet";
import { ArtboardStrip } from "@/components/editor/artboard-strip";
import { CanvasStage } from "@/components/editor/canvas-stage";
import { ContextBar } from "@/components/editor/context-bar";
import { PersonaSwitch } from "@/components/editor/persona-switch";
import { PublishSheet } from "@/components/editor/publish-sheet";
import { StudioPanel } from "@/components/editor/studio-panels";
import { StudioRail } from "@/components/editor/studio-rail";
import { ToolRail } from "@/components/editor/tool-rail";
import { useWorkspaceLayout } from "@/components/editor/use-layout";
import { exportFrame, hasArtboards } from "@/lib/documents/artboards";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function EditorShell({ docId }: { docId: string }) {
  const navigate = useNavigate();
  const { docked, phone } = useWorkspaceLayout();
  const status = useEditor((s) => s.status);
  const doc = useEditor((s) => s.doc);
  const preview = useEditor((s) => s.preview);
  const persona = useEditor((s) => s.persona);
  const leftCollapsed = useEditor((s) => s.leftCollapsed);
  const rightCollapsed = useEditor((s) => s.rightCollapsed);
  const leftOpen = useEditor((s) => s.leftOpen);
  const rightOpen = useEditor((s) => s.rightOpen);
  const pinned = useEditor((s) => s.pinnedStudio);
  const saveState = useEditor((s) => s.saveState);
  const persistHint = useEditor((s) => s.persistHint);
  const addBoardOpen = useEditor((s) => s.addBoardOpen);
  const publishOpen = useEditor((s) => s.publishOpen);
  const selectedArtboardId = useEditor((s) => s.selectedArtboardId);
  const snapOn = useEditor((s) => s.snapOn);
  const showGuides = useEditor((s) => s.showGuides);
  const showGrid = useEditor((s) => s.showGrid);
  const load = useEditor((s) => s.load);
  const close = useEditor((s) => s.close);

  useEffect(() => {
    void load(docId);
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

  const goHome = async () => {
    await close();
    void navigate({ to: "/" });
  };

  if (status === "missing") {
    return (
      <main className="flex h-dvh flex-col items-center justify-center gap-3 bg-bg px-6 text-center">
        <p className="text-lg font-medium">找不到這份文件</p>
        <button type="button" className="text-sm text-muted underline" onClick={() => void goHome()}>
          回到文件櫃
        </button>
      </main>
    );
  }

  const showStrip = phone && !preview && !!doc && hasArtboards(doc);
  const exportBoard = doc ? exportFrame(doc, selectedArtboardId) : null;

  return (
    <div
      className="flex h-dvh flex-col overflow-hidden bg-bg text-fg no-callout"
      data-testid="editor-shell"
      data-persona={persona}
      data-snap={snapOn ? "on" : "off"}
      data-guides={showGuides ? "on" : "off"}
      data-grid={showGrid ? "on" : "off"}
      data-artboard-count={doc?.artboards?.length ?? 0}
      data-artboard-name={exportBoard && exportBoard.id !== "__page__" ? exportBoard.name : ""}
      data-export-size={exportBoard ? `${Math.round(exportBoard.width)}x${Math.round(exportBoard.height)}` : ""}
    >
      {preview ? (
        <button
          type="button"
          data-testid="preview-exit"
          onClick={() => useEditor.getState().setPreview(false)}
          className="absolute top-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-border bg-surface/90 px-4 py-2 text-xs font-medium text-fg backdrop-blur-sm"
        >
          完成
        </button>
      ) : (
        <TopBar
          name={doc?.name ?? "…"}
          persona={persona}
          saveState={saveState}
          persistHint={persistHint}
          docked={docked}
          onBack={() => void goHome()}
          onPreview={() => useEditor.getState().setPreview(true)}
          snapOn={snapOn}
          showGuides={showGuides}
          showGrid={showGrid}
        />
      )}

      <div className="relative flex min-h-0 flex-1">
        {docked && !preview && !leftCollapsed ? (
          <div className="w-14 shrink-0">
            <ToolRail />
          </div>
        ) : null}
        {docked && !preview && leftCollapsed ? (
          <button
            type="button"
            aria-label="展開工具列"
            onClick={() => useEditor.getState().toggleRail("left")}
            className="flex w-3 shrink-0 items-center justify-center border-r border-hairline bg-surface text-subtle hover:text-fg"
          >
            <ChevronRight className="size-3" />
          </button>
        ) : null}

        <div className="relative flex min-w-0 flex-1 flex-col">
          {docked && !preview ? <ContextBar /> : null}
          <CanvasStage />
          {showStrip ? <ArtboardStrip /> : null}
          {!docked && !preview ? <ContextBar bottom /> : null}
        </div>

        {docked && !preview && !rightCollapsed ? (
          <>
            {pinned ? <StudioPanel /> : null}
            <div className="w-14 shrink-0">
              <StudioRail />
            </div>
          </>
        ) : null}
        {docked && !preview && rightCollapsed ? (
          <button
            type="button"
            aria-label="展開工作室"
            onClick={() => useEditor.getState().toggleRail("right")}
            className="flex w-3 shrink-0 items-center justify-center border-l border-hairline bg-surface text-subtle hover:text-fg"
          >
            <PanelLeft className="size-3 rotate-180" />
          </button>
        ) : null}

        {!docked && !preview && leftOpen ? (
          <Drawer side="left" onClose={() => useEditor.getState().setDrawer("left", false)}>
            <div className="h-full w-16">
              <ToolRail onPicked={() => useEditor.getState().setDrawer("left", false)} />
            </div>
          </Drawer>
        ) : null}
        {!docked && !preview && rightOpen ? (
          <Drawer side="right" onClose={() => useEditor.getState().setDrawer("right", false)}>
            {pinned ? <StudioPanel /> : null}
            <div className="h-full w-16">
              <StudioRail />
            </div>
          </Drawer>
        ) : null}
      </div>

      <AddArtboardSheet
        open={addBoardOpen}
        onClose={() => useEditor.getState().setAddBoardOpen(false)}
        onAdd={(preset, name) => {
          useEditor.getState().addArtboard(preset, name);
          const host = document.querySelector("[data-canvas-host]");
          const r = host?.getBoundingClientRect();
          if (!r) return;
          const st = useEditor.getState();
          if (phone && st.selectedArtboardId) st.focusArtboard(st.selectedArtboardId, r.width, r.height);
          else st.fit(r.width, r.height, false);
        }}
      />
      <PublishSheet open={publishOpen} onClose={() => useEditor.getState().setPublishOpen(false)} />
    </div>
  );
}

function TopBar({
  name,
  persona,
  saveState,
  persistHint,
  docked,
  onBack,
  onPreview,
  snapOn,
  showGuides,
  showGrid,
}: {
  name: string;
  persona: "vector" | "pixel" | "export";
  saveState: string;
  persistHint: boolean;
  docked: boolean;
  onBack: () => void;
  onPreview: () => void;
  snapOn: boolean;
  showGuides: boolean;
  showGrid: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  useEffect(() => setDraft(name), [name]);
  const saveLabel =
    saveState === "saving" ? "保存中" : saveState === "unsaved" ? "未保存" : saveState === "error" ? "保存失敗" : "已保存";

  return (
    <header className="safe-top flex h-12 shrink-0 items-center gap-2 border-b border-hairline bg-surface px-2">
      <button
        type="button"
        data-testid="back-cabinet"
        onClick={onBack}
        className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
        aria-label="回到文件櫃"
      >
        <X className="size-5" />
      </button>
      <PersonaSwitch value={persona} onChange={(p) => useEditor.getState().setPersona(p)} />
      {editing ? (
        <input
          autoFocus
          value={draft}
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
        <button type="button" onClick={() => setEditing(true)} className="min-w-0 flex-1 truncate px-1 text-left text-sm font-medium">
          {name}
        </button>
      )}
      <span className="hidden font-mono text-micro text-subtle sm:inline">{persistHint ? saveLabel : "暫存於此工作階段"}</span>
      {!docked ? (
        <>
          <button
            type="button"
            data-testid="open-tools"
            aria-label="工具"
            onClick={() => useEditor.getState().setDrawer("left", true)}
            className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
          >
            <PanelLeft className="size-5" />
          </button>
          <button
            type="button"
            data-testid="open-studio"
            aria-label="工作室"
            onClick={() => useEditor.getState().setDrawer("right", true)}
            className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
          >
            <Layers className="size-5" />
          </button>
        </>
      ) : null}
      <button
        type="button"
        data-testid="fit-view"
        aria-label="符合畫面"
        onClick={() => {
          const el = document.querySelector("[data-canvas-host]");
          const r = el?.getBoundingClientRect();
          if (r) useEditor.getState().fit(r.width, r.height, window.innerWidth < 720);
        }}
        className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
      >
        <Maximize2 className="size-4" />
      </button>
      <button
        type="button"
        data-testid="toggle-snap"
        aria-label="吸附"
        aria-pressed={snapOn}
        onClick={() => useEditor.getState().toggleSnap()}
        className={cn("flex size-11 items-center justify-center rounded-md hover:bg-elevated", snapOn ? "text-fg" : "text-subtle")}
      >
        <Magnet className="size-4" />
      </button>
      <button
        type="button"
        data-testid="toggle-guides"
        aria-label="參考線"
        aria-pressed={showGuides}
        onClick={() => useEditor.getState().toggleGuides()}
        className={cn("flex size-11 items-center justify-center rounded-md hover:bg-elevated", showGuides ? "text-fg" : "text-subtle")}
      >
        <Ruler className="size-4" />
      </button>
      <button
        type="button"
        data-testid="toggle-grid"
        aria-label="格線"
        aria-pressed={showGrid}
        onClick={() => useEditor.getState().toggleGrid()}
        className={cn("flex size-11 items-center justify-center rounded-md hover:bg-elevated", showGrid ? "text-fg" : "text-subtle")}
      >
        <Grid3x3 className="size-4" />
      </button>
      <button
        type="button"
        data-testid="preview-toggle"
        onClick={onPreview}
        className="flex h-9 items-center gap-1.5 rounded-md px-3 text-xs font-medium text-muted hover:bg-elevated hover:text-fg"
      >
        <Eye className="size-4" />
        <span className="hidden sm:inline">預覽</span>
      </button>
    </header>
  );
}

function Drawer({ side, onClose, children }: { side: "left" | "right"; onClose: () => void; children: ReactNode }) {
  return (
    <div className="absolute inset-0 z-30">
      <button type="button" className="absolute inset-0 bg-bg/50" aria-label="關閉" onClick={onClose} />
      <div className={cn("absolute top-0 flex h-full shadow-xl", side === "left" ? "left-0" : "right-0")}>{children}</div>
    </div>
  );
}

import type { ReactNode } from "react";
import { ChevronDown, ChevronUp, Copy, Eye, EyeOff, Lock, LockOpen, Plus, Redo2, Trash2, Undo2 } from "lucide-react";
import { STUDIO_LABEL, SWATCHES } from "@/lib/editor/catalog";
import { runExport } from "@/lib/editor/export-doc";
import { objBounds } from "@/lib/editor/geometry";
import { useEditor } from "@/lib/editor/store";
import type { Fill } from "@/lib/documents/types";
import { sourceOfArtboard, SITE_MODE_META } from "@/lib/site/source";
import { cn } from "@/lib/utils";
import { DesignSystemPanel } from "@/components/editor/design-system-panel";
import { AuditPanel } from "@/components/editor/audit-panel";
import { McpPanel } from "@/components/editor/mcp-panel";

export function StudioPanel() {
  const pinned = useEditor((s) => s.pinnedStudio);
  if (!pinned) return null;
  return (
    <aside className="flex h-full w-64 shrink-0 flex-col border-l border-hairline bg-panel">
      <header className="flex h-11 items-center justify-between border-b border-hairline px-3">
        <h2 className="text-xs font-medium tracking-wide text-muted uppercase">{STUDIO_LABEL[pinned]}</h2>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-3">
        {pinned === "layers" && <LayersPanel />}
        {pinned === "color" && <ColorPanel />}
        {pinned === "stroke" && <StrokePanel />}
        {pinned === "transform" && <TransformPanel />}
        {pinned === "navigator" && <NavigatorPanel />}
        {pinned === "history" && <HistoryPanel />}
        {pinned === "system" && <DesignSystemPanel />}
        {pinned === "audit" && <AuditPanel />}
        {pinned === "mcp" && <McpPanel />}
      </div>
    </aside>
  );
}

export function LayersPanel() {
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.activeLayerId);
  const persona = useEditor((s) => s.persona);
  if (!doc) return null;
  return (
    <div>
      <div className="mb-2 flex gap-1">
        <Mini onClick={() => useEditor.getState().addLayer("vector")}>向量</Mini>
        <Mini onClick={() => useEditor.getState().addLayer("pixel")}>像素</Mini>
      </div>
      <ul className="flex flex-col gap-1">
        {[...doc.layers].reverse().map((l) => (
          <li
            key={l.id}
            className={cn("flex items-center gap-1 rounded-md px-1 py-1", active === l.id ? "bg-elevated" : "hover:bg-elevated/50")}
          >
            <button type="button" className="flex size-11 items-center justify-center text-subtle" onClick={() => useEditor.getState().updateLayer(l.id, { visible: !l.visible })} aria-label={l.visible ? "隱藏圖層" : "顯示圖層"}>
              {l.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
            </button>
            <button type="button" className="flex size-11 items-center justify-center text-subtle" onClick={() => useEditor.getState().updateLayer(l.id, { locked: !l.locked })} aria-label={l.locked ? "解鎖圖層" : "鎖定圖層"}>
              {l.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
            </button>
            <button type="button" className="min-w-0 flex-1 truncate text-left text-xs" onClick={() => useEditor.getState().setActiveLayer(l.id)}>
              {l.name}
              <span className="ml-1 font-mono text-micro text-subtle">{l.kind === "pixel" ? "PX" : "V"}</span>
            </button>
            <button type="button" className="flex size-11 items-center justify-center text-subtle" onClick={() => useEditor.getState().moveLayer(l.id, 1)} aria-label="上移圖層">
              <ChevronUp className="size-3.5" />
            </button>
            <button type="button" className="flex size-11 items-center justify-center text-subtle" onClick={() => useEditor.getState().moveLayer(l.id, -1)} aria-label="下移圖層">
              <ChevronDown className="size-3.5" />
            </button>
            <button type="button" className="flex size-11 items-center justify-center text-subtle hover:text-danger" onClick={() => useEditor.getState().removeLayer(l.id)} aria-label="刪除圖層">
              <Trash2 className="size-3.5" />
            </button>
          </li>
        ))}
      </ul>
      {persona === "export" ? <ExportBlock /> : null}
    </div>
  );
}

export function ExportBlock() {
  const format = useEditor((s) => s.exportFormat);
  const scale = useEditor((s) => s.exportScale);
  const bg = useEditor((s) => s.exportBg);
  const doc = useEditor((s) => s.doc);
  const ab = useEditor((s) => s.selectedArtboardId);
  const frameName = doc?.artboards?.find((a) => a.id === ab)?.name;
  return (
    <div className="mt-4 flex flex-col gap-3 border-t border-hairline pt-3">
      <Row label="格式">
        {(["png", "jpg", "svg"] as const).map((f) => (
          <Chip
            key={f}
            on={format === f}
            testId={`export-format-${f}`}
            onClick={() => useEditor.getState().setExport({ exportFormat: f })}
          >
            {f.toUpperCase()}
          </Chip>
        ))}
      </Row>
      <Row label="倍率">
        {[1, 2, 3].map((n) => (
          <Chip key={n} on={scale === n} onClick={() => useEditor.getState().setExport({ exportScale: n })}>
            {n}×
          </Chip>
        ))}
      </Row>
      <Row label="背景">
        {(
          [
            ["document", "文件"],
            ["white", "白"],
            ["transparent", "透明"],
          ] as const
        ).map(([k, lab]) => (
          <Chip key={k} on={bg === k} onClick={() => useEditor.getState().setExport({ exportBg: k })}>
            {lab}
          </Chip>
        ))}
      </Row>
      <button
        type="button"
        data-testid="export-run"
        className="h-11 rounded-md bg-accent text-sm font-medium text-accent-fg"
        onClick={() => {
          if (doc) runExport(doc, { format, scale, background: bg }, ab);
        }}
      >
        {frameName ? `匯出 ${frameName}` : "匯出"}
      </button>
      <button
        type="button"
        data-testid="publish-open"
        className="h-11 rounded-md border border-border text-sm font-medium text-fg hover:bg-elevated"
        onClick={() => useEditor.getState().setPublishOpen(true)}
      >
        發布 MCP / 內嵌
      </button>
    </div>
  );
}

export function ColorPanel() {
  const fill = useEditor((s) => s.fill);
  const stroke = useEditor((s) => s.stroke);
  const target = useEditor((s) => s.colorTarget);
  const color =
    target === "stroke"
      ? stroke.color
      : fill.kind === "solid"
        ? fill.color
        : fill.kind === "linear" || fill.kind === "radial"
          ? fill.stops[0]?.color ?? "#161618"
          : "#161618";
  const opacity = target === "stroke" ? stroke.opacity : fill.kind === "solid" ? fill.opacity : 1;
  const apply = (hex: string) => {
    if (target === "stroke") useEditor.getState().setStroke({ color: hex });
    else useEditor.getState().setFill({ kind: "solid", color: hex, opacity });
  };
  return (
    <div className="flex flex-col gap-3">
      <Row label="對象">
        <Chip on={target === "fill"} onClick={() => useEditor.getState().setColorTarget("fill")}>
          填色
        </Chip>
        <Chip on={target === "stroke"} onClick={() => useEditor.getState().setColorTarget("stroke")}>
          筆畫
        </Chip>
      </Row>
      <input type="color" value={color} onChange={(e) => apply(e.target.value)} className="h-12 w-full cursor-pointer rounded-md border border-border bg-elevated" />
      <div className="grid grid-cols-8 gap-1.5">
        {SWATCHES.map((c) => (
          <button key={c} type="button" onClick={() => apply(c)} className="aspect-square rounded-sm border border-border" style={{ background: c }} />
        ))}
      </div>
      <Num
        label="透明"
        value={opacity}
        min={0}
        max={1}
        step={0.01}
        onChange={(v) => {
          if (target === "stroke") useEditor.getState().setStroke({ opacity: v });
          else {
            const f = useEditor.getState().fill as Fill;
            if (f.kind === "solid") useEditor.getState().setFill({ ...f, opacity: v });
          }
        }}
      />
      <button
        type="button"
        className="h-9 rounded-md border border-border text-xs text-fg hover:bg-elevated"
        onClick={() => {
          const st = useEditor.getState();
          const id = `color-${color.replace("#", "")}`;
          st.dispatch(
            {
              op: "updateToken",
              token: { id, name: color, kind: "color", value: color },
              replaceUsage: false,
            },
            "canvas",
          );
          if (st.selectedIds.length) {
            st.dispatch({ op: "applyToken", ids: st.selectedIds, tokenId: id, target: st.colorTarget }, "canvas");
          }
        }}
      >
        存成顏色 token
      </button>
      <TokenList />
    </div>
  );
}

export function TokenList() {
  const tokens = useEditor((s) => s.doc?.tokens);
  if (!tokens?.length) return null;
  return (
    <div className="flex flex-col gap-1 border-t border-hairline pt-3">
      <p className="text-2xs font-medium uppercase tracking-wider text-subtle">Tokens</p>
      {tokens.map((t) => (
        <button
          key={t.id}
          type="button"
          className="flex h-11 items-center justify-between rounded-sm px-2 text-left text-xs hover:bg-elevated"
          onClick={() => {
            if (t.kind !== "color") return;
            const st = useEditor.getState();
            if (st.selectedIds.length) {
              st.dispatch({ op: "applyToken", ids: st.selectedIds, tokenId: t.id, target: st.colorTarget }, "canvas");
            }
          }}
        >
          <span className="truncate">{t.name}</span>
          {t.kind === "color" ? <span className="size-3 rounded-sm border border-border" style={{ background: t.value }} /> : <span className="font-mono text-micro text-muted">{t.value}</span>}
        </button>
      ))}
    </div>
  );
}

export function StrokePanel() {
  const stroke = useEditor((s) => s.stroke);
  return (
    <div className="flex flex-col gap-3">
      <Num label="寬度" value={stroke.width} min={0} max={80} step={0.5} onChange={(v) => useEditor.getState().setStroke({ width: v })} />
      <Row label="端點">
        {(["round", "butt", "square"] as const).map((c) => (
          <Chip key={c} on={stroke.cap === c} onClick={() => useEditor.getState().setStroke({ cap: c })}>
            {c === "round" ? "圓" : c === "butt" ? "平" : "方"}
          </Chip>
        ))}
      </Row>
    </div>
  );
}

export function TransformPanel() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const abId = useEditor((s) => s.selectedArtboardId);
  const obj = doc?.layers.flatMap((l) => l.objects).find((o) => o.id === ids[0]);
  const board = doc?.artboards?.find((a) => a.id === (obj?.artboardId ?? abId));
  if (!obj && board) {
    return (
      <div className="flex flex-col gap-3">
        <p className="font-mono text-2xs text-muted">
          {board.name} · {Math.round(board.width)}×{Math.round(board.height)}
        </p>
        <Num label="X" value={Math.round(board.x)} onChange={(v) => useEditor.getState().updateArtboard(board.id, { x: v })} />
        <Num label="Y" value={Math.round(board.y)} onChange={(v) => useEditor.getState().updateArtboard(board.id, { y: v })} />
        <Num label="寬" value={Math.round(board.width)} min={8} onChange={(v) => useEditor.getState().updateArtboard(board.id, { width: Math.max(8, v) })} />
        <Num label="高" value={Math.round(board.height)} min={8} onChange={(v) => useEditor.getState().updateArtboard(board.id, { height: Math.max(8, v) })} />
      </div>
    );
  }
  if (!obj) return <p className="text-sm text-muted">選取物件或畫板以變形</p>;
  const b = objBounds(obj);
  const ox = board && obj.artboardId === board.id ? board.x : 0;
  const oy = board && obj.artboardId === board.id ? board.y : 0;
  return (
    <div className="flex flex-col gap-3">
      {board ? <p className="font-mono text-2xs text-muted">{board.name}</p> : null}
      <Num
        label="X"
        value={Math.round(b.x - ox)}
        onChange={(v) => {
          const dx = v + ox - b.x;
          useEditor.getState().updateObjects("移動", (o) => (o.id === obj.id ? { ...o, x: o.x + dx } : o));
        }}
      />
      <Num
        label="Y"
        value={Math.round(b.y - oy)}
        onChange={(v) => {
          const dy = v + oy - b.y;
          useEditor.getState().updateObjects("移動", (o) => (o.id === obj.id ? { ...o, y: o.y + dy } : o));
        }}
      />
      <Num label="旋轉" value={Math.round(obj.rotation)} onChange={(v) => useEditor.getState().updateObjects("旋轉", (o) => (o.id === obj.id ? { ...o, rotation: v } : o))} />
    </div>
  );
}

export function NavigatorPanel() {
  const zoom = useEditor((s) => s.zoom);
  const doc = useEditor((s) => s.doc);
  const selected = useEditor((s) => s.selectedArtboardId);
  const boards = doc?.artboards ?? [];
  return (
    <div className="flex flex-col gap-3">
      <p className="font-mono text-sm tabular-nums text-muted">{Math.round(zoom * 100)}%</p>
      <div className="flex gap-1">
        <Mini
          onClick={() => {
            const el = document.querySelector("[data-canvas-host]");
            const r = el?.getBoundingClientRect();
            if (r) useEditor.getState().fit(r.width, r.height, window.innerWidth < 720);
          }}
        >
          符合畫面
        </Mini>
        <Mini onClick={() => useEditor.getState().setView({ zoom: 1 })}>100%</Mini>
      </div>
      <input
        type="range"
        min={0.05}
        max={8}
        step={0.01}
        value={zoom}
        className="folio-slider"
        onChange={(e) => useEditor.getState().setView({ zoom: Number(e.target.value) })}
      />
      {boards.length ? (
        <div className="flex flex-col gap-1 border-t border-hairline pt-3" data-testid="artboard-list">
          <div className="mb-1 flex items-center justify-between">
            <p className="text-2xs font-medium uppercase tracking-wider text-subtle">畫板</p>
            <button
              type="button"
              data-testid="add-artboard-nav"
              className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
              onClick={() => useEditor.getState().setAddBoardOpen(true)}
              aria-label="新增畫板"
            >
              <Plus className="size-3.5" />
            </button>
          </div>
          {boards.map((b) => (
            <div
              key={b.id}
              className={cn("flex h-11 items-center gap-1 rounded-md px-1", selected === b.id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated/60")}
            >
              <button
                type="button"
                data-testid={`nav-artboard-${b.name}`}
                onClick={() => {
                  const el = document.querySelector("[data-canvas-host]");
                  const r = el?.getBoundingClientRect();
                  if (r && window.innerWidth < 720) useEditor.getState().focusArtboard(b.id, r.width, r.height);
                  else useEditor.getState().selectArtboard(b.id);
                }}
                className="flex min-w-0 flex-1 items-center justify-between px-1 text-left text-xs"
              >
                <span className="truncate">
                  {sourceOfArtboard(doc!, b) ? `${SITE_MODE_META[sourceOfArtboard(doc!, b)!.mode].short} · ` : ""}
                  {b.name}
                </span>
                <span className="ml-2 font-mono text-micro text-subtle">
                  {Math.round(b.width)}×{Math.round(b.height)}
                </span>
              </button>
              <button type="button" aria-label="複製畫板" className="flex size-11 shrink-0 items-center justify-center rounded-sm text-subtle hover:text-fg" onClick={() => useEditor.getState().duplicateArtboard(b.id)}>
                <Copy className="size-3.5" />
              </button>
              <button
                type="button"
                aria-label="刪除畫板"
                className="flex size-11 shrink-0 items-center justify-center rounded-sm text-subtle hover:text-danger disabled:opacity-30"
                disabled={boards.length <= 1}
                onClick={() => useEditor.getState().deleteArtboard(b.id)}
              >
                <Trash2 className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <Mini onClick={() => useEditor.getState().setAddBoardOpen(true)}>新增畫板</Mini>
      )}
    </div>
  );
}

export function HistoryPanel() {
  const past = useEditor((s) => s.past);
  const future = useEditor((s) => s.future);
  const log = useEditor((s) => s.commandLog);
  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-1">
        <Mini disabled={!past.length} onClick={() => useEditor.getState().undo()}>
          <Undo2 className="size-3.5" />
          復原
        </Mini>
        <Mini disabled={!future.length} onClick={() => useEditor.getState().redo()}>
          <Redo2 className="size-3.5" />
          重做
        </Mini>
      </div>
      <ul className="flex flex-col gap-0.5" data-testid="command-log">
        {[...log].reverse().slice(0, 24).map((h) => (
          <li key={h.id} className={cn("truncate px-1 py-1 text-xs", h.ok ? "text-muted" : "text-danger")}>
            {h.ok ? h.label : `${h.label} · ${h.error ?? "失敗"}`}
          </li>
        ))}
      </ul>
      {!log.length ? (
        <ul className="flex flex-col gap-0.5">
          {[...past].reverse().slice(0, 24).map((h, i) => (
            <li key={`${h.label}-${i}`} className="truncate px-1 py-1 text-xs text-muted">
              {h.label}
            </li>
          ))}
        </ul>
      ) : null}
      {!log.length && !past.length ? <p className="text-sm text-muted">尚無指令。畫布操作與 MCP 呼叫會列在這裡。</p> : null}
    </div>
  );
}

function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">{label}</p>
      <div className="flex flex-wrap gap-1">{children}</div>
    </div>
  );
}

function Chip({ on, onClick, children, testId }: { on?: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} className={cn("h-11 rounded-sm px-2 font-mono text-2xs", on ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}>
      {children}
    </button>
  );
}

function Mini({ onClick, children, disabled }: { onClick: () => void; children: ReactNode; disabled?: boolean }) {
  return (
    <button type="button" disabled={disabled} onClick={onClick} className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated px-2 text-2xs text-fg disabled:opacity-40">
      {children}
    </button>
  );
}

function Num({
  label,
  value,
  onChange,
  min,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="text-2xs text-subtle">{label}</span>
      <input
        type="number"
        value={value}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
        className="h-11 w-24 rounded-sm border border-border bg-elevated px-2 font-mono text-2xs tabular-nums"
      />
    </label>
  );
}

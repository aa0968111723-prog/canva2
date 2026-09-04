import { useEffect, useRef, useState, type ReactNode } from "react";
import { Copy, FlipHorizontal, FlipVertical, GitCompare, Plus, Redo2, RotateCcw, Square, Trash2, Undo2 } from "lucide-react";
import { FONT_CHOICES, STUDIO_LABEL, SWATCHES } from "@/lib/editor/catalog";
import { runExport } from "@/lib/editor/export-doc";
import { objWorldBounds, translateObj } from "@/lib/editor/geometry";
import { selectedObjects } from "@/lib/editor/arrange";
import { mixedValue } from "@/lib/editor/layer-tree";
import { useEditor } from "@/lib/editor/store";
import { formatOpened } from "@/lib/relative-time";
import { useMcp } from "@/lib/editor/mcp-store";
import type { DropShadow, Fill, TextListKind, VecObj } from "@/lib/documents/types";
import { isAutoHeight, layoutTextObj, listOf } from "@/lib/editor/text-layout";
import { sourceOfArtboard, SITE_MODE_META } from "@/lib/site/source";
import { ARTBOARD_KIND_LABEL } from "@/lib/documents/artboards";
import { LayersPanel } from "@/components/editor/layers-panel";
import { DesignSystemPanel } from "@/components/editor/design-system-panel";
import { AuditPanel } from "@/components/editor/audit-panel";
import { McpPanel } from "@/components/editor/mcp-panel";
import { AssetsPanel } from "@/components/editor/assets-panel";
import { sourceLabel, uniqueSvgColors } from "@/lib/design/assets";
import { cn } from "@/lib/utils";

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
        {pinned === "assets" && <AssetsPanel />}
      </div>
    </aside>
  );
}

export { LayersPanel } from "@/components/editor/layers-panel";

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
  const objs = doc && ids.length ? selectedObjects(doc, ids) : [];
  const obj = objs[0] ?? null;
  const board = doc?.artboards?.find((a) => a.id === (obj?.artboardId ?? abId));
  if (!obj && board) {
    return (
      <div className="flex flex-col gap-3" data-testid="inspect-transform">
        <p className="font-mono text-2xs text-muted">
          {board.name} · {Math.round(board.width)}×{Math.round(board.height)}
          {board.kind ? ` · ${ARTBOARD_KIND_LABEL[board.kind]}` : ""}
        </p>
        <Num label="X" value={Math.round(board.x)} onChange={(v) => useEditor.getState().updateArtboard(board.id, { x: v })} />
        <Num label="Y" value={Math.round(board.y)} onChange={(v) => useEditor.getState().updateArtboard(board.id, { y: v })} />
        <Num label="寬" value={Math.round(board.width)} min={8} onChange={(v) => useEditor.getState().updateArtboard(board.id, { width: Math.max(8, v) })} />
        <Num label="高" value={Math.round(board.height)} min={8} onChange={(v) => useEditor.getState().updateArtboard(board.id, { height: Math.max(8, v) })} />
        <button
          type="button"
          data-testid="open-adapt-sheet"
          className="h-11 rounded-md border border-border text-xs text-fg hover:bg-elevated"
          onClick={() => useEditor.getState().setAdaptOpen(true)}
        >
          切換尺寸（手機／平板／桌面）
        </button>
        <p className="text-2xs leading-relaxed text-muted">
          切換時可選固定、等比縮放、依約束重排，或另開獨立版面。代理重排會先顯示預覽。
        </p>
      </div>
    );
  }
  if (!obj) return <p className="text-sm text-muted">選取物件或畫板以變形</p>;
  const ox = board && obj.artboardId === board.id ? board.x : 0;
  const oy = board && obj.artboardId === board.id ? board.y : 0;
  const xs = mixedValue(objs.map((o) => Math.round(objWorldBounds(o).x - ox)));
  const ys = mixedValue(objs.map((o) => Math.round(objWorldBounds(o).y - oy)));
  const rots = mixedValue(objs.map((o) => Math.round(o.rotation)));
  const sized = objs.filter((o): o is VecObj & { width: number; height: number } => o.type !== "text" && o.type !== "line" && o.type !== "path" && "width" in o && "height" in o);
  const texts = objs.filter((o): o is Extract<VecObj, { type: "text" }> => o.type === "text");
  const ws = mixedValue([
    ...sized.map((o) => Math.round(o.width)),
    ...texts.map((o) => Math.round(o.width)),
  ]);
  const hs = mixedValue(sized.map((o) => Math.round(o.height)));
  const idSet = new Set(ids);
  return (
    <div className="flex flex-col gap-3" data-testid="inspect-transform">
      {board ? <p className="font-mono text-2xs text-muted">{board.name}{ids.length > 1 ? ` · ${ids.length} 個物件` : ""}</p> : null}
      <Num
        label="X"
        value={xs.value ?? 0}
        mixed={xs.mixed}
        testId="inspect-x"
        onChange={(v) => {
          patchSelected("移動", (o) => {
            if (!idSet.has(o.id) || o.locked) return o;
            const dx = v + ox - objWorldBounds(o).x;
            return translateObj(o, dx, 0);
          });
        }}
      />
      <Num
        label="Y"
        value={ys.value ?? 0}
        mixed={ys.mixed}
        testId="inspect-y"
        onChange={(v) => {
          patchSelected("移動", (o) => {
            if (!idSet.has(o.id) || o.locked) return o;
            const dy = v + oy - objWorldBounds(o).y;
            return translateObj(o, 0, dy);
          });
        }}
      />
      <Num
        label="旋轉"
        value={rots.value ?? 0}
        mixed={rots.mixed}
        testId="inspect-rotation"
        onChange={(v) => patchSelected("旋轉", (o) => (idSet.has(o.id) && !o.locked ? { ...o, rotation: v } : o))}
      />
      {texts.length || sized.length ? (
        <>
          <Num
            label="寬"
            value={ws.value ?? 0}
            mixed={ws.mixed}
            min={1}
            testId="inspect-w"
            onChange={(v) =>
              patchSelected("寬", (o) => (idSet.has(o.id) && !o.locked && "width" in o ? { ...o, width: Math.max(1, v) } : o))
            }
          />
          {sized.length ? (
            <Num
              label="高"
              value={hs.value ?? 0}
              mixed={hs.mixed}
              min={1}
              testId="inspect-h"
              onChange={(v) =>
                patchSelected("高", (o) => (idSet.has(o.id) && !o.locked && o.type !== "text" && "height" in o ? { ...o, height: Math.max(1, v) } : o))
              }
            />
          ) : null}
        </>
      ) : null}
      <div className="flex gap-1">
        <Mini onClick={() => useEditor.getState().flipSelection("h")}>
          <FlipHorizontal className="size-3.5" />
          水平翻轉
        </Mini>
        <Mini onClick={() => useEditor.getState().flipSelection("v")}>
          <FlipVertical className="size-3.5" />
          垂直翻轉
        </Mini>
      </div>
    </div>
  );
}

const DEFAULT_SHADOW: DropShadow = { dx: 0, dy: 8, blur: 16, color: "#161618", opacity: 0.2 };

export function AppearancePanel() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const objs = doc && ids.length ? selectedObjects(doc, ids) : [];
  if (!objs.length) return null;
  const idSet = new Set(ids);
  const opac = mixedValue(objs.map((o) => Math.round(o.opacity * 100) / 100));
  const rects = objs.filter((o): o is Extract<VecObj, { type: "rect" }> => o.type === "rect");
  const images = objs.filter((o): o is Extract<VecObj, { type: "image" }> => o.type === "image");
  const corners = mixedValue([...rects, ...images].map((o) => o.corner));
  const shadows = mixedValue(objs.map((o) => (o.shadow ? `${o.shadow.dx},${o.shadow.dy},${o.shadow.blur},${o.shadow.color},${o.shadow.opacity}` : "")));
  const sample = objs.find((o) => o.shadow)?.shadow ?? DEFAULT_SHADOW;
  const hasShadow = objs.some((o) => o.shadow && o.shadow.opacity > 0);
  return (
    <div className="flex flex-col gap-3" data-testid="inspect-appearance">
      <Num
        label="不透明"
        value={opac.value ?? 1}
        mixed={opac.mixed}
        min={0}
        max={1}
        step={0.01}
        testId="inspect-opacity"
        onChange={(v) => patchSelected("透明", (o) => (idSet.has(o.id) && !o.locked ? { ...o, opacity: Math.min(1, Math.max(0, v)) } : o))}
      />
      {rects.length || images.length ? (
        <Num
          label="圓角"
          value={corners.value ?? 0}
          mixed={corners.mixed}
          min={0}
          max={240}
          testId="inspect-corner"
          onChange={(v) => useEditor.getState().setOption({ rectCorner: Math.max(0, v) })}
        />
      ) : null}
      <div>
        <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">陰影</p>
        {hasShadow ? (
          <div className="flex flex-col gap-2">
            <Num label="X" value={sample.dx} mixed={shadows.mixed} onChange={(v) => patchShadow(idSet, { dx: v })} />
            <Num label="Y" value={sample.dy} mixed={shadows.mixed} onChange={(v) => patchShadow(idSet, { dy: v })} />
            <Num label="模糊" value={sample.blur} mixed={shadows.mixed} min={0} onChange={(v) => patchShadow(idSet, { blur: Math.max(0, v) })} />
            <Num
              label="透明"
              value={sample.opacity}
              mixed={shadows.mixed}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => patchShadow(idSet, { opacity: Math.min(1, Math.max(0, v)) })}
            />
            <label className="flex items-center justify-between gap-2">
              <span className="text-2xs text-subtle">顏色</span>
              <input
                type="color"
                data-testid="inspect-shadow-color"
                value={sample.color}
                onChange={(e) => patchShadow(idSet, { color: e.target.value })}
                className="h-11 w-24 cursor-pointer rounded-sm border border-border bg-elevated"
              />
            </label>
            <button
              type="button"
              className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
              onClick={() => patchSelected("陰影", (o) => (idSet.has(o.id) && !o.locked ? { ...o, shadow: null, shadowTokenId: undefined } : o))}
            >
              移除陰影
            </button>
          </div>
        ) : (
          <button
            type="button"
            data-testid="inspect-shadow-add"
            className="h-11 w-full rounded-md border border-border text-2xs text-fg hover:bg-elevated"
            onClick={() => patchSelected("陰影", (o) => (idSet.has(o.id) && !o.locked ? { ...o, shadow: { ...DEFAULT_SHADOW } } : o))}
          >
            加上陰影
          </button>
        )}
      </div>
    </div>
  );
}

export function ImagePropsPanel() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const objs = doc && ids.length ? selectedObjects(doc, ids) : [];
  const images = objs.filter((o): o is Extract<VecObj, { type: "image" }> => o.type === "image");
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<string | null>(null);
  if (!images.length || !doc) return null;
  const img = images[0]!;
  const asset = (doc.assets ?? []).find((a) => a.id === img.assetId) ?? null;
  const filters = img.filters ?? { brightness: 1, contrast: 1, saturate: 1, blur: 0 };
  const patch = (p: Record<string, unknown>) => {
    for (const o of images) {
      useEditor.getState().dispatch({ op: "updateObject", id: o.id, patch: p }, "canvas");
    }
  };
  const colors = asset?.original && (asset.kind === "svg" || asset.kind === "icon") ? uniqueSvgColors(asset.original) : [];
  return (
    <div className="flex flex-col gap-3" data-testid="inspect-image">
      <p className="text-2xs text-muted">
        {asset ? `${asset.name} · ${asset.sourceLabel ?? sourceLabel(asset.source)} · ${Math.round(asset.width)}×${Math.round(asset.height)}` : "缺少素材"}
      </p>
      <div className="grid grid-cols-2 gap-1">
        <button type="button" data-testid="image-replace" className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated" onClick={() => fileRef.current?.click()}>
          替換
        </button>
        <button type="button" data-testid="image-crop" className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated" onClick={() => useEditor.getState().setTool("crop")}>
          裁切
        </button>
        <button
          type="button"
          data-testid="image-reset-crop"
          className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
          onClick={() => patch({ crop: null })}
        >
          重設裁切
        </button>
        <button
          type="button"
          data-testid="image-cutout"
          className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
          onClick={async () => {
            const r = await useEditor.getState().cutoutSelection();
            setMsg(r.ok ? "已套用單色去背" : r.error ?? "去背失敗");
          }}
        >
          去背
        </button>
      </div>
      <input
        ref={fileRef}
        type="file"
        accept="image/*,.svg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void useEditor.getState().replaceSelectedImage(f).then((r) => setMsg(r.ok ? "已替換，比例已適配" : r.error ?? "替換失敗"));
          e.target.value = "";
        }}
      />
      {msg ? <p className="text-2xs text-muted">{msg}</p> : null}
      <Row label="遮罩">
        {(["none", "rect", "circle"] as const).map((m) => (
          <Chip key={m} on={(img.mask ?? "none") === m} onClick={() => patch({ mask: m })}>
            {m === "none" ? "無" : m === "circle" ? "圓" : "方"}
          </Chip>
        ))}
      </Row>
      <Num label="亮度" value={filters.brightness} min={0} max={3} step={0.05} onChange={(v) => patch({ filters: { ...filters, brightness: v } })} />
      <Num label="對比" value={filters.contrast} min={0} max={3} step={0.05} onChange={(v) => patch({ filters: { ...filters, contrast: v } })} />
      <Num label="飽和" value={filters.saturate} min={0} max={3} step={0.05} onChange={(v) => patch({ filters: { ...filters, saturate: v } })} />
      <Num label="模糊" value={filters.blur} min={0} max={24} step={0.5} onChange={(v) => patch({ filters: { ...filters, blur: v } })} />
      <button type="button" className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated" onClick={() => patch({ filters: null })}>
        重設濾鏡
      </button>
      {colors.length ? (
        <div>
          <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">SVG 顏色</p>
          <div className="flex flex-col gap-1.5">
            {colors.map((c) => {
              const mapped = img.svgFills?.[c] ?? c;
              return (
                <label key={c} className="flex items-center justify-between gap-2">
                  <span className="font-mono text-micro text-muted">{c}</span>
                  <input
                    type="color"
                    value={mapped}
                    onChange={(e) => patch({ svgFills: { ...(img.svgFills ?? {}), [c]: e.target.value } })}
                    className="h-11 w-16 cursor-pointer rounded-md border border-border bg-elevated"
                  />
                </label>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function TextPropsPanel() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  const objs = doc && ids.length ? selectedObjects(doc, ids) : [];
  const texts = objs.filter((o): o is Extract<VecObj, { type: "text" }> => o.type === "text");
  const content = mixedValue(texts.map((t) => t.text));
  const [draft, setDraft] = useState(content.mixed ? "" : (content.value ?? ""));
  useEffect(() => {
    setDraft(content.mixed ? "" : (content.value ?? ""));
  }, [ids, content.mixed, content.value]);
  if (!texts.length) return null;
  const textIds = texts.map((t) => t.id);
  const size = mixedValue(texts.map((t) => t.fontSize));
  const weight = mixedValue(texts.map((t) => t.fontWeight));
  const family = mixedValue(texts.map((t) => t.fontFamily));
  const align = mixedValue(texts.map((t) => t.align));
  const leading = mixedValue(texts.map((t) => t.lineHeight));
  const tracking = mixedValue(texts.map((t) => t.letterSpacing));
  const para = mixedValue(texts.map((t) => t.paragraphSpacing ?? 0));
  const auto = mixedValue(texts.map((t) => (isAutoHeight(t) ? "auto" : "fixed")));
  const list = mixedValue(texts.map((t) => listOf(t)));
  const overflow = texts.some((t) => layoutTextObj(t).overflow);
  const fontTokens = (doc?.tokens ?? []).filter((t) => t.kind === "font");
  const typeTokens = (doc?.tokens ?? []).filter((t) => t.kind === "type");
  const patch = (fields: {
    text?: string;
    fontSize?: number;
    fontWeight?: number;
    fontFamily?: string;
    align?: "left" | "center" | "right";
    lineHeight?: number;
    letterSpacing?: number;
    autoHeight?: boolean;
    height?: number;
    paragraphSpacing?: number;
    list?: TextListKind;
    fontTokenId?: string | null;
    typeTokenId?: string | null;
  }) => {
    useEditor.getState().dispatch({ op: "updateText", ids: textIds, ...fields }, "canvas");
  };
  const boxColor = texts[0]?.boxFill?.kind === "solid" ? texts[0].boxFill.color : "";
  return (
    <div className="flex flex-col gap-3" data-testid="inspect-text">
      <label className="flex flex-col gap-1">
        <span className="text-2xs font-medium uppercase tracking-wider text-subtle">文字</span>
        <textarea
          data-testid="inspect-text-content"
          value={draft}
          placeholder={content.mixed ? "混合" : ""}
          rows={3}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (content.mixed && draft === "") return;
            if (draft !== (content.value ?? "")) patch({ text: draft });
          }}
          className="min-h-16 rounded-sm border border-border bg-elevated px-2 py-2 text-xs text-fg outline-none"
        />
      </label>
      {overflow ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 px-2 py-1.5 text-2xs text-danger" data-testid="text-overflow-warn">
          文字超出框，已被裁切。可改自動高度或拉高文字框。
        </p>
      ) : null}
      <Row label="字體">
        {FONT_CHOICES.map((f) => (
          <Chip key={f.id} on={!family.mixed && family.value === f.id} onClick={() => patch({ fontFamily: f.id })}>
            {f.label}
          </Chip>
        ))}
      </Row>
      {fontTokens.length ? (
        <Row label="字體 token">
          {fontTokens.map((t) => (
            <Chip
              key={t.id}
              on={texts.every((x) => x.fontFamily === t.value || x.fontTokenId === t.id)}
              onClick={() => patch({ fontFamily: t.value, fontTokenId: t.id })}
            >
              {t.name}
            </Chip>
          ))}
        </Row>
      ) : null}
      {typeTokens.length ? (
        <Row label="字級 token">
          {typeTokens.map((t) => (
            <Chip key={t.id} on={texts.every((x) => x.typeTokenId === t.id)} onClick={() => useEditor.getState().dispatch({ op: "applyToken", ids: textIds, tokenId: t.id, target: "type" }, "canvas")}>
              {t.name}
            </Chip>
          ))}
        </Row>
      ) : null}
      <Num label="字級" value={size.value ?? 24} mixed={size.mixed} min={8} max={400} testId="inspect-font-size" onChange={(v) => patch({ fontSize: v })} />
      <Row label="字重">
        {([400, 500, 600] as const).map((w) => (
          <Chip key={w} on={!weight.mixed && weight.value === w} onClick={() => patch({ fontWeight: w })}>
            {w === 400 ? "Reg" : w === 500 ? "Med" : "Sem"}
          </Chip>
        ))}
      </Row>
      <Row label="對齊">
        {(
          [
            ["left", "左"],
            ["center", "中"],
            ["right", "右"],
          ] as const
        ).map(([id, lab]) => (
          <Chip key={id} on={!align.mixed && align.value === id} onClick={() => patch({ align: id })}>
            {lab}
          </Chip>
        ))}
      </Row>
      <Row label="清單">
        {(
          [
            ["none", "無"],
            ["bullet", "項目"],
            ["number", "編號"],
          ] as const
        ).map(([id, lab]) => (
          <Chip key={id} on={!list.mixed && list.value === id} onClick={() => patch({ list: id })}>
            {lab}
          </Chip>
        ))}
      </Row>
      <Row label="高度">
        <Chip on={!auto.mixed && auto.value === "auto"} onClick={() => patch({ autoHeight: true })}>
          自動
        </Chip>
        <Chip
          on={!auto.mixed && auto.value === "fixed"}
          onClick={() => {
            const h = texts[0] ? layoutTextObj(texts[0]).contentHeight : 48;
            patch({ autoHeight: false, height: Math.max(12, texts[0]?.height ?? h) });
          }}
        >
          固定
        </Chip>
      </Row>
      {!auto.mixed && auto.value === "fixed" ? (
        <Num
          label="框高"
          value={texts[0]?.height ?? layoutTextObj(texts[0]!).height}
          mixed={false}
          min={12}
          max={4000}
          onChange={(v) => patch({ autoHeight: false, height: v })}
        />
      ) : null}
      <Num label="行高" value={leading.value ?? 1.2} mixed={leading.mixed} min={0.8} max={3} step={0.05} onChange={(v) => patch({ lineHeight: v })} />
      <Num label="字距" value={tracking.value ?? 0} mixed={tracking.mixed} min={-20} max={80} step={0.1} onChange={(v) => patch({ letterSpacing: v })} />
      <Num label="段距" value={para.value ?? 0} mixed={para.mixed} min={0} max={120} step={1} onChange={(v) => patch({ paragraphSpacing: v })} />
      <label className="flex h-11 items-center justify-between gap-2">
        <span className="text-2xs text-subtle">文字框背景</span>
        <input
          type="color"
          aria-label="文字框背景"
          value={boxColor || "#f3f1ec"}
          onChange={(e) =>
            useEditor.getState().dispatch(
              { op: "updateObject", id: textIds[0]!, patch: { boxFill: { kind: "solid", color: e.target.value, opacity: 1 } } },
              "canvas",
            )
          }
          className="h-8 w-12 cursor-pointer rounded-sm border border-border bg-elevated"
        />
      </label>
      {boxColor ? (
        <button
          type="button"
          className="h-11 rounded-md border border-border text-2xs text-fg hover:bg-elevated"
          onClick={() => useEditor.getState().dispatch({ op: "updateObject", id: textIds[0]!, patch: { boxFill: { kind: "none" } } }, "canvas")}
        >
          清除背景
        </button>
      ) : null}
      <p className="text-2xs leading-relaxed text-muted">顏色、描邊與陰影用上方填色／筆畫／陰影。雙擊畫布上的文字可直接編輯。</p>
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
        <Mini
          onClick={() => {
            const el = document.querySelector("[data-canvas-host]");
            const r = el?.getBoundingClientRect();
            if (r) useEditor.getState().fitSelection(r.width, r.height);
          }}
        >
          選取
        </Mini>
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
                  {b.kind ? `${ARTBOARD_KIND_LABEL[b.kind]} · ` : ""}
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
  const versions = useEditor((s) => s.versions);
  const compare = useEditor((s) => s.historyCompare);
  const proposal = useEditor((s) => s.proposal);
  const [name, setName] = useState("");

  return (
    <div className="flex flex-col gap-3" data-testid="history-panel">
      <div className="flex gap-1">
        <Mini testId="history-undo" disabled={!past.length} onClick={() => useEditor.getState().undo()}>
          <Undo2 className="size-3.5" />
          復原
        </Mini>
        <Mini testId="history-redo" disabled={!future.length} onClick={() => useEditor.getState().redo()}>
          <Redo2 className="size-3.5" />
          重做
        </Mini>
      </div>
      <div className="flex gap-1">
        <Mini
          testId="history-stop-ai"
          onClick={() => {
            useEditor.getState().abortPending();
            useMcp.getState().stopSession();
          }}
        >
          <Square className="size-3.5" />
          停止 AI
        </Mini>
        <Mini
          testId="history-clear-session"
          onClick={() => {
            useEditor.getState().abortPending();
            useMcp.getState().clearTranscript();
          }}
        >
          清空對話
        </Mini>
      </div>
      {proposal ? <p className="text-2xs leading-relaxed text-muted">進行中的建議不會寫入歷史。停止後不會留下舊答案。</p> : null}

      {compare ? (
        <div className="rounded-md border border-hairline bg-surface px-2 py-2" data-testid="history-compare">
          <div className="flex items-start justify-between gap-2">
            <p className="text-2xs font-medium">{compare.title}</p>
            <button type="button" className="text-2xs text-muted hover:text-fg" onClick={() => useEditor.getState().clearCompare()}>
              關閉
            </button>
          </div>
          <p className="mt-1 text-2xs leading-relaxed text-muted" data-testid="history-compare-before">
            前：{compare.diff.before}
          </p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted" data-testid="history-compare-after">
            後：{compare.diff.after}
          </p>
          <p className="mt-1 text-2xs text-subtle">
            新增 {compare.diff.added.length} · 刪除 {compare.diff.removed.length} · 變更 {compare.diff.changed.length}
          </p>
          {compare.diff.added.length ? (
            <p className="mt-1 text-2xs text-fg">新增 {compare.diff.added.map((i) => i.name).join("、")}</p>
          ) : null}
          {compare.diff.removed.length ? (
            <p className="mt-0.5 text-2xs text-danger">刪除 {compare.diff.removed.map((i) => i.name).join("、")}</p>
          ) : null}
          {compare.diff.changed.slice(0, 6).map((c, i) => (
            <button
              key={`${c.id}-${c.field}-${i}`}
              type="button"
              className="mt-0.5 block w-full truncate rounded-sm px-0 py-1 text-left text-2xs text-muted hover:bg-elevated hover:text-fg"
              onClick={() => useEditor.getState().select([c.id])}
            >
              {c.name} · {c.field} {c.from} → {c.to}
            </button>
          ))}
          {!compare.diff.added.length && !compare.diff.removed.length && !compare.diff.changed.length ? (
            <p className="mt-1 text-2xs text-muted">這一步沒有物件差異。</p>
          ) : null}
        </div>
      ) : null}

      <div>
        <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">步驟</p>
        <ul className="flex flex-col gap-0.5" data-testid="history-steps">
          <li className="truncate px-1 py-1 text-xs text-fg">現在</li>
          {[...past].reverse().map((h, i) => {
            const index = past.length - 1 - i;
            return (
              <li key={`${h.label}-${index}`} className="flex items-center gap-1">
                <button
                  type="button"
                  data-testid={`history-step-${index}`}
                  className="min-w-0 flex-1 truncate rounded-sm px-1 py-1 text-left text-xs text-muted hover:bg-elevated hover:text-fg"
                  onClick={() => useEditor.getState().restorePast(index)}
                >
                  {h.label || "步驟"}
                </button>
                <button
                  type="button"
                  aria-label="比較"
                  data-testid={`history-compare-step-${index}`}
                  className="flex size-11 shrink-0 items-center justify-center rounded-sm text-subtle hover:text-fg"
                  onClick={() => useEditor.getState().comparePast(index)}
                >
                  <GitCompare className="size-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
        {!past.length ? <p className="px-1 text-sm text-muted">尚無步驟。拖曳、輸入與 AI 套用會出現在這裡。</p> : null}
      </div>

      <div>
        <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">命名版本</p>
        <form
          className="flex gap-1"
          onSubmit={(e) => {
            e.preventDefault();
            void useEditor.getState().nameVersion(name.trim() || undefined, "manual");
            setName("");
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="例如：送印前"
            maxLength={80}
            data-testid="history-version-name"
            className="h-11 min-w-0 flex-1 rounded-md border border-border bg-elevated px-2 text-xs text-fg outline-none"
          />
          <button
            type="submit"
            data-testid="history-name-version"
            className="flex h-11 items-center justify-center gap-1 rounded-md bg-elevated px-3 text-2xs text-fg"
          >
            命名
          </button>
        </form>
        <ul className="mt-2 flex flex-col gap-0.5" data-testid="history-versions">
          {versions.map((v) => (
            <li key={v.id} className="rounded-md border border-hairline px-2 py-2">
              <p className="truncate text-xs font-medium">{v.name}</p>
              <p className="mt-0.5 truncate font-mono text-micro text-subtle">
                {formatOpened(v.at)} · {v.source === "agent" || v.source === "mcp" ? "AI" : "手動"}
              </p>
              <div className="mt-1 flex gap-1">
                <Mini testId={`history-restore-${v.id}`} onClick={() => void useEditor.getState().restoreVersion(v.id)}>
                  <RotateCcw className="size-3.5" />
                  還原
                </Mini>
                <Mini testId={`history-compare-${v.id}`} onClick={() => void useEditor.getState().compareVersion(v.id)}>
                  <GitCompare className="size-3.5" />
                  比較
                </Mini>
                <Mini testId={`history-delete-${v.id}`} onClick={() => void useEditor.getState().removeVersion(v.id)}>
                  <Trash2 className="size-3.5" />
                </Mini>
              </div>
            </li>
          ))}
        </ul>
        {!versions.length ? <p className="mt-1 text-sm text-muted">可把目前稿件存成可還原的命名版本。</p> : null}
      </div>

      <div>
        <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">指令紀錄</p>
        <ul className="flex flex-col gap-0.5" data-testid="command-log">
          {[...log].reverse().slice(0, 24).map((h) => (
            <li key={h.id} className={cn("truncate px-1 py-1 text-xs", h.ok ? "text-muted" : "text-danger")}>
              {h.ok ? h.label : `${h.label} · ${h.error ?? "失敗"}`}
            </li>
          ))}
        </ul>
        {!log.length && !past.length ? <p className="text-sm text-muted">尚無指令。畫布操作與 MCP 呼叫會列在這裡。</p> : null}
      </div>
    </div>
  );
}

function patchSelected(label: string, fn: (obj: VecObj) => VecObj) {
  useEditor.getState().updateObjects(label, fn);
}

function patchShadow(ids: Set<string>, patch: Partial<DropShadow>) {
  patchSelected("陰影", (o) => {
    if (!ids.has(o.id) || o.locked) return o;
    const base = o.shadow ?? DEFAULT_SHADOW;
    return { ...o, shadow: { ...base, ...patch }, shadowTokenId: undefined };
  });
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

function Mini({ onClick, children, disabled, testId }: { onClick?: () => void; children: ReactNode; disabled?: boolean; testId?: string }) {
  return (
    <button type="button" data-testid={testId} disabled={disabled} onClick={onClick} className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated px-2 text-2xs text-fg disabled:opacity-40">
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
  mixed,
  testId,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  mixed?: boolean;
  testId?: string;
}) {
  return (
    <label className="flex items-center justify-between gap-2">
      <span className="text-2xs text-subtle">{label}</span>
      <input
        type="number"
        data-testid={testId}
        value={mixed ? "" : value}
        placeholder={mixed ? "混合" : undefined}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          if (e.target.value === "") return;
          const v = Number(e.target.value);
          if (Number.isNaN(v)) return;
          onChange(v);
        }}
        className="h-11 w-24 rounded-sm border border-border bg-elevated px-2 font-mono text-2xs tabular-nums"
      />
    </label>
  );
}

import type { CommandSource, FolioCommand, ProposeChangesCommand } from "@/lib/commands/types";
import { cloneWithNewIds } from "@/lib/design/components";
import { applyConstraints } from "@/lib/design/constraints";
import { auditDoc, type AuditIssue } from "@/lib/design/audit";
import {
  inferArtboardKind,
  makeArtboard,
  migrateLegacyToArtboards,
  nextArtboardOrigin,
} from "@/lib/documents/artboards";
import { nextName } from "@/lib/documents/factory";
import type { Artboard, ArtboardAdaptMode, ArtboardKind, FolioDoc, VecObj } from "@/lib/documents/types";
import { scaleObj, translateObj } from "@/lib/editor/geometry";

export const ADAPT_MODES: { id: ArtboardAdaptMode; label: string; hint: string }[] = [
  { id: "fixed", label: "固定", hint: "只改畫板外框，物件座標不變。超出的部分會被裁切。" },
  { id: "scale", label: "等比縮放", hint: "依較短邊等比縮放，物件長寬比不變。" },
  { id: "reflow", label: "重新排版", hint: "依每個物件的約束貼邊、置中或拉伸。沒設約束的維持左上。" },
  { id: "independent", label: "獨立版面", hint: "另開一張畫板複製內容，原稿不動，之後分開編輯。" },
];

export type AdaptPlacement = "in-place" | "copy";

export type AdaptSpec = {
  sourceId: string;
  width: number;
  height: number;
  mode: ArtboardAdaptMode;
  placement?: AdaptPlacement;
  name?: string;
  kind?: ArtboardKind;
  background?: string;
};

export function uniformScaleFactor(prevW: number, prevH: number, nextW: number, nextH: number) {
  const sx = prevW ? nextW / prevW : 1;
  const sy = prevH ? nextH / prevH : 1;
  if (!Number.isFinite(sx) || !Number.isFinite(sy) || sx <= 0 || sy <= 0) return 1;
  return Math.min(sx, sy);
}

function stampArtboard(obj: VecObj, destId: string): VecObj {
  const next = { ...obj, artboardId: destId };
  if (next.type === "group") next.children = next.children.map((c) => stampArtboard(c, destId));
  return next;
}

function copyBoardObjects(doc: FolioDoc, source: Artboard, dest: Artboard): FolioDoc {
  const dx = dest.x - source.x;
  const dy = dest.y - source.y;
  return {
    ...doc,
    layers: doc.layers.map((l) => {
      const clones = l.objects
        .filter((o) => o.artboardId === source.id)
        .map((o) => stampArtboard(translateObj(cloneWithNewIds(o), dx, dy), dest.id));
      const srcPx = l.pixelsByBoard?.[source.id];
      const pixelsByBoard = srcPx ? { ...l.pixelsByBoard, [dest.id]: srcPx } : l.pixelsByBoard;
      return { ...l, objects: [...l.objects, ...clones], pixelsByBoard };
    }),
  };
}

function scaleBoardContents(doc: FolioDoc, prev: Artboard, next: Artboard): FolioDoc {
  const s = uniformScaleFactor(prev.width, prev.height, next.width, next.height);
  if (Math.abs(s - 1) < 1e-6) return doc;
  const origin = { x: prev.x, y: prev.y };
  return {
    ...doc,
    layers: doc.layers.map((l) =>
      l.kind !== "vector"
        ? l
        : {
            ...l,
            objects: l.objects.map((o) => (o.artboardId === next.id ? scaleObj(o, s, s, origin) : o)),
          },
    ),
  };
}

function applyMode(doc: FolioDoc, prev: Artboard, next: Artboard, mode: ArtboardAdaptMode): FolioDoc {
  if (prev.width === next.width && prev.height === next.height) return doc;
  if (mode === "fixed" || mode === "independent") return doc;
  if (mode === "scale") return scaleBoardContents(doc, prev, next);
  return applyConstraints(doc, prev, next);
}

function replaceBoard(doc: FolioDoc, next: Artboard): FolioDoc {
  return { ...doc, artboards: (doc.artboards ?? []).map((a) => (a.id === next.id ? next : a)) };
}

export function applyAdaptSpec(doc: FolioDoc, spec: AdaptSpec): { doc: FolioDoc; artboardId: string } | { error: string } {
  const width = Math.max(8, Math.round(spec.width));
  const height = Math.max(8, Math.round(spec.height));
  const base = migrateLegacyToArtboards(doc);
  const source = (base.artboards ?? []).find((a) => a.id === spec.sourceId);
  if (!source) return { error: `找不到畫板 ${spec.sourceId}` };
  const kind = spec.kind ?? inferArtboardKind(width, height, spec.name);
  const placement: AdaptPlacement =
    spec.placement ?? (spec.mode === "independent" ? "copy" : "in-place");

  if (placement === "in-place") {
    if (spec.mode === "independent") return { error: "獨立版面必須另開一張畫板" };
    const nextBoard: Artboard = {
      ...source,
      width,
      height,
      ...(spec.name ? { name: spec.name } : {}),
      ...(kind ? { kind } : {}),
    };
    let next = replaceBoard(base, nextBoard);
    next = applyMode(next, source, nextBoard, spec.mode);
    return { doc: next, artboardId: source.id };
  }

  const origin = nextArtboardOrigin(base, width);
  const names = (base.artboards ?? []).map((a) => a.name);
  const label = spec.name?.trim() || nextName(names, `${source.name} · ${ADAPT_MODES.find((m) => m.id === spec.mode)?.label ?? "尺寸"}`);
  const dest = makeArtboard(label, width, height, origin, spec.background ?? source.background, {
    kind,
    parentId: source.id,
  });
  const virtualPrev: Artboard = { ...dest, width: source.width, height: source.height };
  let next: FolioDoc = { ...base, artboards: [...(base.artboards ?? []), dest] };
  next = copyBoardObjects(next, source, dest);
  next = applyMode(next, virtualPrev, dest, spec.mode);
  return { doc: next, artboardId: dest.id };
}

export function adaptIssues(doc: FolioDoc, artboardId: string): AuditIssue[] {
  return auditDoc(doc).filter((i) => i.artboardId === artboardId);
}

export function adaptSummary(issues: AuditIssue[]) {
  const crop = issues.filter((i) => i.kind === "overflow").length;
  const text = issues.filter((i) => i.kind === "text-overflow" || i.kind === "text-size").length;
  const touch = issues.filter((i) => i.kind === "touch-target").length;
  const small = issues.filter((i) => i.kind === "too-small").length;
  const parts: string[] = [];
  if (crop) parts.push(`${crop} 個物件超出畫板`);
  if (text) parts.push(`${text} 處文字過小或溢位`);
  if (touch) parts.push(`${touch} 個觸控區不足 44px`);
  if (small) parts.push(`${small} 個元素太小`);
  if (!parts.length) return "此尺寸目前沒有裁切、溢位或觸控問題。";
  return `預覽：${parts.join("、")}。確認後才會寫入。`;
}

export function adaptSyncProposal(doc: FolioDoc, cmd: FolioCommand, source: CommandSource): ProposeChangesCommand | null {
  if (source === "canvas" || source === "shortcut") return null;
  if (cmd.op === "proposeChanges") return null;
  const inner = cmd.op === "batch" ? cmd.commands : [cmd];
  const hits = inner.filter((c) => c.op === "adaptArtboard" || c.op === "resizeArtboard");
  if (!hits.length) return null;
  const first = hits[0]!;
  const sourceId = first.op === "adaptArtboard" ? first.sourceId : first.op === "resizeArtboard" ? first.id : "";
  const board = (doc.artboards ?? []).find((a) => a.id === sourceId);
  const mode = first.op === "adaptArtboard" || first.op === "resizeArtboard" ? first.mode : "reflow";
  const modeLabel = ADAPT_MODES.find((m) => m.id === mode)?.label ?? mode;
  return {
    op: "proposeChanges",
    title: `切換「${board?.name ?? "畫板"}」尺寸（${modeLabel}）`,
    summary: "代理不會自動重排整份作品。先看差異預覽，確認後才寫入，可拒絕或撤銷。",
    commands: cmd.op === "batch" ? cmd.commands : [cmd],
  };
}

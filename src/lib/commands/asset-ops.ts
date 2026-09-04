import type { ApplyContext, CommandApplyResult, CommandErrorCode, CommandOp, FolioCommand } from "@/lib/commands/types";
import { COMMAND_LABEL } from "@/lib/commands/types";
import { findObject, summarizeDoc } from "@/lib/commands/walk";
import {
  coerceAsset,
  containCentered,
  filtersAreDefault,
  findAsset,
  maskOf,
  MAX_ASSET_CHARS,
  normalizeCrop,
  normalizeFilters,
  placeAssetSize,
  purgeAssetFromDoc,
} from "@/lib/design/assets";
import { rehomeObject, syncExtent } from "@/lib/documents/artboards";
import { makeImage, makeLayer, nextName } from "@/lib/documents/factory";
import type { FolioAsset, FolioDoc, ImageObj, Layer } from "@/lib/documents/types";

function fail(op: string, code: CommandErrorCode, message: string, before = ""): CommandApplyResult {
  return {
    ok: false,
    op,
    label: COMMAND_LABEL[op as CommandOp] ?? op,
    before,
    after: before,
    affectedIds: [],
    error: { code, message },
  };
}

function ok(
  op: CommandOp,
  doc: FolioDoc,
  before: string,
  affectedIds: string[],
  extra?: { selectIds?: string[]; result?: Record<string, unknown>; label?: string },
): CommandApplyResult {
  const next = syncExtent({ ...doc, updatedAt: Date.now() });
  return {
    ok: true,
    op,
    label: extra?.label ?? COMMAND_LABEL[op],
    before,
    after: summarizeDoc(next),
    affectedIds,
    doc: next,
    selectIds: extra?.selectIds,
    result: extra?.result,
  };
}

const ASSET_OPS = new Set<CommandOp>(["addImage", "replaceImage", "updateAsset", "deleteAsset"]);

export function isAssetOp(op: string): boolean {
  return ASSET_OPS.has(op as CommandOp);
}

function pickVectorLayer(doc: FolioDoc, layerId?: string, fallback?: string | null): { layers: Layer[]; layer: Layer } {
  const layers = doc.layers.map((l) => ({ ...l, objects: [...l.objects] }));
  let layer =
    layers.find((l) => l.id === (layerId ?? fallback ?? "") && l.kind === "vector" && !l.locked) ??
    [...layers].reverse().find((l) => l.kind === "vector" && !l.locked && l.visible);
  if (!layer) {
    layer = makeLayer("vector", nextName(layers.map((l) => l.name), "圖層"));
    layers.push(layer);
  }
  return { layers, layer };
}

function parseIncomingAsset(raw: FolioAsset | Record<string, unknown>): FolioAsset | null {
  return coerceAsset(raw);
}

export function applyAssetCommand(doc: FolioDoc, cmd: FolioCommand, ctx: ApplyContext = {}): CommandApplyResult | null {
  if (!isAssetOp(cmd.op)) return null;
  const before = summarizeDoc(doc);
  switch (cmd.op) {
    case "addImage":
      return addImage(doc, cmd, ctx, before);
    case "replaceImage":
      return replaceImage(doc, cmd, before);
    case "updateAsset":
      return updateAsset(doc, cmd, before);
    case "deleteAsset":
      return deleteAsset(doc, cmd, before);
    default:
      return null;
  }
}

function addImage(
  doc: FolioDoc,
  cmd: Extract<FolioCommand, { op: "addImage" }>,
  ctx: ApplyContext,
  before: string,
): CommandApplyResult {
  const asset = parseIncomingAsset(cmd.asset);
  if (!asset) return fail(cmd.op, "invalid", "素材無效或太大", before);
  const assets = [...(doc.assets ?? [])];
  const existing = assets.find((a) => a.id === asset.id);
  if (!existing) assets.push(asset);
  const used = existing ?? asset;
  const board = doc.artboards?.find((a) => a.id === (cmd.artboardId ?? ctx.selectedArtboardId ?? "")) ?? doc.artboards?.[0];
  const frame = board ?? { id: null as string | null, x: 0, y: 0, width: doc.width, height: doc.height };
  const maxW = Math.min(frame.width, 480) * 0.72;
  const maxH = Math.min(frame.height, 480) * 0.72;
  const sized = placeAssetSize(used, maxW, maxH);
  const width = cmd.width ?? sized.width;
  const height = cmd.height ?? sized.height;
  const x = cmd.x ?? frame.x + (frame.width - width) / 2;
  const y = cmd.y ?? frame.y + (frame.height - height) / 2;
  const { layers, layer } = pickVectorLayer(doc, cmd.layerId, ctx.activeLayerId);
  let obj: ImageObj = makeImage({
    x,
    y,
    width,
    height,
    assetId: used.id,
    name: cmd.name ?? used.name,
  });
  if (cmd.artboardId !== undefined) obj = { ...obj, artboardId: cmd.artboardId };
  else obj = rehomeObject({ ...obj, artboardId: obj.artboardId ?? ctx.selectedArtboardId ?? board?.id ?? null }, doc) as ImageObj;
  layer.objects = [...layer.objects, obj];
  return ok(cmd.op, { ...doc, layers, assets }, before, [obj.id, used.id], {
    selectIds: [obj.id],
    result: { objectId: obj.id, assetId: used.id, layerId: layer.id, artboardId: obj.artboardId ?? null },
  });
}

function replaceImage(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "replaceImage" }>, before: string): CommandApplyResult {
  const hit = findObject(doc, cmd.id);
  if (!hit || hit.obj.type !== "image") return fail(cmd.op, "not_found", "請選取圖片物件", before);
  if (hit.obj.locked) return fail(cmd.op, "locked", "物件已鎖定", before);
  const asset = parseIncomingAsset(cmd.asset);
  if (!asset) return fail(cmd.op, "invalid", "素材無效或太大", before);
  const box = { x: hit.obj.x, y: hit.obj.y, width: hit.obj.width, height: hit.obj.height };
  const fitted = containCentered(asset.width, asset.height, box);
  const nextObj: ImageObj = {
    ...hit.obj,
    assetId: asset.id,
    x: fitted.x,
    y: fitted.y,
    width: fitted.width,
    height: fitted.height,
    crop: undefined,
    svgFills: asset.kind === "raster" ? undefined : hit.obj.svgFills,
  };
  const assets = [...(doc.assets ?? []).filter((a) => a.id !== asset.id), asset];
  const layers = doc.layers.map((l) => {
    if (l.id !== hit.layer.id) return l;
    return {
      ...l,
      objects: l.objects.map((o) => replaceInTree(o, cmd.id, nextObj)),
    };
  });
  return ok(cmd.op, { ...doc, layers, assets }, before, [cmd.id, asset.id], {
    selectIds: [cmd.id],
    result: { objectId: cmd.id, assetId: asset.id },
  });
}

function replaceInTree(obj: FolioDoc["layers"][number]["objects"][number], id: string, next: ImageObj): FolioDoc["layers"][number]["objects"][number] {
  if (obj.id === id) return next;
  if (obj.type === "group") return { ...obj, children: obj.children.map((c) => replaceInTree(c, id, next)) };
  return obj;
}

function updateAsset(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "updateAsset" }>, before: string): CommandApplyResult {
  const assets = [...(doc.assets ?? [])];
  const idx = assets.findIndex((a) => a.id === cmd.id);
  if (idx < 0) return fail(cmd.op, "not_found", "找不到素材", before);
  const prev = assets[idx]!;
  const p = cmd.patch;
  if (p.preview && p.preview.length > MAX_ASSET_CHARS) return fail(cmd.op, "invalid", "素材太大", before);
  const next: FolioAsset = {
    ...prev,
    name: p.name != null && p.name.trim() ? p.name.trim().slice(0, 80) : prev.name,
    favorite: p.favorite != null ? p.favorite : prev.favorite,
    preview: p.preview ?? prev.preview,
    original: p.original === null ? undefined : p.original ?? prev.original,
    width: p.width != null ? Math.max(1, p.width) : prev.width,
    height: p.height != null ? Math.max(1, p.height) : prev.height,
    source: p.source ?? prev.source,
    sourceLabel: p.sourceLabel ?? prev.sourceLabel,
  };
  assets[idx] = next;
  return ok(cmd.op, { ...doc, assets }, before, [cmd.id], { result: { assetId: cmd.id, favorite: next.favorite === true } });
}

function deleteAsset(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "deleteAsset" }>, before: string): CommandApplyResult {
  const asset = findAsset(doc, cmd.id);
  if (!asset) return fail(cmd.op, "not_found", "找不到素材", before);
  const next = purgeAssetFromDoc(doc, cmd.id);
  return ok(cmd.op, next, before, [cmd.id], { selectIds: [], result: { assetId: cmd.id, hard: true } });
}

export function applyImagePatch(obj: ImageObj, patch: {
  assetId?: string;
  crop?: { x: number; y: number; width: number; height: number } | null;
  filters?: { brightness?: number; contrast?: number; saturate?: number; blur?: number } | null;
  mask?: string | null;
  svgFills?: Record<string, string> | null;
  corner?: number;
}): ImageObj {
  const next: ImageObj = { ...obj };
  if (patch.assetId) next.assetId = patch.assetId;
  if (patch.crop === null) next.crop = undefined;
  else if (patch.crop) next.crop = normalizeCrop(patch.crop);
  if (patch.filters === null) next.filters = undefined;
  else if (patch.filters) {
    const n = normalizeFilters(patch.filters);
    next.filters = filtersAreDefault(n) ? undefined : n;
  }
  if (patch.mask !== undefined) {
    const m = maskOf(patch.mask);
    next.mask = m === "none" ? undefined : m;
  }
  if (patch.svgFills !== undefined) {
    next.svgFills = patch.svgFills && Object.keys(patch.svgFills).length ? patch.svgFills : undefined;
  }
  if (patch.corner != null) next.corner = Math.max(0, patch.corner);
  return next;
}

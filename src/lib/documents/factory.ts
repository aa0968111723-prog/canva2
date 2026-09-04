import { uid } from "@/lib/utils";
import {
  DEFAULT_FILL,
  DEFAULT_STROKE,
  type Fill,
  type FolioDoc,
  type ImageObj,
  type Layer,
  type Stroke,
  type VecObj,
} from "@/lib/documents/types";
import type { Unit } from "@/lib/units";
import { objWorldBounds, unionBounds } from "@/lib/editor/geometry";
import { presetToPixels, type SizePreset } from "@/lib/documents/presets";
import { makeArtboard } from "@/lib/documents/artboards";
import { defaultSystemTokens } from "@/lib/design/tokens";
import { defaultSystemStyles } from "@/lib/design/styles";
import { remapAssetIds } from "@/lib/design/assets";

export function solid(color: string, opacity = 1): Fill {
  return { kind: "solid", color, opacity };
}

export function noneFill(): Fill {
  return { kind: "none" };
}

export function stroke(color: string, width: number, extra: Partial<Stroke> = {}): Stroke {
  return { ...DEFAULT_STROKE, color, width, ...extra };
}

export function noStroke(): Stroke {
  return { ...DEFAULT_STROKE, width: 0 };
}

const base = {
  visible: true,
  locked: false,
  opacity: 1,
  rotation: 0,
  artboardId: null as string | null,
};

export function makeRect(
  p: Partial<Extract<VecObj, { type: "rect" }>> & { x: number; y: number; width: number; height: number },
): Extract<VecObj, { type: "rect" }> {
  return {
    id: p.id ?? uid(),
    name: p.name ?? "矩形",
    type: "rect",
    ...base,
    fill: p.fill ?? DEFAULT_FILL,
    stroke: p.stroke ?? noStroke(),
    corner: p.corner ?? 0,
    ...p,
  };
}

export function makeEllipse(
  p: Partial<Extract<VecObj, { type: "ellipse" }>> & { x: number; y: number; width: number; height: number },
): Extract<VecObj, { type: "ellipse" }> {
  return {
    id: p.id ?? uid(),
    name: p.name ?? "橢圓",
    type: "ellipse",
    ...base,
    fill: p.fill ?? DEFAULT_FILL,
    stroke: p.stroke ?? noStroke(),
    ...p,
  };
}

export function makePolygon(
  p: Partial<Extract<VecObj, { type: "polygon" }>> & { x: number; y: number; width: number; height: number },
): Extract<VecObj, { type: "polygon" }> {
  return {
    id: p.id ?? uid(),
    name: p.name ?? (p.star ? "星形" : "多邊形"),
    type: "polygon",
    ...base,
    fill: p.fill ?? DEFAULT_FILL,
    stroke: p.stroke ?? noStroke(),
    sides: p.sides ?? 5,
    star: p.star ?? false,
    inner: p.inner ?? 0.48,
    ...p,
  };
}

export function makePath(
  p: Partial<Extract<VecObj, { type: "path" }>> & { points: Extract<VecObj, { type: "path" }>["points"] },
): Extract<VecObj, { type: "path" }> {
  return {
    id: p.id ?? uid(),
    name: p.name ?? "路徑",
    type: "path",
    ...base,
    x: 0,
    y: 0,
    fill: p.fill ?? noneFill(),
    stroke: p.stroke ?? stroke("#161618", 2),
    closed: p.closed ?? false,
    ...p,
  };
}

export function makeText(
  p: Partial<Extract<VecObj, { type: "text" }>> & { x: number; y: number; text: string },
): Extract<VecObj, { type: "text" }> {
  return {
    id: p.id ?? uid(),
    name: p.name ?? "文字",
    type: "text",
    ...base,
    fill: p.fill ?? DEFAULT_FILL,
    stroke: p.stroke ?? noStroke(),
    fontFamily: p.fontFamily ?? "Instrument Sans",
    fontSize: p.fontSize ?? 24,
    fontWeight: p.fontWeight ?? 500,
    align: p.align ?? "left",
    width: p.width ?? 240,
    lineHeight: p.lineHeight ?? 1.2,
    letterSpacing: p.letterSpacing ?? 0,
    ...p,
  };
}

export function makeImage(
  p: Partial<ImageObj> & { x: number; y: number; width: number; height: number; assetId: string },
): ImageObj {
  return {
    id: p.id ?? uid(),
    name: p.name ?? "圖片",
    type: "image",
    ...base,
    fill: p.fill ?? noneFill(),
    stroke: p.stroke ?? noStroke(),
    corner: p.corner ?? 0,
    ...p,
  };
}

export function makeGroup(
  children: VecObj[],
  extra: Partial<Extract<VecObj, { type: "group" }>> = {},
): Extract<VecObj, { type: "group" }> {
  const b = children.length ? unionBounds(children.map(objWorldBounds)) : { x: 0, y: 0, width: 0, height: 0 };
  return {
    id: extra.id ?? uid(),
    name: extra.name ?? "群組",
    type: "group",
    ...base,
    fill: extra.fill ?? noneFill(),
    stroke: extra.stroke ?? noStroke(),
    x: extra.x ?? b.x,
    y: extra.y ?? b.y,
    width: extra.width ?? b.width,
    height: extra.height ?? b.height,
    children,
    ...extra,
  };
}

export function makeLayer(kind: Layer["kind"], name: string, objects: VecObj[] = []): Layer {
  return { id: uid(), name, visible: true, locked: false, opacity: 1, kind, objects };
}

export function createDoc(opts: {
  name: string;
  width: number;
  height: number;
  dpi: number;
  unit: Unit;
  background?: string;
  layers?: Layer[];
  withArtboard?: boolean;
}): FolioDoc {
  const now = Date.now();
  const bg = opts.background ?? "#f3f1ec";
  const board = makeArtboard(opts.name, opts.width, opts.height, { x: 0, y: 0 }, bg);
  const layers = opts.layers ?? [makeLayer("vector", "圖層 1")];
  const withBoard = opts.withArtboard !== false;
  return {
    id: uid(),
    name: opts.name,
    width: opts.width,
    height: opts.height,
    dpi: opts.dpi,
    unit: opts.unit,
    background: bg,
    layers: withBoard
      ? layers.map((l) => ({
          ...l,
          objects: l.objects.map((o) => ({ ...o, artboardId: o.artboardId ?? board.id })),
        }))
      : layers,
    artboards: withBoard ? [board] : undefined,
    tokens: defaultSystemTokens(),
    styles: defaultSystemStyles(),
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

export function createFromPreset(preset: SizePreset, name?: string): FolioDoc {
  const px = presetToPixels(preset);
  return createDoc({
    name: name ?? preset.label,
    width: px.width,
    height: px.height,
    dpi: preset.dpi,
    unit: preset.unit,
    background: "#f3f1ec",
  });
}

export function cloneDoc(doc: FolioDoc, name?: string): FolioDoc {
  const now = Date.now();
  const copy = structuredClone(doc) as FolioDoc;
  copy.id = uid();
  copy.name = name ?? `${doc.name} 副本`;
  copy.createdAt = now;
  copy.updatedAt = now;
  copy.openedAt = now;
  const idMap = new Map<string, string>();
  if (copy.artboards) {
    copy.artboards = copy.artboards.map((a) => {
      const nid = uid();
      idMap.set(a.id, nid);
      return { ...a, id: nid };
    });
  }
  copy.layers = copy.layers.map((l) => ({
    ...l,
    id: uid(),
    objects: l.objects.map((o) => ({
      ...o,
      id: uid(),
      artboardId: o.artboardId ? (idMap.get(o.artboardId) ?? o.artboardId) : o.artboardId,
    })),
    pixelsByBoard: l.pixelsByBoard
      ? Object.fromEntries(Object.entries(l.pixelsByBoard).map(([k, v]) => [idMap.get(k) ?? k, v]))
      : l.pixelsByBoard,
  }));
  if (copy.sources?.length) {
    const sourceMap = new Map<string, string>();
    copy.sources = copy.sources.map((s) => {
      const nid = uid();
      sourceMap.set(s.id, nid);
      return { ...s, id: nid };
    });
    if (copy.artboards) {
      copy.artboards = copy.artboards.map((a) => ({
        ...a,
        sourceId: a.sourceId ? (sourceMap.get(a.sourceId) ?? a.sourceId) : a.sourceId,
      }));
    }
  }
  if (copy.assets?.length) {
    const assetMap = new Map<string, string>();
    copy.assets = copy.assets.map((a) => {
      const nid = uid();
      assetMap.set(a.id, nid);
      return { ...a, id: nid };
    });
    copy.layers = copy.layers.map((l) => ({ ...l, objects: remapAssetIds(l.objects, assetMap) }));
    if (copy.components?.length) {
      copy.components = copy.components.map((c) => ({
        ...c,
        variants: c.variants.map((v) => ({ ...v, objects: remapAssetIds(v.objects, assetMap) })),
      }));
    }
  }
  return copy;
}

export function nextName(existing: string[], base: string): string {
  const set = new Set(existing);
  if (!set.has(base)) return base;
  let i = 2;
  while (set.has(`${base} ${i}`)) i++;
  return `${base} ${i}`;
}

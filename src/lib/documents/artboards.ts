import type { Artboard, ArtboardKind, FolioDoc, VecObj } from "@/lib/documents/types";
import { PRESET_GROUPS, SIZE_PRESETS, presetToPixels, type SizePreset } from "@/lib/documents/presets";
import { objCenter, translateObj, type Bounds } from "@/lib/editor/geometry";
import { uid } from "@/lib/utils";

export const ARTBOARD_KIND_LABEL: Record<ArtboardKind, string> = {
  phone: "手機",
  tablet: "平板",
  desktop: "桌面",
  social: "社群",
  print: "印刷",
  icon: "圖示",
  custom: "自訂",
};

export const ARTBOARD_PRESETS: SizePreset[] = SIZE_PRESETS.map((p) => {
  if (p.id === "sq") return { ...p, label: "Instagram 方形" };
  if (p.id === "story") return { ...p, label: "限時動態 9:16" };
  if (p.id === "portrait") return { ...p, label: "IG 貼文 4:5" };
  if (p.id === "a4-p") return { ...p, label: "A4 海報" };
  if (p.id === "icon") return { ...p, label: "App 圖示 1024" };
  return p;
});

export const ADD_BOARD_PRESETS: SizePreset[] = ARTBOARD_PRESETS.filter((p) => p.id !== "custom");

export const ADD_BOARD_GROUPS = PRESET_GROUPS.map((g) => ({
  ...g,
  presets: ADD_BOARD_PRESETS.filter((p) => g.ids.includes(p.id)),
})).filter((g) => g.presets.length);

export function inferArtboardKind(width: number, height: number, hint?: string): ArtboardKind {
  const n = (hint ?? "").toLowerCase();
  if (/phone|手機|iphone/.test(n)) return "phone";
  if (/tablet|平板|ipad/.test(n)) return "tablet";
  if (/desktop|桌面|web/.test(n)) return "desktop";
  if (/story|限動|ig 貼|instagram|社群/.test(n)) return "social";
  if (/a4|海報|名片|print/.test(n)) return "print";
  if (/icon|圖示/.test(n)) return "icon";
  if (width <= 430 && height >= 640) return "phone";
  if (width >= 700 && width <= 1100 && height >= 900 && width <= height) return "tablet";
  if (width >= 1200 && height >= 700 && width >= height) return "desktop";
  if (Math.abs(width - height) < 8 && width >= 800) return "social";
  if ((width === 1080 && (height === 1350 || height === 1920)) || (height === 1080 && width === 1920)) return "social";
  if (width >= 2000 && height >= 2000) return "print";
  return "custom";
}

export function isCompactArtboard(board: Pick<Artboard, "width" | "height" | "kind">) {
  if (board.kind === "phone" || board.kind === "tablet") return true;
  return board.width <= 768;
}

export function artboardSafeRect(f: Artboard): Bounds {
  const inset = Math.max(12, Math.round(Math.min(f.width, f.height) * 0.05));
  return { x: f.x + inset, y: f.y + inset, width: Math.max(1, f.width - inset * 2), height: Math.max(1, f.height - inset * 2) };
}

export function hasArtboards(doc: FolioDoc): boolean {
  return (doc.artboards?.length ?? 0) > 0;
}

export function framesOf(doc: FolioDoc): Artboard[] {
  if (doc.artboards?.length) return doc.artboards;
  return [
    {
      id: "__page__",
      name: "",
      x: 0,
      y: 0,
      width: doc.width,
      height: doc.height,
      background: doc.background,
    },
  ];
}

export function unionFrames(doc: FolioDoc): Bounds {
  const frames = framesOf(doc);
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const f of frames) {
    minX = Math.min(minX, f.x);
    minY = Math.min(minY, f.y);
    maxX = Math.max(maxX, f.x + f.width);
    maxY = Math.max(maxY, f.y + f.height);
  }
  if (!Number.isFinite(minX)) return { x: 0, y: 0, width: doc.width, height: doc.height };
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function pointInFrame(p: { x: number; y: number }, f: Artboard, pad = 0) {
  return p.x >= f.x - pad && p.y >= f.y - pad && p.x <= f.x + f.width + pad && p.y <= f.y + f.height + pad;
}

export function artboardAtPoint(doc: FolioDoc, p: { x: number; y: number }): Artboard | null {
  if (!hasArtboards(doc)) return null;
  const list = doc.artboards ?? [];
  for (let i = list.length - 1; i >= 0; i--) {
    const f = list[i]!;
    if (pointInFrame(p, f)) return f;
  }
  return null;
}

export function rehomeObject(obj: VecObj, doc: FolioDoc): VecObj {
  if (!hasArtboards(doc)) return { ...obj, artboardId: null };
  const c = objCenter(obj);
  const hit = artboardAtPoint(doc, c);
  return { ...obj, artboardId: hit?.id ?? null };
}

export function pixelKey(layerId: string, artboardId?: string | null) {
  return artboardId && artboardId !== "__page__" ? `${layerId}::${artboardId}` : layerId;
}

export function nextArtboardOrigin(doc: FolioDoc, width: number): { x: number; y: number } {
  if (!doc.artboards?.length) return { x: 0, y: 0 };
  let maxX = -Infinity;
  let y = doc.artboards[0]!.y;
  for (const a of doc.artboards) {
    if (a.x + a.width > maxX) {
      maxX = a.x + a.width;
      y = a.y;
    }
  }
  const gap = Math.max(80, Math.round(width * 0.08));
  return { x: maxX + gap, y };
}

export function makeArtboard(
  name: string,
  width: number,
  height: number,
  origin: { x: number; y: number },
  background = "#f3f1ec",
  extra?: { kind?: ArtboardKind; parentId?: string | null; id?: string },
): Artboard {
  const board: Artboard = {
    id: extra?.id ?? uid(),
    name,
    x: origin.x,
    y: origin.y,
    width,
    height,
    background,
  };
  const kind = extra?.kind ?? inferArtboardKind(width, height, name);
  if (kind !== "custom") board.kind = kind;
  else if (extra?.kind) board.kind = extra.kind;
  if (extra?.parentId) board.parentId = extra.parentId;
  return board;
}

export function artboardFromPreset(preset: SizePreset, origin: { x: number; y: number }, name?: string): Artboard {
  const px = presetToPixels(preset);
  return makeArtboard(name ?? preset.label, px.width, px.height, origin, "#f3f1ec", { kind: preset.kind });
}

export function migrateLegacyToArtboards(doc: FolioDoc): FolioDoc {
  if (hasArtboards(doc)) return doc;
  const first = makeArtboard(doc.name || "畫板 1", doc.width, doc.height, { x: 0, y: 0 }, doc.background);
  return {
    ...doc,
    artboards: [first],
    layers: doc.layers.map((l) => ({
      ...l,
      objects: l.objects.map((o) => ({ ...o, artboardId: first.id })),
    })),
  };
}

export function syncExtent(doc: FolioDoc): FolioDoc {
  if (!hasArtboards(doc)) return doc;
  const u = unionFrames(doc);
  const padR = 0;
  const padB = 0;
  return {
    ...doc,
    width: Math.max(1, Math.round(Math.max(u.x + u.width, u.width) + padR)),
    height: Math.max(1, Math.round(Math.max(u.y + u.height, u.height) + padB)),
  };
}

export function moveArtboardContents(doc: FolioDoc, id: string, dx: number, dy: number): FolioDoc {
  return {
    ...doc,
    artboards: (doc.artboards ?? []).map((a) => (a.id === id ? { ...a, x: a.x + dx, y: a.y + dy } : a)),
    layers: doc.layers.map((l) => ({
      ...l,
      objects: l.objects.map((o) => (o.artboardId === id ? translateObj(o, dx, dy) : o)),
    })),
  };
}

export function exportFrame(doc: FolioDoc, artboardId: string | null): Artboard {
  if (artboardId && hasArtboards(doc)) {
    const hit = doc.artboards?.find((a) => a.id === artboardId);
    if (hit) return hit;
  }
  if (hasArtboards(doc) && doc.artboards?.[0]) return doc.artboards[0];
  return {
    id: "__page__",
    name: doc.name,
    x: 0,
    y: 0,
    width: doc.width,
    height: doc.height,
    background: doc.background,
  };
}

export function labelHit(frame: Artboard, world: { x: number; y: number }, zoom: number): boolean {
  const h = 22 / zoom;
  const w = Math.max(frame.width, (frame.name.length + 1) * (7.2 / zoom));
  return world.x >= frame.x && world.x <= frame.x + w && world.y >= frame.y - h - 4 / zoom && world.y <= frame.y;
}
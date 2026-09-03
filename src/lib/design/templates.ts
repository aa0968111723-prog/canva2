import type { Artboard, ComponentDef, FolioDoc, TextStyle, VecObj } from "@/lib/documents/types";
import { makeArtboard, nextArtboardOrigin } from "@/lib/documents/artboards";
import { makeRect, makeText, nextName, solid, stroke } from "@/lib/documents/factory";
import { toLocalTree } from "@/lib/design/components";

export type TemplateId = "poster" | "social" | "hero" | "card" | "button" | "nav" | "info";

export const TEMPLATE_LIST: { id: TemplateId; name: string; hint: string }[] = [
  { id: "poster", name: "海報", hint: "1080×1350 · 新畫板" },
  { id: "social", name: "社群貼文", hint: "1080×1080 · 新畫板" },
  { id: "hero", name: "網站 Hero", hint: "1440×800 · 新畫板" },
  { id: "card", name: "卡片", hint: "可編輯元件" },
  { id: "button", name: "按鈕", hint: "可編輯元件" },
  { id: "nav", name: "導覽列", hint: "貼上目前畫板寬" },
  { id: "info", name: "資訊區塊", hint: "標題＋內文" },
];

export type TemplateBuild = {
  name: string;
  artboard?: { name: string; width: number; height: number; background: string };
  objects: VecObj[];
  styles?: TextStyle[];
  components?: ComponentDef[];
};

function ink() {
  return solid("#161618");
}
function paper() {
  return solid("#f3f1ec");
}
function steel() {
  return solid("#c5ccd6");
}

function text(
  name: string,
  x: number,
  y: number,
  value: string,
  opts: { size?: number; weight?: number; width?: number; color?: string; align?: "left" | "center" | "right"; key?: string } = {},
) {
  return makeText({
    name,
    x,
    y,
    text: value,
    width: opts.width ?? 400,
    fontSize: opts.size ?? 16,
    fontWeight: opts.weight ?? 500,
    align: opts.align ?? "left",
    fill: solid(opts.color ?? "#161618"),
    bindKey: opts.key,
    lineHeight: 1.2,
  });
}

export function buildTemplate(id: TemplateId, origin: { x: number; y: number }, boardW = 390): TemplateBuild {
  const ox = origin.x;
  const oy = origin.y;
  if (id === "poster") {
    const w = 1080;
    const h = 1350;
    return {
      name: "海報",
      artboard: { name: "海報", width: w, height: h, background: "#f3f1ec" },
      objects: [
        makeRect({ name: "底", x: ox, y: oy, width: w, height: h, fill: paper() }),
        makeRect({ name: "頂帶", x: ox, y: oy, width: w, height: 16, fill: ink() }),
        text("眉標", ox + 72, oy + 96, "FOLIO", { size: 18, weight: 600, width: 900, key: "kicker" }),
        text("標題", ox + 72, oy + 160, "給手上的\n品牌系統", { size: 72, weight: 600, width: 900, key: "title" }),
        text("內文", ox + 72, oy + 420, "可改的海報版型。顏色、字級與物件都在稿裡，不是一張圖。", { size: 22, width: 760, key: "body" }),
        makeRect({ name: "底帶", x: ox, y: oy + h - 180, width: w, height: 180, fill: ink() }),
        text("註腳", ox + 72, oy + h - 110, "folio · 設計系統", { size: 18, weight: 500, width: 900, color: "#f3f1ec", key: "foot" }),
      ],
    };
  }
  if (id === "social") {
    const w = 1080;
    const h = 1080;
    return {
      name: "社群貼文",
      artboard: { name: "社群", width: w, height: h, background: "#161618" },
      objects: [
        makeRect({ name: "底", x: ox, y: oy, width: w, height: h, fill: ink() }),
        makeRect({ name: "塊", x: ox + 72, y: oy + 72, width: w - 144, height: h - 144, corner: 24, fill: paper() }),
        text("眉標", ox + 120, oy + 140, "新訊", { size: 18, weight: 600, width: 800, key: "kicker" }),
        text("標題", ox + 120, oy + 220, "一句話的\n主視覺", { size: 64, weight: 600, width: 800, key: "title" }),
        text("內文", ox + 120, oy + 520, "正方形貼文版型，打開就能改字。", { size: 22, width: 760, key: "body" }),
      ],
    };
  }
  if (id === "hero") {
    const w = 1440;
    const h = 800;
    return {
      name: "網站 Hero",
      artboard: { name: "Hero", width: w, height: h, background: "#f3f1ec" },
      objects: [
        makeRect({ name: "底", x: ox, y: oy, width: w, height: h, fill: paper() }),
        makeRect({ name: "導覽", x: ox, y: oy, width: w, height: 72, fill: paper(), stroke: stroke("#c5ccd6", 1) }),
        text("標誌", ox + 48, oy + 22, "Folio", { size: 20, weight: 600, width: 200, key: "brand" }),
        text("連一", ox + w - 360, oy + 26, "作品", { size: 14, width: 80 }),
        text("連二", ox + w - 260, oy + 26, "方法", { size: 14, width: 80 }),
        text("連三", ox + w - 160, oy + 26, "聯絡", { size: 14, width: 80 }),
        text("標題", ox + 80, oy + 220, "把品牌系統\n做進畫布", { size: 64, weight: 600, width: 720, key: "title" }),
        text("內文", ox + 80, oy + 430, "Hero 是可編輯的向量稿，不是截圖。", { size: 20, width: 560, key: "body" }),
        makeRect({ name: "主按鈕", x: ox + 80, y: oy + 520, width: 168, height: 48, corner: 8, fill: ink() }),
        text("主按鈕字", ox + 80, oy + 532, "開始", { size: 16, weight: 600, width: 168, color: "#f3f1ec", align: "center", key: "cta" }),
        makeRect({ name: "側塊", x: ox + 880, y: oy + 160, width: 480, height: 480, corner: 16, fill: steel() }),
      ],
    };
  }
  if (id === "card") {
    const w = 360;
    const h = 220;
    const objects = [
      makeRect({ name: "卡片底", x: ox, y: oy, width: w, height: h, corner: 16, fill: paper(), stroke: stroke("#c5ccd6", 1), shadow: { dx: 0, dy: 8, blur: 24, color: "#161618", opacity: 0.18 } }),
      text("卡片眉標", ox + 24, oy + 24, "元件", { size: 12, weight: 600, width: 300, color: "#8a909a", key: "kicker" }),
      text("卡片標題", ox + 24, oy + 52, "可重用的卡片", { size: 22, weight: 600, width: 300, key: "title" }),
      text("卡片內文", ox + 24, oy + 96, "從選取建立元件後，插入的是實例，不是圖。", { size: 14, width: 312, key: "body" }),
    ];
    const local = toLocalTree(objects);
    return {
      name: "卡片",
      objects,
      components: [{ id: `comp-card-${Date.now().toString(36)}`, name: "卡片", variants: [{ id: "default", name: "預設", objects: local.objects }] }],
    };
  }
  if (id === "button") {
    const objects = [
      makeRect({ name: "按鈕底", x: ox, y: oy, width: 168, height: 44, corner: 8, fill: ink() }),
      text("按鈕字", ox, oy + 11, "主要動作", { size: 15, weight: 600, width: 168, color: "#f3f1ec", align: "center", key: "label" }),
    ];
    const local = toLocalTree(objects);
    return {
      name: "按鈕",
      objects,
      components: [{ id: `comp-btn-${Date.now().toString(36)}`, name: "按鈕", variants: [{ id: "default", name: "預設", objects: local.objects }] }],
    };
  }
  if (id === "nav") {
    const w = boardW;
    return {
      name: "導覽列",
      objects: [
        makeRect({ name: "導覽底", x: ox, y: oy, width: w, height: 56, fill: paper(), stroke: stroke("#c5ccd6", 1) }),
        text("品牌", ox + 16, oy + 16, "Folio", { size: 16, weight: 600, width: 120, key: "brand" }),
        text("項一", ox + w - 200, oy + 18, "概覽", { size: 13, width: 56 }),
        text("項二", ox + w - 136, oy + 18, "稿件", { size: 13, width: 56 }),
        text("項三", ox + w - 72, oy + 18, "發布", { size: 13, width: 56 }),
      ],
    };
  }
  const w = Math.min(420, boardW);
  return {
    name: "資訊區塊",
    objects: [
      makeRect({ name: "資訊底", x: ox, y: oy, width: w, height: 140, corner: 12, fill: paper() }),
      makeRect({ name: "色條", x: ox, y: oy, width: 8, height: 140, fill: ink() }),
      text("資訊標題", ox + 28, oy + 24, "重點說明", { size: 18, weight: 600, width: w - 48, key: "title" }),
      text("資訊內文", ox + 28, oy + 60, "這塊是真實物件，可以改字、改色、拆開。", { size: 14, width: w - 56, key: "body" }),
    ],
  };
}

export function templateOrigin(doc: FolioDoc, artboard?: Artboard | null, width = 390): { x: number; y: number } {
  if (artboard) return { x: artboard.x + 24, y: artboard.y + 24 };
  return nextArtboardOrigin(doc, width);
}

export { makeArtboard, nextName };

import { makeArtboard } from "@/lib/documents/artboards";
import { makeLayer, makeRect, makeText, solid } from "@/lib/documents/factory";
import type { FolioDoc } from "@/lib/documents/types";

const BRAND = "#1b3a2f";
const PAPER = "#f4efe6";
const INK = "#17241e";
const ACCENT = "#c4a574";

export const SDK_DEMO_ID = "demo";

export function sdkDemoDoc(): FolioDoc {
  const board = makeArtboard("開放日海報", 390, 844, { x: 0, y: 0 }, PAPER);
  const now = Date.now();
  return {
    id: SDK_DEMO_ID,
    name: "青田開放日",
    width: 390,
    height: 844,
    dpi: 72,
    unit: "px",
    background: PAPER,
    tokens: [
      { id: "brand", name: "品牌綠", kind: "color", value: BRAND },
      { id: "paper", name: "紙色", kind: "color", value: PAPER },
      { id: "ink", name: "墨色", kind: "color", value: INK },
      { id: "accent", name: "強調", kind: "color", value: ACCENT },
      { id: "radius", name: "圓角", kind: "radius", value: "4" },
      { id: "pad", name: "內距", kind: "spacing", value: "16" },
    ],
    layers: [
      makeLayer("vector", "構圖", [
        { ...makeRect({ id: "hero-bg", name: "頂欄", x: 0, y: 0, width: 390, height: 220, fill: solid(BRAND) }), artboardId: board.id },
          {
            ...makeText({
              id: "title",
              name: "標題",
              x: 24,
              y: 56,
              width: 342,
              text: "青田市集",
              fontSize: 40,
              fontWeight: 600,
              fill: solid(PAPER),
              bindKey: "title",
            }),
            artboardId: board.id,
          },
          {
            ...makeText({
              id: "subtitle",
              name: "副標",
              x: 24,
              y: 112,
              width: 342,
              text: "九月開放日 · 場次看板",
              fontSize: 15,
              fontWeight: 500,
              fill: solid("#d7c4a4"),
              bindKey: "subtitle",
            }),
            artboardId: board.id,
          },
          {
            ...makeRect({
              id: "poster",
              name: "主視覺",
              x: 24,
              y: 248,
              width: 342,
              height: 220,
              corner: 4,
              fill: solid("#c9b89a"),
            }),
            artboardId: board.id,
          },
          {
            ...makeText({
              id: "poster-caption",
              name: "主視覺說明",
              x: 36,
              y: 430,
              width: 318,
              text: "市集主視覺",
              fontSize: 13,
              fill: solid(INK),
              bindKey: "poster",
            }),
            artboardId: board.id,
          },
          {
            ...makeText({
              id: "body",
              name: "內文",
              x: 24,
              y: 500,
              width: 342,
              text: "14:00 海報檢視\n16:30 品牌色對稿\n19:00 閉幕短講",
              fontSize: 16,
              lineHeight: 1.5,
              fill: solid(INK),
              bindKey: "body",
            }),
            artboardId: board.id,
          },
          {
            ...makeRect({
              id: "cta",
              name: "報名按鈕",
              x: 24,
              y: 640,
              width: 220,
              height: 48,
              corner: 4,
              fill: solid(BRAND),
            }),
            artboardId: board.id,
          },
          {
            ...makeText({
              id: "cta-label",
              name: "報名按鈕",
              x: 24,
              y: 652,
              width: 220,
              text: "報名開放日",
              fontSize: 15,
              fontWeight: 600,
              align: "center",
              fill: solid(PAPER),
              bindKey: "cta",
            }),
            artboardId: board.id,
          },
      ]),
    ],
    artboards: [board],
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

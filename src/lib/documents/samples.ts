import { makeArtboard } from "@/lib/documents/artboards";
import {
  makeEllipse,
  makeLayer,
  makePath,
  makePolygon,
  makeRect,
  makeText,
  noneFill,
  solid,
  stroke,
} from "@/lib/documents/factory";
import type { Artboard, FolioDoc, VecObj } from "@/lib/documents/types";
import { makeExternalSource } from "@/lib/site/source";
import { mockSiteSnapshotDataUrl } from "@/lib/site/snapshot";
import { roundPx, unitToPx } from "@/lib/units";
import { uid } from "@/lib/utils";

const PAPER = "#f3f1ec";
const INK = "#161618";
const STEEL = "#c5ccd6";
const MUTED = "#8a909a";
const WARM = "#d9d2c5";

function onBoard(ab: Artboard, objects: VecObj[]): VecObj[] {
  return objects.map((o) => ({ ...o, artboardId: ab.id }));
}

function doc(
  name: string,
  w: number,
  h: number,
  background: string,
  objects: VecObj[],
  extra: VecObj[] = [],
  artboards?: Artboard[],
): FolioDoc {
  const now = Date.now();
  return {
    id: uid(),
    name,
    width: w,
    height: h,
    dpi: 72,
    unit: "px",
    background,
    layers: [
      makeLayer("vector", "構圖", objects),
      ...(extra.length ? [makeLayer("vector", "文字", extra)] : []),
    ],
    artboards,
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

export function sampleLogo(): FolioDoc {
  const logo = makeArtboard("標誌 1024", 1024, 1024, { x: 0, y: 0 }, "#121214");
  const cw = roundPx(unitToPx(90, "mm", 300));
  const ch = roundPx(unitToPx(54, "mm", 300));
  const card = makeArtboard("名片", cw, ch, { x: 1024 + 160, y: 0 }, PAPER);

  const objects: VecObj[] = [
    ...onBoard(logo, [
      makeEllipse({
        name: "外圈",
        x: 152,
        y: 152,
        width: 720,
        height: 720,
        fill: noneFill(),
        stroke: stroke(STEEL, 2),
      }),
      makeRect({ name: "底板", x: 292, y: 292, width: 440, height: 440, corner: 56, fill: solid("#1c1c22") }),
      makeRect({ name: "F 豎", x: 368, y: 360, width: 64, height: 292, fill: solid(PAPER) }),
      makeRect({ name: "F 上", x: 368, y: 360, width: 248, height: 56, fill: solid(PAPER) }),
      makeRect({ name: "F 中", x: 368, y: 492, width: 176, height: 44, fill: solid(MUTED) }),
      makeEllipse({ name: "點", x: 596, y: 604, width: 72, height: 72, fill: solid(STEEL) }),
    ]),
    ...onBoard(card, [
      makeRect({ name: "左欄", x: card.x, y: card.y, width: 220, height: card.height, fill: solid(INK) }),
      makeRect({
        name: "名片標",
        x: card.x + 52,
        y: card.y + 56,
        width: 116,
        height: 116,
        corner: 22,
        fill: solid(STEEL),
      }),
      makePolygon({
        name: "三角章",
        x: card.x + 78,
        y: card.y + 78,
        width: 64,
        height: 64,
        sides: 3,
        fill: solid(INK),
      }),
      makeRect({
        name: "底線",
        x: card.x + 268,
        y: card.y + card.height - 88,
        width: card.width - 320,
        height: 2,
        fill: solid(STEEL),
      }),
      makeEllipse({
        name: "小圓",
        x: card.x + card.width - 92,
        y: card.y + 48,
        width: 44,
        height: 44,
        fill: noneFill(),
        stroke: stroke(INK, 2),
      }),
    ]),
  ];
  const type: VecObj[] = [
    ...onBoard(logo, [
      makeText({
        name: "字標",
        x: 212,
        y: 880,
        width: 600,
        text: "FOLIO",
        fontSize: 42,
        fontWeight: 600,
        align: "center",
        letterSpacing: 10,
        fill: solid(PAPER),
      }),
      makeText({
        name: "編號",
        x: 212,
        y: 934,
        width: 600,
        text: "MARK  01",
        fontSize: 13,
        fontWeight: 500,
        align: "center",
        letterSpacing: 6,
        fill: solid(MUTED),
      }),
    ]),
    ...onBoard(card, [
      makeText({
        name: "姓名",
        x: card.x + 268,
        y: card.y + 72,
        width: 640,
        text: "FOLIO STUDIO",
        fontSize: 36,
        fontWeight: 600,
        letterSpacing: 2,
        fill: solid(INK),
      }),
      makeText({
        name: "職稱",
        x: card.x + 268,
        y: card.y + 128,
        width: 640,
        text: "圖形設計  /  識別系統",
        fontSize: 18,
        fontWeight: 400,
        fill: solid(MUTED),
      }),
      makeText({
        name: "聯絡",
        x: card.x + 268,
        y: card.y + card.height - 72,
        width: 640,
        text: "hello@folio  ·  90 × 54 mm",
        fontSize: 16,
        fontWeight: 500,
        letterSpacing: 1,
        fill: solid(INK),
      }),
    ]),
  ];
  return doc("標誌", card.x + card.width, Math.max(logo.height, card.height), PAPER, objects, type, [logo, card]);
}

export function samplePoster(): FolioDoc {
  const objects: VecObj[] = [
    makeRect({ name: "頂欄", x: 0, y: 0, width: 1080, height: 430, fill: solid(INK) }),
    makeRect({ name: "鋼帶", x: 0, y: 430, width: 1080, height: 12, fill: solid(STEEL) }),
    makeRect({ name: "直條", x: 72, y: 560, width: 28, height: 520, fill: solid(INK) }),
    makeEllipse({ name: "大圓", x: 620, y: 620, width: 380, height: 380, fill: noneFill(), stroke: stroke(INK, 3) }),
    makePolygon({ name: "三角", x: 700, y: 980, width: 220, height: 190, sides: 3, fill: solid(WARM) }),
    makeRect({ name: "底線", x: 72, y: 1264, width: 936, height: 2, fill: solid(INK) }),
  ];
  const type: VecObj[] = [
    makeText({
      name: "Folio",
      x: 72,
      y: 64,
      width: 400,
      text: "FOLIO",
      fontSize: 22,
      fontWeight: 500,
      letterSpacing: 8,
      fill: solid(STEEL),
    }),
    makeText({
      name: "主標",
      x: 72,
      y: 140,
      width: 920,
      text: "夜間紙張",
      fontSize: 92,
      fontWeight: 600,
      letterSpacing: -2,
      fill: solid(PAPER),
    }),
    makeText({
      name: "副標",
      x: 72,
      y: 260,
      width: 800,
      text: "幾何在頁面上休息。",
      fontSize: 28,
      fontWeight: 400,
      fill: solid(MUTED),
    }),
    makeText({
      name: "章節",
      x: 128,
      y: 572,
      width: 480,
      text: "STUDIO\nPOSTER\n01",
      fontSize: 44,
      fontWeight: 600,
      lineHeight: 1.15,
      fill: solid(INK),
    }),
    makeText({
      name: "說明",
      x: 128,
      y: 780,
      width: 420,
      text: "練習稿 · 直式 1080×1350\n向量圖層可直接改色與排字",
      fontSize: 18,
      fontWeight: 400,
      lineHeight: 1.45,
      fill: solid("#3a3a40"),
    }),
    makeText({
      name: "頁碼",
      x: 72,
      y: 1284,
      width: 400,
      text: "TAIPEI  /  FOLIO STUDIO",
      fontSize: 13,
      fontWeight: 500,
      letterSpacing: 3,
      fill: solid(INK),
    }),
  ];
  return doc("海報", 1080, 1350, PAPER, objects, type);
}

export function sampleIcons(): FolioDoc {
  const tiles = [
    { label: "鋼筆", path: "M 28 84 L 28 28 L 72 28 M 28 56 L 58 56" },
    { label: "矩形", path: "M 30 30 L 78 30 L 78 78 L 30 78 Z" },
    { label: "節點", path: "M 26 70 L 50 28 L 82 70" },
    { label: "圖層", path: "M 24 58 L 54 42 L 84 58 L 54 74 Z M 24 46 L 54 30 L 84 46" },
    { label: "文字", path: "M 30 30 L 78 30 M 54 30 L 54 78" },
    { label: "匯出", path: "M 32 70 L 32 78 L 76 78 L 76 70 M 54 28 L 54 64 M 40 44 L 54 28 L 68 44" },
  ];
  const pad = 72;
  const gap = 32;
  const cols = 3;
  const tile = (1024 - pad * 2 - gap * (cols - 1)) / cols;
  const objects: VecObj[] = [
    makeText({
      name: "標題",
      x: pad,
      y: 28,
      width: 880,
      text: "圖示組",
      fontSize: 22,
      fontWeight: 600,
      letterSpacing: 4,
      fill: solid(INK),
    }),
  ];
  tiles.forEach((t, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    const x = pad + col * (tile + gap);
    const y = 88 + row * (tile + gap + 28);
    objects.push(makeRect({ name: t.label + "底", x, y, width: tile, height: tile, corner: 28, fill: solid("#ece8e0") }));
    const scale = tile / 108;
    const cmds = t.path.trim().split(/\s+(?=[MLZ])/);
    const points: { x: number; y: number }[] = [];
    let closed = false;
    for (const cmd of cmds) {
      const [op, ...rest] = cmd.trim().split(/\s+/);
      if (op === "Z") {
        closed = true;
        continue;
      }
      const nums = rest.map(Number);
      for (let k = 0; k < nums.length; k += 2) {
        points.push({ x: x + 8 + nums[k]! * scale, y: y + 4 + nums[k + 1]! * scale });
      }
    }
    objects.push(
      makePath({
        name: t.label,
        points,
        closed,
        fill: noneFill(),
        stroke: stroke(INK, 5, { cap: "square", join: "miter" }),
      }),
    );
    objects.push(
      makeText({
        name: t.label + "名",
        x,
        y: y + tile + 8,
        width: tile,
        text: t.label,
        fontSize: 13,
        fontWeight: 500,
        align: "center",
        fill: solid("#3a3a40"),
      }),
    );
  });
  return doc("圖示組", 1024, 1024, PAPER, objects);
}

export function sampleMcpCard(): FolioDoc {
  const card = makeArtboard("通知卡", 720, 420, { x: 0, y: 0 }, "#121214");
  const objects: VecObj[] = onBoard(card, [
    makeRect({ name: "底", x: 0, y: 0, width: 720, height: 420, fill: solid("#121214") }),
    makeRect({ name: "左線", x: 0, y: 0, width: 8, height: 420, fill: solid(STEEL) }),
    makeText({
      name: "標籤",
      x: 40,
      y: 28,
      width: 400,
      text: "FOLIO  ·  MCP",
      fontSize: 13,
      fontWeight: 500,
      letterSpacing: 4,
      fill: solid(MUTED),
    }),
    makeRect({ name: "狀態底", x: 560, y: 28, width: 120, height: 28, corner: 14, fill: solid("#1c1c22") }),
    makeText({
      name: "狀態",
      x: 560,
      y: 32,
      width: 120,
      text: "待確認",
      fontSize: 12,
      fontWeight: 500,
      align: "center",
      fill: solid(STEEL),
      bindKey: "status",
    }),
    makeText({
      name: "標題",
      x: 40,
      y: 88,
      width: 640,
      text: "會議改期",
      fontSize: 44,
      fontWeight: 600,
      letterSpacing: -1,
      fill: solid(PAPER),
      bindKey: "title",
    }),
    makeText({
      name: "內文",
      x: 40,
      y: 160,
      width: 620,
      text: "改到週四 14:00，地點仍在三樓。",
      fontSize: 20,
      fontWeight: 400,
      lineHeight: 1.45,
      fill: solid("#b8b8c0"),
      bindKey: "body",
    }),
    makeRect({ name: "底欄", x: 0, y: 348, width: 720, height: 72, fill: solid("#1a1a1e") }),
    makeText({
      name: "來源",
      x: 40,
      y: 372,
      width: 400,
      text: "Spark 可呼叫此工具重繪",
      fontSize: 13,
      fontWeight: 400,
      fill: solid(MUTED),
    }),
    makeEllipse({ name: "點", x: 656, y: 372, width: 24, height: 24, fill: solid(STEEL) }),
  ]);
  return doc("MCP 卡片", 720, 420, "#121214", objects, [], [card]);
}

export function sampleEmbedSite(): FolioDoc {
  const site = makeArtboard("小站", 390, 520, { x: 0, y: 0 }, PAPER);
  const objects: VecObj[] = onBoard(site, [
    makeRect({ name: "頁", x: 0, y: 0, width: 390, height: 520, fill: solid(PAPER) }),
    makeRect({ name: "頂", x: 0, y: 0, width: 390, height: 8, fill: solid(INK) }),
    makeText({
      name: "品牌",
      x: 28,
      y: 36,
      width: 200,
      text: "FOLIO",
      fontSize: 11,
      fontWeight: 500,
      letterSpacing: 5,
      fill: solid(MUTED),
    }),
    makeEllipse({ name: "頭像", x: 28, y: 80, width: 72, height: 72, fill: solid(INK) }),
    makeRect({ name: "頭像標", x: 48, y: 102, width: 32, height: 28, fill: solid(PAPER) }),
    makeText({
      name: "姓名",
      x: 28,
      y: 172,
      width: 334,
      text: "柏能 陳",
      fontSize: 32,
      fontWeight: 600,
      letterSpacing: -0.5,
      fill: solid(INK),
      bindKey: "name",
    }),
    makeText({
      name: "職稱",
      x: 28,
      y: 216,
      width: 334,
      text: "圖形與介面",
      fontSize: 16,
      fontWeight: 400,
      fill: solid(MUTED),
      bindKey: "role",
    }),
    makeText({
      name: "說明",
      x: 28,
      y: 268,
      width: 334,
      text: "把畫板變成可內嵌的小站，或給 Spark 當 MCP 工具呼叫。",
      fontSize: 15,
      fontWeight: 400,
      lineHeight: 1.5,
      fill: solid("#3a3a40"),
    }),
    makeRect({ name: "鍵一", x: 28, y: 420, width: 160, height: 52, corner: 8, fill: solid(INK) }),
    makeText({
      name: "鍵一文",
      x: 28,
      y: 434,
      width: 160,
      text: "作品",
      fontSize: 15,
      fontWeight: 500,
      align: "center",
      fill: solid(PAPER),
    }),
    makeRect({ name: "鍵二", x: 202, y: 420, width: 160, height: 52, corner: 8, fill: noneFill(), stroke: stroke(INK, 1.5) }),
    makeText({
      name: "鍵二文",
      x: 202,
      y: 434,
      width: 160,
      text: "聯絡",
      fontSize: 15,
      fontWeight: 500,
      align: "center",
      fill: solid(INK),
    }),
  ]);
  return doc("內嵌小站", 390, 520, PAPER, objects, [], [site]);
}

export function sampleSiteStudio(): FolioDoc {
  const liveSrc = makeExternalSource({
    mode: "live",
    name: "青田 · Live",
    url: "/mock-site",
    viewport: "phone",
    notes: "Live iframe。跨來源時讀不到 DOM；若網站拒絕嵌入會說明原因。",
  });
  const snapImg = mockSiteSnapshotDataUrl(390, 844);
  const snapSrc = makeExternalSource({
    mode: "snapshot",
    name: "青田 · Snapshot",
    url: "/mock-site",
    viewport: "phone",
    snapshotImage: snapImg,
    notes: "測試截圖，不是跨來源擷取。可標註、框選、測量與配色。",
  });
  const coopSrc = makeExternalSource({
    mode: "cooperative",
    name: "青田 · Cooperative",
    url: "/mock-site",
    viewport: "phone",
    interactive: true,
    notes: "對方已安裝 Folio SDK，可交換節點與 token。",
  });
  const live = { ...makeArtboard("青田 · Live", 390, 844, { x: 0, y: 0 }, "#f4efe6"), sourceId: liveSrc.id, sourceUrl: "/mock-site" };
  const snap = {
    ...makeArtboard("青田 · Snapshot", 390, 844, { x: 390 + 80, y: 0 }, "#f4efe6"),
    sourceId: snapSrc.id,
    sourceUrl: "/mock-site",
  };
  const coop = {
    ...makeArtboard("青田 · Cooperative", 390, 844, { x: (390 + 80) * 2, y: 0 }, "#f4efe6"),
    sourceId: coopSrc.id,
    sourceUrl: "/mock-site",
  };
  const objects: VecObj[] = onBoard(snap, [
    makeRect({
      name: "標註 · 頂欄",
      x: snap.x + 12,
      y: snap.y + 12,
      width: 366,
      height: 148,
      corner: 4,
      fill: noneFill(),
      stroke: stroke("#c4a574", 2),
    }),
    makeText({
      name: "備註",
      x: snap.x + 20,
      y: snap.y + 172,
      width: 350,
      text: "Snapshot 標註：頂欄 366×148",
      fontSize: 13,
      fontWeight: 500,
      fill: solid("#1b3a2f"),
    }),
  ]);
  const now = Date.now();
  const pixel = makeLayer("pixel", "青田截圖");
  pixel.pixelsByBoard = { [snap.id]: snapImg };
  return {
    id: uid(),
    name: "青田市集工作區",
    width: coop.x + coop.width,
    height: 844,
    dpi: 72,
    unit: "px",
    background: PAPER,
    layers: [makeLayer("vector", "標註", objects), pixel],
    artboards: [live, snap, coop],
    sources: [liveSrc, snapSrc, coopSrc],
    tokens: [
      { id: "qing-brand", name: "青田 / brand", kind: "color", value: "#1b3a2f" },
      { id: "qing-accent", name: "青田 / accent", kind: "color", value: "#c4a574" },
    ],
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

export const SAMPLE_TEMPLATES: { key: string; title: string; caption: string; build: () => FolioDoc }[] = [
  { key: "logo", title: "標誌", caption: "畫板 · 1024 與名片", build: sampleLogo },
  { key: "mcp", title: "MCP 卡片", caption: "Spark 可呼叫 · 參數綁定", build: sampleMcpCard },
  { key: "embed", title: "內嵌小站", caption: "已發布設計輸出 · 390 寬", build: sampleEmbedSite },
  { key: "site", title: "青田市集", caption: "Live · Snapshot · Cooperative", build: sampleSiteStudio },
];

import type { Persona, StudioId, ToolGroup, ToolId } from "@/lib/documents/types";

export const TOOL_LABEL: Record<ToolId, string> = {
  move: "移動",
  node: "節點",
  pen: "鋼筆",
  pencil: "鉛筆",
  rect: "矩形",
  ellipse: "橢圓",
  polygon: "多邊形",
  star: "星形",
  line: "直線",
  text: "文字",
  gradient: "漸層",
  fill: "填色",
  brush: "筆刷",
  "pixel-pencil": "像素筆",
  eraser: "橡皮擦",
  marquee: "選取框",
  lasso: "套索",
  crop: "裁切",
  slice: "切片",
};

export const STUDIO_LABEL: Record<StudioId, string> = {
  layers: "圖層",
  color: "顏色",
  stroke: "筆畫",
  transform: "變形",
  navigator: "導覽",
  history: "歷史",
  system: "系統",
  audit: "檢查",
  mcp: "代理",
  assets: "素材",
};

export const VECTOR_GROUPS: ToolGroup[] = [
  { id: "select", tools: ["move", "node", "crop"] },
  { id: "draw", tools: ["pen", "pencil"] },
  { id: "shape", tools: ["rect", "ellipse", "polygon", "star", "line"] },
  { id: "type", tools: ["text"] },
  { id: "paint", tools: ["gradient", "fill"] },
];

export const PIXEL_GROUPS: ToolGroup[] = [
  { id: "select", tools: ["move", "marquee", "lasso"] },
  { id: "paint", tools: ["brush", "pixel-pencil", "eraser", "fill"] },
  { id: "crop", tools: ["crop"] },
];

export const EXPORT_GROUPS: ToolGroup[] = [
  { id: "select", tools: ["move", "slice"] },
];

export function groupsFor(persona: Persona): ToolGroup[] {
  if (persona === "pixel") return PIXEL_GROUPS;
  if (persona === "export") return EXPORT_GROUPS;
  return VECTOR_GROUPS;
}

export function toolsInPersona(persona: Persona): ToolId[] {
  return groupsFor(persona).flatMap((g) => g.tools);
}

export const OBJECT_TYPE_LABEL: Record<string, string> = {
  rect: "矩形",
  ellipse: "橢圓",
  line: "直線",
  path: "路徑",
  polygon: "多邊形",
  text: "文字",
  slice: "切片",
  group: "群組",
  image: "圖片",
};

export const FONT_CHOICES = [
  { id: "Instrument Sans", label: "Sans" },
  { id: "IBM Plex Mono", label: "Mono" },
];

export const SWATCHES = [
  "#161618",
  "#f3f1ec",
  "#c5ccd6",
  "#8a909a",
  "#3a3a40",
  "#1c1c22",
  "#d9d2c5",
  "#c45c5c",
];

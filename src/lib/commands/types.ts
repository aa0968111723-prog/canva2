import type { DesignToken, Fill, FolioDoc, Stroke, VecObj } from "@/lib/documents/types";

export const COMMAND_OPS = [
  "addObject",
  "updateObject",
  "deleteObjects",
  "moveObjects",
  "scaleObjects",
  "rotateObjects",
  "groupObjects",
  "ungroupObjects",
  "reorderLayer",
  "updateText",
  "updateColor",
  "updateToken",
  "createArtboard",
  "importSite",
  "publish",
] as const;

export type CommandOp = (typeof COMMAND_OPS)[number];

export const COMMAND_ALIASES: Record<string, CommandOp> = {
  add_object: "addObject",
  update_object: "updateObject",
  delete_objects: "deleteObjects",
  delete: "deleteObjects",
  move_objects: "moveObjects",
  scale_objects: "scaleObjects",
  rotate_objects: "rotateObjects",
  group_objects: "groupObjects",
  ungroup_objects: "ungroupObjects",
  reorder_layer: "reorderLayer",
  update_text: "updateText",
  update_color: "updateColor",
  update_token: "updateToken",
  create_artboard: "createArtboard",
  import_website: "importSite",
  import_site: "importSite",
};

export type CommandSource = "canvas" | "shortcut" | "agent" | "mcp";

export type ObjectPatch = {
  name?: string;
  visible?: boolean;
  locked?: boolean;
  opacity?: number;
  x?: number;
  y?: number;
  rotation?: number;
  fill?: Fill;
  stroke?: Stroke;
  artboardId?: string | null;
  width?: number;
  height?: number;
  corner?: number;
  text?: string;
  bindKey?: string | null;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  align?: "left" | "center" | "right";
  x2?: number;
  y2?: number;
};

export type AddObjectCommand = {
  op: "addObject";
  object: VecObj | Record<string, unknown>;
  layerId?: string;
  artboardId?: string | null;
};

export type UpdateObjectCommand = {
  op: "updateObject";
  id: string;
  patch: ObjectPatch;
};

export type DeleteObjectsCommand = {
  op: "deleteObjects";
  ids: string[];
};

export type MoveObjectsCommand = {
  op: "moveObjects";
  ids: string[];
  dx: number;
  dy: number;
};

export type ScaleObjectsCommand = {
  op: "scaleObjects";
  ids: string[];
  sx: number;
  sy?: number;
  origin?: "center" | "topLeft";
};

export type RotateObjectsCommand = {
  op: "rotateObjects";
  ids: string[];
  rotation: number;
  absolute?: boolean;
};

export type GroupObjectsCommand = {
  op: "groupObjects";
  ids: string[];
};

export type UngroupObjectsCommand = {
  op: "ungroupObjects";
  ids: string[];
};

export type ReorderLayerCommand = {
  op: "reorderLayer";
  layerId: string;
  dir: -1 | 1;
};

export type UpdateTextCommand = {
  op: "updateText";
  id?: string;
  ids?: string[];
  text?: string;
  bindKey?: string | null;
  fontSize?: number;
  fontWeight?: number;
  fontFamily?: string;
  align?: "left" | "center" | "right";
};

export type UpdateColorCommand = {
  op: "updateColor";
  ids: string[];
  target: "fill" | "stroke";
  color: string;
  opacity?: number;
};

export type UpdateTokenCommand = {
  op: "updateToken";
  token: DesignToken;
  replaceUsage?: boolean;
};

export type CreateArtboardCommand = {
  op: "createArtboard";
  name: string;
  width: number;
  height: number;
  background?: string;
  x?: number;
  y?: number;
};

export type ImportSiteCommand = {
  op: "importSite";
  url: string;
  html?: string;
  title?: string;
  themeColor?: string;
  headings?: string[];
  colors?: string[];
  description?: string;
};

export type PublishCommand = {
  op: "publish";
  name?: string;
};

export type FolioCommand =
  | AddObjectCommand
  | UpdateObjectCommand
  | DeleteObjectsCommand
  | MoveObjectsCommand
  | ScaleObjectsCommand
  | RotateObjectsCommand
  | GroupObjectsCommand
  | UngroupObjectsCommand
  | ReorderLayerCommand
  | UpdateTextCommand
  | UpdateColorCommand
  | UpdateTokenCommand
  | CreateArtboardCommand
  | ImportSiteCommand
  | PublishCommand;

export type CommandErrorCode = "invalid" | "not_found" | "no_doc" | "io" | "unsupported" | "locked";

export type CommandError = {
  code: CommandErrorCode;
  message: string;
};

export type CommandResult = {
  ok: boolean;
  op: CommandOp | string;
  label: string;
  before: string;
  after: string;
  affectedIds: string[];
  error?: CommandError;
  result?: Record<string, unknown>;
};

export type CommandApplyResult = CommandResult & {
  doc?: FolioDoc;
  selectIds?: string[];
};

export type ApplyContext = {
  activeLayerId?: string | null;
  selectedArtboardId?: string | null;
};

export type CommandRecord = {
  id: string;
  at: number;
  op: string;
  label: string;
  before: string;
  after: string;
  affectedIds: string[];
  ok: boolean;
  error?: string;
  source?: CommandSource;
};

export const COMMAND_LABEL: Record<CommandOp, string> = {
  addObject: "新增物件",
  updateObject: "更新物件",
  deleteObjects: "刪除",
  moveObjects: "移動",
  scaleObjects: "縮放",
  rotateObjects: "旋轉",
  groupObjects: "群組",
  ungroupObjects: "解組",
  reorderLayer: "排序圖層",
  updateText: "更新文字",
  updateColor: "更新顏色",
  updateToken: "更新設計 token",
  createArtboard: "新增畫板",
  importSite: "匯入網站",
  publish: "發布",
};

export const COMMAND_CATALOG: { op: CommandOp; description: string; fields: string }[] = [
  { op: "addObject", description: "在目前圖層新增一個向量物件。", fields: "object, layerId?, artboardId?" },
  { op: "updateObject", description: "依 ID 更新物件欄位。", fields: "id, patch" },
  { op: "deleteObjects", description: "刪除物件（含群組內）。", fields: "ids" },
  { op: "moveObjects", description: "平移物件。", fields: "ids, dx, dy" },
  { op: "scaleObjects", description: "縮放物件。", fields: "ids, sx, sy?, origin?" },
  { op: "rotateObjects", description: "旋轉物件（度）。", fields: "ids, rotation, absolute?" },
  { op: "groupObjects", description: "將兩個以上物件組成群組。", fields: "ids" },
  { op: "ungroupObjects", description: "解散群組。", fields: "ids" },
  { op: "reorderLayer", description: "上下移動圖層。", fields: "layerId, dir (-1|1)" },
  { op: "updateText", description: "改文字、參數鍵或字級。", fields: "id|ids, text?, bindKey?, fontSize?" },
  { op: "updateColor", description: "改填色或筆畫色。", fields: "ids, target, color, opacity?" },
  { op: "updateToken", description: "新增或更新設計 token，可同步替換同色物件。", fields: "token, replaceUsage?" },
  { op: "createArtboard", description: "新增畫板。", fields: "name, width, height, background?, x?, y?" },
  { op: "importSite", description: "從公開網址或 HTML 抽出視覺稿到新畫板。", fields: "url, html?" },
  { op: "publish", description: "發布為 MCP 與內嵌頁（需編輯器執行）。", fields: "name?" },
];

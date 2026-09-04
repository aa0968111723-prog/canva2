import type {
  ArtboardAdaptMode,
  ArtboardKind,
  Constraints,
  DesignToken,
  DropShadow,
  Fill,
  FolioAsset,
  FolioDoc,
  FrameStatus,
  ImageCrop,
  ImageFilter,
  ImageMask,
  SiteMode,
  SiteViewport,
  Stroke,
  TextListKind,
  TextStyle,
  VecObj,
} from "@/lib/documents/types";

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
  "applyToken",
  "createStyle",
  "applyStyle",
  "updateStyle",
  "createComponent",
  "instantiateComponent",
  "addVariant",
  "setVariant",
  "updateComponent",
  "detachInstance",
  "insertTemplate",
  "setConstraints",
  "ensureSystem",
  "batch",
  "proposeChanges",
  "createArtboard",
  "resizeArtboard",
  "adaptArtboard",
  "addImage",
  "replaceImage",
  "updateAsset",
  "deleteAsset",
  "importSite",
  "updateSite",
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
  apply_token: "applyToken",
  create_style: "createStyle",
  apply_style: "applyStyle",
  update_style: "updateStyle",
  create_component: "createComponent",
  instantiate_component: "instantiateComponent",
  add_variant: "addVariant",
  set_variant: "setVariant",
  update_component: "updateComponent",
  detach_instance: "detachInstance",
  unlink_instance: "detachInstance",
  insert_template: "insertTemplate",
  set_constraints: "setConstraints",
  ensure_system: "ensureSystem",
  propose_changes: "proposeChanges",
  create_artboard: "createArtboard",
  resize_artboard: "resizeArtboard",
  adapt_artboard: "adaptArtboard",
  create_size_variant: "adaptArtboard",
  add_image: "addImage",
  replace_image: "replaceImage",
  update_asset: "updateAsset",
  delete_asset: "deleteAsset",
  import_website: "importSite",
  import_site: "importSite",
  update_site: "updateSite",
  update_website: "updateSite",
};

export type CommandSource = "canvas" | "shortcut" | "agent" | "mcp" | "bridge";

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
  letterSpacing?: number;
  lineHeight?: number;
  x2?: number;
  y2?: number;
  fillTokenId?: string | null;
  strokeTokenId?: string | null;
  radiusTokenId?: string | null;
  shadowTokenId?: string | null;
  styleId?: string | null;
  constraints?: Constraints;
  shadow?: DropShadow | null;
  autoHeight?: boolean;
  paragraphSpacing?: number;
  list?: TextListKind;
  boxFill?: Fill | null;
  fontTokenId?: string | null;
  typeTokenId?: string | null;
  assetId?: string;
  crop?: ImageCrop | null;
  filters?: ImageFilter | null;
  mask?: ImageMask | null;
  svgFills?: Record<string, string> | null;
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
  letterSpacing?: number;
  lineHeight?: number;
  autoHeight?: boolean;
  height?: number;
  paragraphSpacing?: number;
  list?: TextListKind;
  boxFill?: Fill | null;
  fontTokenId?: string | null;
  typeTokenId?: string | null;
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

export type ApplyTokenCommand = {
  op: "applyToken";
  ids: string[];
  tokenId: string;
  target?: "fill" | "stroke" | "radius" | "shadow" | "font" | "type" | "auto";
};

export type CreateStyleCommand = {
  op: "createStyle";
  objectId: string;
  name?: string;
};

export type ApplyStyleCommand = {
  op: "applyStyle";
  ids: string[];
  styleId: string;
};

export type UpdateStyleCommand = {
  op: "updateStyle";
  style: TextStyle;
  replaceUsage?: boolean;
};

export type CreateComponentCommand = {
  op: "createComponent";
  ids: string[];
  name?: string;
};

export type InstantiateComponentCommand = {
  op: "instantiateComponent";
  componentId: string;
  variantId?: string;
  x?: number;
  y?: number;
  artboardId?: string | null;
};

export type AddVariantCommand = {
  op: "addVariant";
  componentId: string;
  ids: string[];
  name?: string;
};

export type SetVariantCommand = {
  op: "setVariant";
  ids: string[];
  variantId: string;
};

export type UpdateComponentCommand = {
  op: "updateComponent";
  componentId: string;
  name?: string;
  description?: string;
  thumbnail?: string;
  variantId?: string;
  variantName?: string;
  instanceId?: string;
  sync?: boolean;
};

export type DetachInstanceCommand = {
  op: "detachInstance";
  ids: string[];
};

export type InsertTemplateCommand = {
  op: "insertTemplate";
  template: "poster" | "social" | "hero" | "card" | "button" | "nav" | "info";
  artboardId?: string | null;
};

export type SetConstraintsCommand = {
  op: "setConstraints";
  ids: string[];
  constraints: Constraints;
};

export type EnsureSystemCommand = {
  op: "ensureSystem";
};

export type BatchCommand = {
  op: "batch";
  commands: FolioCommand[];
  label?: string;
};

export type ProposeChangesCommand = {
  op: "proposeChanges";
  title: string;
  summary?: string;
  commands: FolioCommand[];
};

export type CreateArtboardCommand = {
  op: "createArtboard";
  name: string;
  width: number;
  height: number;
  background?: string;
  x?: number;
  y?: number;
  kind?: ArtboardKind;
  parentId?: string | null;
};

export type ResizeArtboardCommand = {
  op: "resizeArtboard";
  id: string;
  width: number;
  height: number;
  mode: Exclude<ArtboardAdaptMode, "independent">;
  name?: string;
  kind?: ArtboardKind;
};

export type AdaptArtboardCommand = {
  op: "adaptArtboard";
  sourceId: string;
  width: number;
  height: number;
  mode: ArtboardAdaptMode;
  placement?: "in-place" | "copy";
  name?: string;
  kind?: ArtboardKind;
  background?: string;
};

export type AddImageCommand = {
  op: "addImage";
  asset: FolioAsset | Record<string, unknown>;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  name?: string;
  layerId?: string;
  artboardId?: string | null;
};

export type ReplaceImageCommand = {
  op: "replaceImage";
  id: string;
  asset: FolioAsset | Record<string, unknown>;
};

export type UpdateAssetCommand = {
  op: "updateAsset";
  id: string;
  patch: {
    name?: string;
    favorite?: boolean;
    preview?: string;
    original?: string | null;
    width?: number;
    height?: number;
    source?: FolioAsset["source"];
    sourceLabel?: string;
  };
};

export type DeleteAssetCommand = {
  op: "deleteAsset";
  id: string;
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
  mode?: SiteMode;
  viewport?: SiteViewport;
  width?: number;
  height?: number;
  background?: string;
  zoom?: number;
  interactive?: boolean;
  notes?: string;
  snapshotImage?: string;
  name?: string;
  frameStatus?: FrameStatus;
  reconstruct?: boolean;
};

export type UpdateSiteCommand = {
  op: "updateSite";
  sourceId: string;
  patch: {
    mode?: SiteMode;
    name?: string;
    viewport?: SiteViewport;
    width?: number;
    height?: number;
    background?: string;
    zoom?: number;
    interactive?: boolean;
    notes?: string;
    snapshotImage?: string | null;
    frameStatus?: FrameStatus;
    coopStatus?: "unknown" | "waiting" | "connected" | "denied" | "offline";
    coopSelectedId?: string | null;
  };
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
  | ApplyTokenCommand
  | CreateStyleCommand
  | ApplyStyleCommand
  | UpdateStyleCommand
  | CreateComponentCommand
  | InstantiateComponentCommand
  | AddVariantCommand
  | SetVariantCommand
  | UpdateComponentCommand
  | DetachInstanceCommand
  | InsertTemplateCommand
  | SetConstraintsCommand
  | EnsureSystemCommand
  | BatchCommand
  | ProposeChangesCommand
  | CreateArtboardCommand
  | ResizeArtboardCommand
  | AdaptArtboardCommand
  | AddImageCommand
  | ReplaceImageCommand
  | UpdateAssetCommand
  | DeleteAssetCommand
  | ImportSiteCommand
  | UpdateSiteCommand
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
  applyToken: "套用 token",
  createStyle: "建立文字樣式",
  applyStyle: "套用文字樣式",
  updateStyle: "更新文字樣式",
  createComponent: "建立元件",
  instantiateComponent: "插入元件",
  addVariant: "新增變體",
  setVariant: "切換變體",
  updateComponent: "更新元件",
  detachInstance: "解除元件連結",
  insertTemplate: "插入版型",
  setConstraints: "約束",
  ensureSystem: "加入系統 token",
  batch: "批次",
  proposeChanges: "建議變更",
  createArtboard: "新增畫板",
  resizeArtboard: "調整畫板尺寸",
  adaptArtboard: "切換畫板尺寸",
  addImage: "新增圖片",
  replaceImage: "替換圖片",
  updateAsset: "更新素材",
  deleteAsset: "刪除素材",
  importSite: "匯入網站",
  updateSite: "更新網站來源",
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
  { op: "updateToken", description: "新增或更新設計 token，可同步替換綁定與同色物件。", fields: "token, replaceUsage?" },
  { op: "applyToken", description: "把 token 套到物件（填色、筆畫、圓角、陰影、字體或字級）。", fields: "ids, tokenId, target?" },
  { op: "createStyle", description: "從文字物件建立可重用文字樣式。", fields: "objectId, name?" },
  { op: "applyStyle", description: "把文字樣式套到文字物件。", fields: "ids, styleId" },
  { op: "updateStyle", description: "更新文字樣式，可同步套回已綁定物件。", fields: "style, replaceUsage?" },
  { op: "createComponent", description: "從選取物件建立元件，畫布上的物件會變成主元件實例。", fields: "ids, name?" },
  { op: "instantiateComponent", description: "插入元件實例。", fields: "componentId, variantId?, x?, y?, artboardId?" },
  { op: "addVariant", description: "用目前選取新增元件變體。", fields: "componentId, ids, name?" },
  { op: "setVariant", description: "切換實例變體。", fields: "ids, variantId" },
  { op: "updateComponent", description: "重新命名、從實例寫回主元件，或同步所有實例。sync 為 true 時會改到每個連結實例。", fields: "componentId, name?, instanceId?, variantId?, sync?" },
  { op: "detachInstance", description: "解除實例與主元件的連結，物件仍可編輯。", fields: "ids" },
  { op: "insertTemplate", description: "插入可編輯版型（海報、社群、Hero、卡片、按鈕、導覽、資訊）。", fields: "template, artboardId?" },
  { op: "setConstraints", description: "設定物件相對畫板的約束。", fields: "ids, constraints" },
  { op: "ensureSystem", description: "補上缺少的系統 token 與文字樣式，不覆蓋既有值。", fields: "" },
  { op: "batch", description: "依序套用多條指令，失敗則整批不寫入。", fields: "commands, label?" },
  { op: "proposeChanges", description: "提出可預覽的設計變更，需使用者確認才寫入。", fields: "title, summary?, commands" },
  { op: "createArtboard", description: "新增空白畫板。", fields: "name, width, height, background?, x?, y?, kind?" },
  { op: "resizeArtboard", description: "就地調整畫板尺寸。mode：fixed 固定、scale 等比縮放、reflow 依約束重排。不會另開畫板。", fields: "id, width, height, mode, name?, kind?" },
  { op: "adaptArtboard", description: "從現有畫板做出另一個尺寸（手機／平板／桌面／社群／印刷）。mode：fixed、scale、reflow、independent。independent 一定另開畫板。代理呼叫會先變成可預覽建議。", fields: "sourceId, width, height, mode, placement?, name?, kind?" },
  { op: "addImage", description: "把已壓縮的圖片或 SVG 加到目前畫板。請傳 asset（preview 為 data URL），不要傳網址。會維持原始比例。", fields: "asset, x?, y?, width?, height?, name?" },
  { op: "replaceImage", description: "替換圖片物件的素材，保留位置、旋轉與圓角，重設裁切並依新圖比例適配。", fields: "id, asset" },
  { op: "updateAsset", description: "更新素材名稱、收藏或去背後的像素。", fields: "id, patch" },
  { op: "deleteAsset", description: "從文件、畫布與元件刪除素材。無法還原，也不會留在歷史紀錄。", fields: "id" },
  { op: "importSite", description: "匯入外部自架網站為文件中的 external source，並連到新畫板。三種模式：live（iframe）、snapshot（截圖）、cooperative（SDK）。不會儲存網址中的帳密或敏感參數。", fields: "url, mode?, viewport?, snapshotImage?, notes?" },
  { op: "updateSite", description: "更新已匯入網站來源的模式、viewport、備註或截圖。", fields: "sourceId, patch" },
  { op: "publish", description: "發布為 MCP 與內嵌頁（需編輯器執行）。", fields: "name?" },
];

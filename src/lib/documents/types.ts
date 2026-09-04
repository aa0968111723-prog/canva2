import type { Unit } from "@/lib/units";

export type Persona = "vector" | "pixel" | "export";

export type ToolId =
  | "move"
  | "node"
  | "pen"
  | "pencil"
  | "rect"
  | "ellipse"
  | "polygon"
  | "star"
  | "line"
  | "text"
  | "gradient"
  | "fill"
  | "brush"
  | "pixel-pencil"
  | "eraser"
  | "marquee"
  | "lasso"
  | "crop"
  | "slice";

export type StudioId = "layers" | "color" | "stroke" | "transform" | "navigator" | "history" | "system" | "audit" | "mcp" | "assets";

export type Fill =
  | { kind: "none" }
  | { kind: "solid"; color: string; opacity: number }
  | { kind: "linear"; angle: number; stops: { offset: number; color: string; opacity: number }[] }
  | { kind: "radial"; stops: { offset: number; color: string; opacity: number }[] };

export type Stroke = {
  color: string;
  width: number;
  opacity: number;
  cap: "round" | "butt" | "square";
  join: "round" | "miter" | "bevel";
  dash: number[];
  align: "center" | "inside" | "outside";
};

export type PathPoint = { x: number; y: number; hIn?: { x: number; y: number }; hOut?: { x: number; y: number } };

export type SiteMode = "live" | "snapshot" | "cooperative";
export type SiteViewport = "desktop" | "tablet" | "phone" | "custom";
export type FrameBlockReason = "ok" | "xfo" | "csp" | "timeout" | "offline" | "mixed" | "refused" | "http" | "unknown";
export type CoopStatus = "unknown" | "waiting" | "connected" | "denied" | "offline";

export type FrameStatus = {
  state: FrameBlockReason;
  reason: string;
  httpStatus?: number;
  xFrameOptions?: string;
  csp?: string;
  probedAt: number;
};

export type CoopNode = {
  id: string;
  name: string;
  role?: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
};

export type CoopToken = {
  name: string;
  value: string;
  kind?: "color" | "font" | "spacing" | "radius" | "shadow" | "type";
};

export type ExternalSource = {
  id: string;
  kind: "website";
  mode: SiteMode;
  name: string;
  origin: string;
  url: string;
  viewport: SiteViewport;
  width: number;
  height: number;
  background: string;
  zoom: number;
  interactive: boolean;
  notes: string;
  snapshotImage?: string;
  palette?: string[];
  frameStatus?: FrameStatus;
  coopStatus?: CoopStatus;
  coopNodes?: CoopNode[];
  coopTokens?: CoopToken[];
  coopSelectedId?: string | null;
  coopCapabilities?: string[];
  createdAt: number;
  updatedAt: number;
};

export type ArtboardKind = "phone" | "tablet" | "desktop" | "social" | "print" | "icon" | "custom";
export type ArtboardAdaptMode = "fixed" | "scale" | "reflow" | "independent";

export type Artboard = {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  background: string;
  sourceUrl?: string;
  sourceId?: string;
  kind?: ArtboardKind;
  parentId?: string | null;
};

export type TokenKind = "color" | "font" | "spacing" | "radius" | "shadow" | "type";

export type DesignToken = {
  id: string;
  name: string;
  kind: TokenKind;
  value: string;
};

export type TextListKind = "none" | "bullet" | "number";

export type TextStyle = {
  id: string;
  name: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  align?: "left" | "center" | "right";
  color?: string;
  fillTokenId?: string;
  paragraphSpacing?: number;
  list?: TextListKind;
};

export type ComponentVariant = {
  id: string;
  name: string;
  objects: VecObj[];
  thumbnail?: string;
};

export type ComponentDef = {
  id: string;
  name: string;
  variants: ComponentVariant[];
  thumbnail?: string;
  description?: string;
  updatedAt?: number;
};

export type DropShadow = {
  dx: number;
  dy: number;
  blur: number;
  color: string;
  opacity: number;
};

export type Constraints = {
  horizontal: "left" | "right" | "left-right" | "center" | "scale";
  vertical: "top" | "bottom" | "top-bottom" | "center" | "scale";
};

type ObjBase = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  x: number;
  y: number;
  rotation: number;
  fill: Fill;
  stroke: Stroke;
  artboardId?: string | null;
  fillTokenId?: string;
  strokeTokenId?: string;
  radiusTokenId?: string;
  shadowTokenId?: string;
  styleId?: string;
  componentId?: string;
  variantId?: string;
  componentRole?: "main" | "instance";
  constraints?: Constraints;
  shadow?: DropShadow | null;
};

export type RectObj = ObjBase & { type: "rect"; width: number; height: number; corner: number };
export type EllipseObj = ObjBase & { type: "ellipse"; width: number; height: number };
export type LineObj = ObjBase & { type: "line"; x2: number; y2: number };
export type PathObj = ObjBase & { type: "path"; closed: boolean; points: PathPoint[] };
export type PolygonObj = ObjBase & {
  type: "polygon";
  width: number;
  height: number;
  sides: number;
  star: boolean;
  inner: number;
};
export type TextObj = ObjBase & {
  type: "text";
  text: string;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  align: "left" | "center" | "right";
  width: number;
  lineHeight: number;
  letterSpacing: number;
  bindKey?: string;
  autoHeight?: boolean;
  height?: number;
  paragraphSpacing?: number;
  list?: TextListKind;
  boxFill?: Fill;
  fontTokenId?: string;
  typeTokenId?: string;
};
export type ImageCrop = { x: number; y: number; width: number; height: number };
export type ImageMask = "none" | "rect" | "circle";
export type ImageFilter = {
  brightness: number;
  contrast: number;
  saturate: number;
  blur: number;
};
export type AssetKind = "raster" | "svg" | "icon";
export type AssetSourceKind = "upload" | "drop" | "paste" | "icon" | "cutout" | "library";

export type FolioAsset = {
  id: string;
  name: string;
  kind: AssetKind;
  mime: string;
  width: number;
  height: number;
  preview: string;
  original?: string;
  source: AssetSourceKind;
  sourceLabel?: string;
  favorite?: boolean;
  createdAt: number;
};

export type SliceObj = ObjBase & { type: "slice"; width: number; height: number };
export type GroupObj = ObjBase & { type: "group"; width: number; height: number; children: VecObj[] };
export type ImageObj = ObjBase & {
  type: "image";
  width: number;
  height: number;
  assetId: string;
  corner: number;
  crop?: ImageCrop;
  filters?: ImageFilter;
  mask?: ImageMask;
  svgFills?: Record<string, string>;
};

export type VecObj =
  | RectObj
  | EllipseObj
  | LineObj
  | PathObj
  | PolygonObj
  | TextObj
  | SliceObj
  | GroupObj
  | ImageObj;

export type Layer = {
  id: string;
  name: string;
  visible: boolean;
  locked: boolean;
  opacity: number;
  kind: "vector" | "pixel";
  objects: VecObj[];
  pixels?: string;
  pixelsByBoard?: Record<string, string>;
};

export type FolioDoc = {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  unit: Unit;
  background: string;
  layers: Layer[];
  artboards?: Artboard[];
  tokens?: DesignToken[];
  styles?: TextStyle[];
  components?: ComponentDef[];
  sources?: ExternalSource[];
  assets?: FolioAsset[];
  createdAt: number;
  updatedAt: number;
  openedAt: number;
};

export type DocMeta = {
  id: string;
  name: string;
  width: number;
  height: number;
  dpi: number;
  unit: Unit;
  background: string;
  createdAt: number;
  updatedAt: number;
  openedAt: number;
  thumbnail: string | null;
  boards?: number;
};

export type ToolGroup = { id: string; tools: ToolId[] };

export const DEFAULT_STROKE: Stroke = {
  color: "#161618",
  width: 0,
  opacity: 1,
  cap: "round",
  join: "round",
  dash: [],
  align: "center",
};

export const DEFAULT_FILL: Fill = { kind: "solid", color: "#161618", opacity: 1 };

export const PASTEBOARD = "#323236";

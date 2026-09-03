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

export type StudioId = "layers" | "color" | "stroke" | "transform" | "navigator" | "history";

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

export type Artboard = {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  height: number;
  background: string;
  sourceUrl?: string;
};

export type DesignToken = {
  id: string;
  name: string;
  kind: "color" | "font" | "spacing";
  value: string;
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
};
export type SliceObj = ObjBase & { type: "slice"; width: number; height: number };
export type GroupObj = ObjBase & { type: "group"; width: number; height: number; children: VecObj[] };

export type VecObj =
  | RectObj
  | EllipseObj
  | LineObj
  | PathObj
  | PolygonObj
  | TextObj
  | SliceObj
  | GroupObj;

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

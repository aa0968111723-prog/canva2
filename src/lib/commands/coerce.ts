import {
  makeEllipse,
  makeGroup,
  makeImage,
  makePath,
  makePolygon,
  makeRect,
  makeText,
  noneFill,
  noStroke,
  solid,
} from "@/lib/documents/factory";
import { maskOf, normalizeCrop, normalizeFilters } from "@/lib/design/assets";
import { DEFAULT_FILL, DEFAULT_STROKE, type Fill, type Stroke, type VecObj } from "@/lib/documents/types";
import { uid } from "@/lib/utils";

function asFill(raw: unknown, fallback: Fill): Fill {
  if (!raw || typeof raw !== "object") return fallback;
  const f = raw as Record<string, unknown>;
  if (f.kind === "none") return { kind: "none" };
  if (f.kind === "solid" && typeof f.color === "string") {
    return { kind: "solid", color: f.color, opacity: typeof f.opacity === "number" ? f.opacity : 1 };
  }
  return fallback;
}

function asStroke(raw: unknown, fallback: Stroke): Stroke {
  if (!raw || typeof raw !== "object") return fallback;
  const s = raw as Record<string, unknown>;
  return {
    ...fallback,
    color: typeof s.color === "string" ? s.color : fallback.color,
    width: typeof s.width === "number" ? s.width : fallback.width,
    opacity: typeof s.opacity === "number" ? s.opacity : fallback.opacity,
  };
}

function num(v: unknown, fallback = 0) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : fallback;
}

export function coerceVecObj(raw: unknown): VecObj | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const type = o.type;
  const x = num(o.x);
  const y = num(o.y);
  const id = typeof o.id === "string" && o.id ? o.id : uid();
  const name = typeof o.name === "string" && o.name ? o.name : undefined;
  const artboardId = o.artboardId === null || typeof o.artboardId === "string" ? (o.artboardId as string | null) : undefined;
  const rotation = num(o.rotation);
  const opacity = o.opacity == null ? 1 : num(o.opacity, 1);
  const visible = o.visible !== false;
  const locked = o.locked === true;
  const extra = { id, name, artboardId, rotation, opacity, visible, locked };

  if (type === "rect") {
    const width = Math.max(1, num(o.width, 100));
    const height = Math.max(1, num(o.height, 80));
    return makeRect({
      ...extra,
      x,
      y,
      width,
      height,
      corner: Math.max(0, num(o.corner)),
      fill: asFill(o.fill, DEFAULT_FILL),
      stroke: asStroke(o.stroke, noStroke()),
    });
  }
  if (type === "ellipse") {
    return makeEllipse({
      ...extra,
      x,
      y,
      width: Math.max(1, num(o.width, 100)),
      height: Math.max(1, num(o.height, 100)),
      fill: asFill(o.fill, DEFAULT_FILL),
      stroke: asStroke(o.stroke, noStroke()),
    });
  }
  if (type === "polygon") {
    return makePolygon({
      ...extra,
      x,
      y,
      width: Math.max(1, num(o.width, 100)),
      height: Math.max(1, num(o.height, 100)),
      sides: Math.max(3, Math.round(num(o.sides, 5))),
      star: o.star === true,
      inner: num(o.inner, 0.48),
      fill: asFill(o.fill, DEFAULT_FILL),
      stroke: asStroke(o.stroke, noStroke()),
    });
  }
  if (type === "text") {
    const text = typeof o.text === "string" ? o.text : "";
    return makeText({
      ...extra,
      x,
      y,
      text,
      width: Math.max(8, num(o.width, 240)),
      fontSize: Math.max(8, num(o.fontSize, 24)),
      fontWeight: num(o.fontWeight, 500),
      fontFamily: typeof o.fontFamily === "string" ? o.fontFamily : "Instrument Sans",
      align: o.align === "center" || o.align === "right" || o.align === "left" ? o.align : "left",
      bindKey: typeof o.bindKey === "string" ? o.bindKey : undefined,
      letterSpacing: num(o.letterSpacing, 0),
      lineHeight: num(o.lineHeight, 1.2),
      autoHeight: o.autoHeight === false ? false : o.autoHeight === true ? true : undefined,
      height: o.height == null ? undefined : Math.max(1, num(o.height, 0)),
      paragraphSpacing: o.paragraphSpacing == null ? undefined : Math.max(0, num(o.paragraphSpacing, 0)),
      list: o.list === "bullet" || o.list === "number" ? o.list : undefined,
      boxFill: o.boxFill ? asFill(o.boxFill, { kind: "none" }) : undefined,
      fontTokenId: typeof o.fontTokenId === "string" ? o.fontTokenId : undefined,
      typeTokenId: typeof o.typeTokenId === "string" ? o.typeTokenId : undefined,
      fill: asFill(o.fill, solid("#161618")),
      stroke: asStroke(o.stroke, noStroke()),
    });
  }
  if (type === "line") {
    return {
      type: "line",
      id,
      name: name ?? "直線",
      visible,
      locked,
      opacity,
      x,
      y,
      x2: num(o.x2, x + 80),
      y2: num(o.y2, y),
      rotation,
      fill: noneFill(),
      stroke: asStroke(o.stroke, { ...DEFAULT_STROKE, width: 2 }),
      artboardId: artboardId ?? null,
    };
  }
  if (type === "path") {
    const points = Array.isArray(o.points)
      ? o.points
          .map((p) => {
            if (!p || typeof p !== "object") return null;
            const pt = p as { x?: unknown; y?: unknown };
            return { x: num(pt.x), y: num(pt.y) };
          })
          .filter((p): p is { x: number; y: number } => !!p)
      : [];
    if (!points.length) return null;
    return makePath({
      ...extra,
      points,
      closed: o.closed === true,
      fill: asFill(o.fill, noneFill()),
      stroke: asStroke(o.stroke, { ...DEFAULT_STROKE, width: 2 }),
    });
  }
  if (type === "group") {
    const children = Array.isArray(o.children)
      ? o.children.map(coerceVecObj).filter((c): c is VecObj => !!c)
      : [];
    return makeGroup(children, {
      ...extra,
      x,
      y,
      width: Math.max(1, num(o.width, 1)),
      height: Math.max(1, num(o.height, 1)),
    });
  }
  if (type === "slice") {
    return {
      type: "slice",
      id,
      name: name ?? "切片",
      visible,
      locked,
      opacity,
      x,
      y,
      rotation,
      fill: noneFill(),
      stroke: asStroke(o.stroke, { ...DEFAULT_STROKE, width: 1, color: "#c5ccd6" }),
      width: Math.max(1, num(o.width, 100)),
      height: Math.max(1, num(o.height, 80)),
      artboardId: artboardId ?? null,
    };
  }
  if (type === "image") {
    const assetId = typeof o.assetId === "string" ? o.assetId : "";
    if (!assetId) return null;
    const cropRaw = o.crop && typeof o.crop === "object" ? (o.crop as Record<string, unknown>) : null;
    const crop = cropRaw ? normalizeCrop({ x: num(cropRaw.x), y: num(cropRaw.y), width: num(cropRaw.width, 1), height: num(cropRaw.height, 1) }) : undefined;
    const filters = o.filters && typeof o.filters === "object" ? normalizeFilters(o.filters as { brightness?: number; contrast?: number; saturate?: number; blur?: number }) : undefined;
    const svgFills =
      o.svgFills && typeof o.svgFills === "object"
        ? Object.fromEntries(Object.entries(o.svgFills as Record<string, unknown>).filter((e): e is [string, string] => typeof e[1] === "string"))
        : undefined;
    return makeImage({
      ...extra,
      x,
      y,
      width: Math.max(1, num(o.width, 100)),
      height: Math.max(1, num(o.height, 80)),
      assetId,
      corner: Math.max(0, num(o.corner)),
      crop,
      filters,
      mask: o.mask ? maskOf(o.mask) : undefined,
      svgFills,
      fill: asFill(o.fill, noneFill()),
      stroke: asStroke(o.stroke, noStroke()),
    });
  }
  return null;
}

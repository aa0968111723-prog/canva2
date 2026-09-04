import type { FolioDoc, VecObj } from "@/lib/documents/types";
import { exportFrame } from "@/lib/documents/artboards";
import { findAsset, filtersAreDefault, normalizeCrop, recolorSvg, svgDataUrl } from "@/lib/design/assets";
import { objBounds, vertsFor } from "@/lib/editor/geometry";
import { layoutTextObj } from "@/lib/editor/text-layout";

export function svgEsc(s: string) {
  return s
    .replace(/&/g, "\u0026amp;")
    .replace(/</g, "\u0026lt;")
    .replace(/>/g, "\u0026gt;")
    .replace(/"/g, "\u0026quot;");
}

export function applyBindings(doc: FolioDoc, vars: Record<string, string>): FolioDoc {
  if (!vars || !Object.keys(vars).length) return doc;
  return {
    ...doc,
    layers: doc.layers.map((l) => ({
      ...l,
      objects: l.objects.map((o) => {
        if (o.type !== "text" || !o.bindKey) return o;
        const next = vars[o.bindKey];
        return next == null ? o : { ...o, text: next };
      }),
    })),
  };
}

export function collectBindings(doc: FolioDoc): { key: string; sample: string; artboardId: string | null }[] {
  const seen = new Map<string, { key: string; sample: string; artboardId: string | null }>();
  for (const l of doc.layers) {
    for (const o of l.objects) {
      if (o.type !== "text" || !o.bindKey || seen.has(o.bindKey)) continue;
      seen.set(o.bindKey, { key: o.bindKey, sample: o.text, artboardId: o.artboardId ?? null });
    }
  }
  return [...seen.values()];
}

function fillPaint(obj: VecObj, defs: string[]): { fill: string; fillOpacity: number } {
  const fill = obj.fill;
  if (fill.kind === "none") return { fill: "none", fillOpacity: obj.opacity };
  if (fill.kind === "solid") return { fill: fill.color, fillOpacity: fill.opacity * obj.opacity };
  const id = `g-${obj.id}`;
  const stops = fill.stops
    .map((s) => `<stop offset="${s.offset}" stop-color="${s.color}" stop-opacity="${s.opacity}"/>`)
    .join("");
  if (fill.kind === "linear") {
    defs.push(`<linearGradient id="${id}" gradientUnits="objectBoundingBox" x1="0" y1="0.5" x2="1" y2="0.5" gradientTransform="rotate(${fill.angle} 0.5 0.5)">${stops}</linearGradient>`);
  } else {
    defs.push(`<radialGradient id="${id}">${stops}</radialGradient>`);
  }
  return { fill: `url(#${id})`, fillOpacity: obj.opacity };
}

function shadowFilter(obj: VecObj, defs: string[]): string {
  if (!obj.shadow || obj.shadow.opacity <= 0) return "";
  const id = `s-${obj.id}`;
  const s = obj.shadow;
  defs.push(
    `<filter id="${id}" x="-40%" y="-40%" width="180%" height="180%"><feDropShadow dx="${s.dx}" dy="${s.dy}" stdDeviation="${Math.max(0, s.blur / 2)}" flood-color="${s.color}" flood-opacity="${s.opacity}"/></filter>`,
  );
  return ` filter="url(#${id})"`;
}

function rotAttr(obj: VecObj, ox: number, oy: number) {
  if (!obj.rotation) return "";
  const b = objBounds(obj);
  return ` transform="rotate(${obj.rotation} ${b.x - ox + b.width / 2} ${b.y - oy + b.height / 2})"`;
}

function objToSvg(obj: VecObj, ox: number, oy: number, defs: string[], doc?: FolioDoc): string {
  if (!obj.visible || obj.type === "slice") return "";
  const paint = fillPaint(obj, defs);
  const sw = obj.stroke.width;
  const stroke = sw > 0 ? obj.stroke.color : "none";
  const so = obj.stroke.opacity * obj.opacity;
  const rot = rotAttr(obj, ox, oy);
  const sh = shadowFilter(obj, defs);
  const common = `fill="${paint.fill}" fill-opacity="${paint.fillOpacity}" stroke="${stroke}" stroke-width="${sw}" stroke-opacity="${so}"${sh}`;
  if (obj.type === "group") {
    const inner = obj.children.map((c) => objToSvg(c, ox, oy, defs, doc)).join("");
    return `<g opacity="${obj.opacity}"${rot}>${inner}</g>`;
  }
  if (obj.type === "image") {
    const asset = doc ? findAsset(doc, obj.assetId) : null;
    if (!asset) return "";
    const href =
      (asset.kind === "svg" || asset.kind === "icon") && asset.original
        ? svgDataUrl(obj.svgFills ? recolorSvg(asset.original, obj.svgFills) : asset.original)
        : asset.preview;
    const crop = normalizeCrop(obj.crop);
    const dw = obj.width / (crop.width || 1);
    const dh = obj.height / (crop.height || 1);
    const ix = obj.x - crop.x * dw - ox;
    const iy = obj.y - crop.y * dh - oy;
    const clipId = `img-${obj.id}`;
    const clip =
      obj.mask === "circle"
        ? `<circle cx="${obj.x - ox + obj.width / 2}" cy="${obj.y - oy + obj.height / 2}" r="${Math.min(obj.width, obj.height) / 2}"/>`
        : `<rect x="${obj.x - ox}" y="${obj.y - oy}" width="${obj.width}" height="${obj.height}" rx="${obj.corner}"/>`;
    defs.push(`<clipPath id="${clipId}">${clip}</clipPath>`);
    let filterAttr = sh;
    if (!filtersAreDefault(obj.filters)) {
      const fid = `if-${obj.id}`;
      const f = obj.filters!;
      defs.push(
        `<filter id="${fid}"><feColorMatrix type="matrix" values="${f.contrast} 0 0 0 ${0.5 * (1 - f.contrast) + (f.brightness - 1)} 0 ${f.contrast} 0 0 ${0.5 * (1 - f.contrast) + (f.brightness - 1)} 0 0 ${f.contrast} 0 ${0.5 * (1 - f.contrast) + (f.brightness - 1)} 0 0 0 1 0"/><feColorMatrix type="saturate" values="${f.saturate}"/>${f.blur ? `<feGaussianBlur stdDeviation="${f.blur}"/>` : ""}</filter>`,
      );
      filterAttr += ` filter="url(#${fid})"`;
    }
    const extra = sw > 0 ? ` stroke="${svgEsc(stroke)}" stroke-width="${sw}" stroke-opacity="${so}"` : "";
    return `<image href="${svgEsc(href)}" x="${ix}" y="${iy}" width="${dw}" height="${dh}" preserveAspectRatio="none" opacity="${obj.opacity}" clip-path="url(#${clipId})"${filterAttr}${rot}${extra}/>`;
  }
  if (obj.type === "rect") {
    return `<rect x="${obj.x - ox}" y="${obj.y - oy}" width="${obj.width}" height="${obj.height}" rx="${obj.corner}" ${common}${rot}/>`;
  }
  if (obj.type === "ellipse") {
    return `<ellipse cx="${obj.x - ox + obj.width / 2}" cy="${obj.y - oy + obj.height / 2}" rx="${obj.width / 2}" ry="${obj.height / 2}" ${common}${rot}/>`;
  }
  if (obj.type === "text") {
    const layout = layoutTextObj(obj);
    const fill = obj.fill.kind === "solid" ? obj.fill.color : obj.fill.kind === "none" ? "none" : paint.fill;
    const strokeAttr =
      obj.stroke.width > 0
        ? ` stroke="${svgEsc(obj.stroke.color)}" stroke-width="${obj.stroke.width}" stroke-opacity="${obj.stroke.opacity}" paint-order="stroke"`
        : "";
    const tspans = layout.lines
      .map((ln, i) => {
        const x = obj.x - ox + ln.x;
        const dy = i === 0 ? 0 : ln.y - (layout.lines[i - 1]?.y ?? 0);
        const label = `${ln.mark}${ln.text}`;
        const tx = ln.mark ? obj.x - ox : x;
        return `<tspan x="${ln.mark ? tx : x}" dy="${i === 0 ? 0 : dy}">${svgEsc(label)}</tspan>`;
      })
      .join("");
    return `<text x="${obj.x - ox}" y="${obj.y - oy}" font-family="${svgEsc(obj.fontFamily)}" font-size="${obj.fontSize}" font-weight="${obj.fontWeight}" text-anchor="start" dominant-baseline="hanging" fill="${fill}" fill-opacity="${paint.fillOpacity}" letter-spacing="${obj.letterSpacing}"${strokeAttr}${rot}>${tspans}</text>`;
  }
  if (obj.type === "path") {
    const d = obj.points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x - ox} ${p.y - oy}`).join(" ") + (obj.closed ? " Z" : "");
    return `<path d="${d}" fill="${obj.closed ? paint.fill : "none"}" fill-opacity="${paint.fillOpacity}" stroke="${stroke === "none" ? (obj.fill.kind === "solid" ? obj.fill.color : "#161618") : stroke}" stroke-width="${sw || 2}"${rot}/>`;
  }
  if (obj.type === "polygon") {
    const pts = vertsFor(obj)
      .map((p) => `${p.x - ox},${p.y - oy}`)
      .join(" ");
    return `<polygon points="${pts}" ${common}${rot}/>`;
  }
  if (obj.type === "line") {
    const lineStroke = stroke === "none" ? (obj.fill.kind === "solid" ? obj.fill.color : "#161618") : stroke;
    return `<line x1="${obj.x - ox}" y1="${obj.y - oy}" x2="${obj.x2 - ox}" y2="${obj.y2 - oy}" stroke="${lineStroke}" stroke-width="${sw || 2}"${rot}/>`;
  }
  return "";
}

export function artboardToSvg(doc: FolioDoc, artboardId?: string | null): string {
  const frame = exportFrame(doc, artboardId ?? null);
  const defs: string[] = [];
  const parts: string[] = [];
  const bg = frame.background === "transparent" ? "none" : frame.background;
  parts.push(`<rect width="${frame.width}" height="${frame.height}" fill="${bg}"/>`);
  const ox = frame.x;
  const oy = frame.y;
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const obj of layer.objects) {
      if (frame.id !== "__page__" && obj.artboardId !== frame.id) continue;
      const markup = objToSvg(obj, ox, oy, defs, doc);
      if (markup) parts.push(markup);
    }
  }
  const defBlock = defs.length ? `<defs>${defs.join("")}</defs>` : "";
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}">${defBlock}${parts.join("")}</svg>`;
}

export function artboardOverlaySvg(doc: FolioDoc, artboardId?: string | null): string {
  const frame = exportFrame(doc, artboardId ?? null);
  const defs: string[] = [];
  const parts: string[] = [];
  const ox = frame.x;
  const oy = frame.y;
  for (const layer of doc.layers) {
    if (!layer.visible || layer.kind === "pixel") continue;
    for (const obj of layer.objects) {
      if (frame.id !== "__page__" && obj.artboardId !== frame.id) continue;
      const markup = objToSvg(obj, ox, oy, defs, doc);
      if (markup) parts.push(markup);
    }
  }
  const defBlock = defs.length ? `<defs>${defs.join("")}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}" pointer-events="none">${defBlock}${parts.join("")}</svg>`;
}

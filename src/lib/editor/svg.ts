import type { FolioDoc, VecObj } from "@/lib/documents/types";
import { exportFrame } from "@/lib/documents/artboards";
import { objBounds, vertsFor } from "@/lib/editor/geometry";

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

function objToSvg(obj: VecObj, ox: number, oy: number, defs: string[]): string {
  if (!obj.visible || obj.type === "slice") return "";
  const paint = fillPaint(obj, defs);
  const sw = obj.stroke.width;
  const stroke = sw > 0 ? obj.stroke.color : "none";
  const so = obj.stroke.opacity * obj.opacity;
  const rot = rotAttr(obj, ox, oy);
  const sh = shadowFilter(obj, defs);
  const common = `fill="${paint.fill}" fill-opacity="${paint.fillOpacity}" stroke="${stroke}" stroke-width="${sw}" stroke-opacity="${so}"${sh}`;
  if (obj.type === "group") {
    const inner = obj.children.map((c) => objToSvg(c, ox, oy, defs)).join("");
    return `<g opacity="${obj.opacity}"${rot}>${inner}</g>`;
  }
  if (obj.type === "rect") {
    return `<rect x="${obj.x - ox}" y="${obj.y - oy}" width="${obj.width}" height="${obj.height}" rx="${obj.corner}" ${common}${rot}/>`;
  }
  if (obj.type === "ellipse") {
    return `<ellipse cx="${obj.x - ox + obj.width / 2}" cy="${obj.y - oy + obj.height / 2}" rx="${obj.width / 2}" ry="${obj.height / 2}" ${common}${rot}/>`;
  }
  if (obj.type === "text") {
    const anchor = obj.align === "center" ? "middle" : obj.align === "right" ? "end" : "start";
    const tx =
      obj.align === "center" ? obj.x - ox + obj.width / 2 : obj.align === "right" ? obj.x - ox + obj.width : obj.x - ox;
    const lines = obj.text.split("\n");
    const fill = obj.fill.kind === "solid" ? obj.fill.color : obj.fill.kind === "none" ? "none" : paint.fill;
    return `<text x="${tx}" y="${obj.y - oy}" font-family="${svgEsc(obj.fontFamily)}" font-size="${obj.fontSize}" font-weight="${obj.fontWeight}" text-anchor="${anchor}" dominant-baseline="hanging" fill="${fill}" fill-opacity="${paint.fillOpacity}" letter-spacing="${obj.letterSpacing}"${rot}>${lines.map((ln, i) => `<tspan x="${tx}" dy="${i === 0 ? 0 : obj.fontSize * obj.lineHeight}">${svgEsc(ln)}</tspan>`).join("")}</text>`;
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
      const markup = objToSvg(obj, ox, oy, defs);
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
      const markup = objToSvg(obj, ox, oy, defs);
      if (markup) parts.push(markup);
    }
  }
  const defBlock = defs.length ? `<defs>${defs.join("")}</defs>` : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}" pointer-events="none">${defBlock}${parts.join("")}</svg>`;
}

import type { FolioDoc } from "@/lib/documents/types";
import { exportFrame } from "@/lib/documents/artboards";
import { objBounds } from "@/lib/editor/geometry";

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

export function artboardToSvg(doc: FolioDoc, artboardId?: string | null): string {
  const frame = exportFrame(doc, artboardId ?? null);
  const parts: string[] = [];
  const bg = frame.background === "transparent" ? "none" : frame.background;
  parts.push(`<rect width="${frame.width}" height="${frame.height}" fill="${bg}"/>`);
  const ox = frame.x;
  const oy = frame.y;
  for (const layer of doc.layers) {
    if (!layer.visible) continue;
    for (const obj of layer.objects) {
      if (!obj.visible || obj.type === "slice") continue;
      if (frame.id !== "__page__" && obj.artboardId !== frame.id) continue;
      const b = objBounds(obj);
      const rot = obj.rotation
        ? ` transform="rotate(${obj.rotation} ${b.x - ox + b.width / 2} ${b.y - oy + b.height / 2})"`
        : "";
      const fill = obj.fill.kind === "solid" ? obj.fill.color : obj.fill.kind === "none" ? "none" : "#161618";
      const fo = obj.fill.kind === "solid" ? obj.fill.opacity * obj.opacity : obj.opacity;
      const sw = obj.stroke.width;
      const stroke = sw > 0 ? obj.stroke.color : "none";
      if (obj.type === "rect") {
        parts.push(
          `<rect x="${obj.x - ox}" y="${obj.y - oy}" width="${obj.width}" height="${obj.height}" rx="${obj.corner}" fill="${fill}" fill-opacity="${fo}" stroke="${stroke}" stroke-width="${sw}"${rot}/>`,
        );
      } else if (obj.type === "ellipse") {
        parts.push(
          `<ellipse cx="${obj.x - ox + obj.width / 2}" cy="${obj.y - oy + obj.height / 2}" rx="${obj.width / 2}" ry="${obj.height / 2}" fill="${fill}" fill-opacity="${fo}" stroke="${stroke}" stroke-width="${sw}"${rot}/>`,
        );
      } else if (obj.type === "text") {
        const anchor = obj.align === "center" ? "middle" : obj.align === "right" ? "end" : "start";
        const tx =
          obj.align === "center" ? obj.x - ox + obj.width / 2 : obj.align === "right" ? obj.x - ox + obj.width : obj.x - ox;
        const lines = obj.text.split("\n");
        parts.push(
          `<text x="${tx}" y="${obj.y - oy + obj.fontSize}" font-family="${svgEsc(obj.fontFamily)}" font-size="${obj.fontSize}" font-weight="${obj.fontWeight}" text-anchor="${anchor}" fill="${fill}" fill-opacity="${fo}" letter-spacing="${obj.letterSpacing}"${rot}>${lines.map((ln, i) => `<tspan x="${tx}" dy="${i === 0 ? 0 : obj.fontSize * obj.lineHeight}">${svgEsc(ln)}</tspan>`).join("")}</text>`,
        );
      } else if (obj.type === "path") {
        const d = obj.points.map((p, i) => `${i === 0 ? "M" : "L"} ${p.x - ox} ${p.y - oy}`).join(" ") + (obj.closed ? " Z" : "");
        parts.push(
          `<path d="${d}" fill="${obj.closed ? fill : "none"}" fill-opacity="${fo}" stroke="${stroke}" stroke-width="${sw || 2}"${rot}/>`,
        );
      } else if (obj.type === "polygon") {
        parts.push(
          `<rect x="${obj.x - ox}" y="${obj.y - oy}" width="${obj.width}" height="${obj.height}" fill="${fill}" fill-opacity="${fo}" stroke="${stroke}" stroke-width="${sw}"${rot}/>`,
        );
      } else if (obj.type === "line") {
        parts.push(
          `<line x1="${obj.x - ox}" y1="${obj.y - oy}" x2="${obj.x2 - ox}" y2="${obj.y2 - oy}" stroke="${stroke === "none" ? fill : stroke}" stroke-width="${sw || 2}"${rot}/>`,
        );
      }
    }
  }
  return `<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="${frame.width}" height="${frame.height}" viewBox="0 0 ${frame.width} ${frame.height}">${parts.join("")}</svg>`;
}

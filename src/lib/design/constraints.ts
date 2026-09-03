import type { Artboard, Constraints, FolioDoc, VecObj } from "@/lib/documents/types";
import { scaleObj, translateObj } from "@/lib/editor/geometry";

export const CONSTRAINT_H: { id: Constraints["horizontal"]; label: string }[] = [
  { id: "left", label: "左" },
  { id: "right", label: "右" },
  { id: "left-right", label: "左右" },
  { id: "center", label: "中" },
  { id: "scale", label: "縮放" },
];

export const CONSTRAINT_V: { id: Constraints["vertical"]; label: string }[] = [
  { id: "top", label: "上" },
  { id: "bottom", label: "下" },
  { id: "top-bottom", label: "上下" },
  { id: "center", label: "中" },
  { id: "scale", label: "縮放" },
];

function applyOne(obj: VecObj, prev: Artboard, next: Artboard): VecObj {
  const c = obj.constraints;
  if (!c || obj.artboardId !== prev.id) return obj;
  const dw = next.width - prev.width;
  const dh = next.height - prev.height;
  const sx = prev.width ? next.width / prev.width : 1;
  const sy = prev.height ? next.height / prev.height : 1;
  let mapped = obj;
  if (c.horizontal === "right") mapped = translateObj(mapped, dw, 0);
  else if (c.horizontal === "center") mapped = translateObj(mapped, dw / 2, 0);
  else if (c.horizontal === "left-right" && "width" in mapped) {
    mapped = { ...mapped, width: Math.max(1, mapped.width + dw) } as VecObj;
  } else if (c.horizontal === "scale") {
    mapped = scaleObj(mapped, sx, 1, { x: prev.x, y: mapped.y });
    mapped = translateObj(mapped, next.x - prev.x, 0);
  }
  if (c.vertical === "bottom") mapped = translateObj(mapped, 0, dh);
  else if (c.vertical === "center") mapped = translateObj(mapped, 0, dh / 2);
  else if (c.vertical === "top-bottom" && "height" in mapped) {
    mapped = { ...mapped, height: Math.max(1, (mapped as { height: number }).height + dh) } as VecObj;
  } else if (c.vertical === "scale") {
    mapped = scaleObj(mapped, 1, sy, { x: mapped.x, y: prev.y });
    mapped = translateObj(mapped, 0, next.y - prev.y);
  }
  return mapped;
}

export function applyConstraints(doc: FolioDoc, prev: Artboard, next: Artboard): FolioDoc {
  if (prev.width === next.width && prev.height === next.height) return doc;
  const map = (list: VecObj[]): VecObj[] =>
    list.map((o) => {
      const n = applyOne(o, prev, next);
      if (n.type === "group") return { ...n, children: map(n.children) };
      return n;
    });
  return {
    ...doc,
    layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: map(l.objects) } : l)),
  };
}

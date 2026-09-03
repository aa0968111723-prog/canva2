import type { PathObj, VecObj } from "@/lib/documents/types";
import { objBounds, vertsFor } from "@/lib/editor/geometry";
import { uid } from "@/lib/utils";

export function toCurves(obj: VecObj): VecObj {
  if (obj.type === "path") return obj;
  if (obj.type === "polygon") {
    const pts = vertsFor(obj);
    return {
      ...obj,
      type: "path",
      closed: true,
      points: pts,
      x: 0,
      y: 0,
    } as PathObj;
  }
  if (obj.type === "rect" || obj.type === "ellipse") {
    const b = objBounds(obj);
    const points =
      obj.type === "rect"
        ? [
            { x: b.x, y: b.y },
            { x: b.x + b.width, y: b.y },
            { x: b.x + b.width, y: b.y + b.height },
            { x: b.x, y: b.y + b.height },
          ]
        : ellipsePoints(b.x, b.y, b.width, b.height);
    return {
      id: obj.id,
      name: obj.name,
      type: "path",
      visible: obj.visible,
      locked: obj.locked,
      opacity: obj.opacity,
      x: 0,
      y: 0,
      rotation: obj.rotation,
      fill: obj.fill,
      stroke: obj.stroke,
      artboardId: obj.artboardId,
      closed: true,
      points,
    };
  }
  return obj;
}

function ellipsePoints(x: number, y: number, w: number, h: number) {
  const cx = x + w / 2;
  const cy = y + h / 2;
  const rx = w / 2;
  const ry = h / 2;
  const pts = [];
  for (let i = 0; i < 16; i++) {
    const a = (Math.PI * 2 * i) / 16;
    pts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return pts;
}

export function cloneTree(obj: VecObj, dx = 0, dy = 0): VecObj {
  const c = structuredClone(obj) as VecObj;
  c.id = uid();
  if (c.type === "line") {
    c.x += dx;
    c.y += dy;
    c.x2 += dx;
    c.y2 += dy;
  } else if (c.type === "path") {
    c.points = c.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy }));
  } else {
    c.x += dx;
    c.y += dy;
  }
  return c;
}

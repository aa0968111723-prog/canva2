import type { PolygonObj, VecObj } from "@/lib/documents/types";

export type Pt = { x: number; y: number };
export type Bounds = { x: number; y: number; width: number; height: number };

export function clamp(n: number, a: number, b: number) {
  return Math.max(a, Math.min(b, n));
}

export function dist(a: Pt, b: Pt) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

export function objCenter(obj: VecObj): Pt {
  const b = objBounds(obj);
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}

export function objBounds(obj: VecObj): Bounds {
  if (obj.type === "line") {
    const x = Math.min(obj.x, obj.x2);
    const y = Math.min(obj.y, obj.y2);
    return { x, y, width: Math.abs(obj.x2 - obj.x), height: Math.abs(obj.y2 - obj.y) };
  }
  if (obj.type === "path") {
    if (!obj.points.length) return { x: obj.x, y: obj.y, width: 0, height: 0 };
    let minX = Infinity,
      minY = Infinity,
      maxX = -Infinity,
      maxY = -Infinity;
    for (const p of obj.points) {
      minX = Math.min(minX, p.x);
      minY = Math.min(minY, p.y);
      maxX = Math.max(maxX, p.x);
      maxY = Math.max(maxY, p.y);
    }
    return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
  }
  if (obj.type === "text") {
    return { x: obj.x, y: obj.y, width: obj.width, height: obj.fontSize * obj.lineHeight * (obj.text.split("\n").length || 1) };
  }
  if (obj.type === "group") return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
  return { x: obj.x, y: obj.y, width: "width" in obj ? obj.width : 0, height: "height" in obj ? obj.height : 0 };
}

export function unionBounds(list: Bounds[]): Bounds {
  if (!list.length) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const b of list) {
    minX = Math.min(minX, b.x);
    minY = Math.min(minY, b.y);
    maxX = Math.max(maxX, b.x + b.width);
    maxY = Math.max(maxY, b.y + b.height);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

export function translateObj(obj: VecObj, dx: number, dy: number): VecObj {
  if (!dx && !dy) return obj;
  if (obj.type === "line") return { ...obj, x: obj.x + dx, y: obj.y + dy, x2: obj.x2 + dx, y2: obj.y2 + dy };
  if (obj.type === "path") {
    return { ...obj, x: obj.x + dx, y: obj.y + dy, points: obj.points.map((p) => ({ ...p, x: p.x + dx, y: p.y + dy })) };
  }
  if (obj.type === "group") {
    return { ...obj, x: obj.x + dx, y: obj.y + dy, children: obj.children.map((c) => translateObj(c, dx, dy)) };
  }
  return { ...obj, x: obj.x + dx, y: obj.y + dy };
}

export function rectFromCorners(a: Pt, b: Pt, square: boolean, fromCenter: boolean) {
  let x1 = a.x,
    y1 = a.y;
  const x2 = b.x;
  const y2 = b.y;
  if (fromCenter) {
    const dx = x2 - x1;
    const dy = y2 - y1;
    x1 = a.x - dx;
    y1 = a.y - dy;
  }
  let w = x2 - x1;
  let h = y2 - y1;
  if (square) {
    const s = Math.max(Math.abs(w), Math.abs(h));
    w = Math.sign(w || 1) * s;
    h = Math.sign(h || 1) * s;
  }
  const x = w < 0 ? x1 + w : x1;
  const y = h < 0 ? y1 + h : y1;
  return { x, y, width: Math.abs(w), height: Math.abs(h) };
}

export function rectFromCenter(c: Pt, p: Pt, square: boolean) {
  return rectFromCorners(c, p, square, true);
}

export function rotatePt(p: Pt, origin: Pt, ang: number): Pt {
  const s = Math.sin(ang);
  const c = Math.cos(ang);
  const x = p.x - origin.x;
  const y = p.y - origin.y;
  return { x: origin.x + x * c - y * s, y: origin.y + x * s + y * c };
}

export function polygonVerts(obj: PolygonObj): Pt[] {
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  const rx = obj.width / 2;
  const ry = obj.height / 2;
  const n = Math.max(3, obj.sides);
  const verts: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (Math.PI * 2 * i) / n - Math.PI / 2;
    verts.push({ x: cx + Math.cos(a) * rx, y: cy + Math.sin(a) * ry });
  }
  return verts;
}

export function starVerts(obj: PolygonObj): Pt[] {
  const cx = obj.x + obj.width / 2;
  const cy = obj.y + obj.height / 2;
  const rx = obj.width / 2;
  const ry = obj.height / 2;
  const n = Math.max(3, obj.sides);
  const inner = obj.inner || 0.48;
  const verts: Pt[] = [];
  for (let i = 0; i < n * 2; i++) {
    const a = (Math.PI * i) / n - Math.PI / 2;
    const k = i % 2 === 0 ? 1 : inner;
    verts.push({ x: cx + Math.cos(a) * rx * k, y: cy + Math.sin(a) * ry * k });
  }
  return verts;
}

export function vertsFor(obj: PolygonObj): Pt[] {
  return obj.star ? starVerts(obj) : polygonVerts(obj);
}

export function pointInPolygon(p: Pt, verts: Pt[]) {
  let inside = false;
  for (let i = 0, j = verts.length - 1; i < verts.length; j = i++) {
    const a = verts[i]!;
    const b = verts[j]!;
    const intersect = a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y || 1) + a.x;
    if (intersect) inside = !inside;
  }
  return inside;
}

export function nearSegment(p: Pt, a: Pt, b: Pt, thresh: number) {
  const l2 = (a.x - b.x) ** 2 + (a.y - b.y) ** 2;
  if (l2 === 0) return dist(p, a) <= thresh;
  let t = ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / l2;
  t = clamp(t, 0, 1);
  return dist(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) }) <= thresh;
}

export function withAlpha(hex: string, alpha: number) {
  const h = hex.replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function resizeObj(
  obj: VecObj,
  handle: string,
  local: Pt,
  keepRatio: boolean,
): VecObj {
  const b = objBounds(obj);
  let { x, y, width, height } = b;
  const r = height / (width || 1);
  if (handle.includes("e")) width = local.x - x;
  if (handle.includes("s")) height = local.y - y;
  if (handle.includes("w")) {
    width = x + width - local.x;
    x = local.x;
  }
  if (handle.includes("n")) {
    height = y + height - local.y;
    y = local.y;
  }
  if (keepRatio && width > 0 && height > 0) {
    if (handle === "n" || handle === "s") width = height / (r || 1);
    else if (handle === "e" || handle === "w") height = width * r;
    else height = width * r;
  }
  width = Math.max(1, width);
  height = Math.max(1, height);
  const dx = x - b.x;
  const dy = y - b.y;
  const sx = width / (b.width || 1);
  const sy = height / (b.height || 1);
  if (obj.type === "path") {
    return {
      ...obj,
      points: obj.points.map((p) => ({ ...p, x: x + (p.x - b.x) * sx, y: y + (p.y - b.y) * sy })),
    };
  }
  if (obj.type === "line") {
    return { ...obj, x: obj.x + dx, y: obj.y + dy, x2: x + (obj.x2 - b.x) * sx, y2: y + (obj.y2 - b.y) * sy };
  }
  if (obj.type === "text") return { ...obj, x, y, width };
  return { ...obj, x, y, ...( "width" in obj ? { width } : {}), ...("height" in obj ? { height } : {}) } as VecObj;
}

export function scaleObj(obj: VecObj, sx: number, sy: number, origin: Pt): VecObj {
  const ox = origin.x;
  const oy = origin.y;
  const mapX = (x: number) => ox + (x - ox) * sx;
  const mapY = (y: number) => oy + (y - oy) * sy;
  if (obj.type === "path") {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      points: obj.points.map((p) => ({ ...p, x: mapX(p.x), y: mapY(p.y) })),
    };
  }
  if (obj.type === "line") {
    return { ...obj, x: mapX(obj.x), y: mapY(obj.y), x2: mapX(obj.x2), y2: mapY(obj.y2) };
  }
  if (obj.type === "group") {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      width: Math.max(1, obj.width * Math.abs(sx)),
      height: Math.max(1, obj.height * Math.abs(sy)),
      children: obj.children.map((c) => scaleObj(c, sx, sy, origin)),
    };
  }
  const next = { ...obj, x: mapX(obj.x), y: mapY(obj.y) };
  if ("width" in next) (next as { width: number }).width = Math.max(1, next.width * Math.abs(sx));
  if ("height" in next) (next as { height: number }).height = Math.max(1, next.height * Math.abs(sy));
  if (next.type === "text") next.fontSize = Math.max(8, next.fontSize * Math.abs(sy));
  return next;
}

export function pathBounds(points: Pt[]): Bounds {
  if (!points.length) return { x: 0, y: 0, width: 0, height: 0 };
  let minX = Infinity,
    minY = Infinity,
    maxX = -Infinity,
    maxY = -Infinity;
  for (const p of points) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { x: minX, y: minY, width: maxX - minX, height: maxY - minY };
}

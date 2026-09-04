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
    const autoH = obj.fontSize * (obj.lineHeight || 1.2) * Math.max(1, obj.text.split("\n").length);
    const height = obj.autoHeight === false && obj.height && obj.height > 0 ? obj.height : autoH;
    return { x: obj.x, y: obj.y, width: obj.width, height };
  }
  if (obj.type === "group") return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
  if ("width" in obj && "height" in obj && typeof obj.height === "number") {
    return { x: obj.x, y: obj.y, width: obj.width, height: obj.height };
  }
  return { x: obj.x, y: obj.y, width: "width" in obj ? obj.width : 0, height: 0 };
}

export function objWorldBounds(obj: VecObj): Bounds {
  const b = objBounds(obj);
  if (!obj.rotation) return b;
  const c = { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const rad = (obj.rotation * Math.PI) / 180;
  const corners = [
    rotatePt({ x: b.x, y: b.y }, c, rad),
    rotatePt({ x: b.x + b.width, y: b.y }, c, rad),
    rotatePt({ x: b.x, y: b.y + b.height }, c, rad),
    rotatePt({ x: b.x + b.width, y: b.y + b.height }, c, rad),
  ];
  return unionBounds(corners.map((p) => ({ x: p.x, y: p.y, width: 0, height: 0 })));
}

export function degToRad(deg: number) {
  return (deg * Math.PI) / 180;
}

export function snapAngleDeg(deg: number, step = 15) {
  return Math.round(deg / step) * step;
}

export function boundsIntersect(a: Bounds, b: Bounds) {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

export function boundsContains(outer: Bounds, inner: Bounds) {
  return (
    inner.x >= outer.x - 0.01 &&
    inner.y >= outer.y - 0.01 &&
    inner.x + inner.width <= outer.x + outer.width + 0.01 &&
    inner.y + inner.height <= outer.y + outer.height + 0.01
  );
}

export function boundsOverlapAxis(a: Bounds, b: Bounds, axis: "x" | "y", pad = 0) {
  if (axis === "x") return a.x - pad < b.x + b.width && b.x - pad < a.x + a.width;
  return a.y - pad < b.y + b.height && b.y - pad < a.y + a.height;
}

export function intersectBounds(a: Bounds, b: Bounds): Bounds | null {
  const x = Math.max(a.x, b.x);
  const y = Math.max(a.y, b.y);
  const r = Math.min(a.x + a.width, b.x + b.width);
  const btm = Math.min(a.y + a.height, b.y + b.height);
  if (r <= x || btm <= y) return null;
  return { x, y, width: r - x, height: btm - y };
}

export function keepRatioFor(obj: { type: string }, constrain: boolean) {
  if (obj.type === "image") return !constrain;
  return constrain;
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

export function unionOf(objs: VecObj[]): Bounds {
  return unionBounds(objs.map(objWorldBounds));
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
  fromCenter = false,
): VecObj {
  if (obj.type === "line" && (handle === "start" || handle === "end")) {
    const anchor = handle === "start" ? { x: obj.x2, y: obj.y2 } : { x: obj.x, y: obj.y };
    let next = { ...local };
    if (keepRatio) {
      const dx = local.x - anchor.x;
      const dy = local.y - anchor.y;
      if (Math.abs(dx) > Math.abs(dy) * 2) next = { x: local.x, y: anchor.y };
      else if (Math.abs(dy) > Math.abs(dx) * 2) next = { x: anchor.x, y: local.y };
      else {
        const s = Math.max(Math.abs(dx), Math.abs(dy));
        next = { x: anchor.x + Math.sign(dx) * s, y: anchor.y + Math.sign(dy) * s };
      }
    }
    return handle === "start" ? { ...obj, x: next.x, y: next.y } : { ...obj, x2: next.x, y2: next.y };
  }
  const b = objBounds(obj);
  if (obj.type === "text") {
    const corner = handle.length === 2;
    const next = applyBoundsResize(b, handle, local, keepRatio && corner, fromCenter);
    if (keepRatio && corner) {
      const origin = fromCenter ? { x: b.x + b.width / 2, y: b.y + b.height / 2 } : handleOrigin(b, handle);
      return scaleObj(obj, next.width / (b.width || 1), next.height / (b.height || 1), origin);
    }
    const out = { ...obj, x: next.x, y: next.y, width: Math.max(8, next.width) };
    if (handle.includes("n") || handle.includes("s")) {
      out.height = Math.max(obj.fontSize, next.height);
      out.autoHeight = false;
    }
    return out;
  }
  const next = applyBoundsResize(b, handle, local, keepRatio, fromCenter);
  const sx = next.width / (b.width || 1);
  const sy = next.height / (b.height || 1);
  const origin = fromCenter
    ? { x: b.x + b.width / 2, y: b.y + b.height / 2 }
    : handleOrigin(b, handle);
  return scaleObj(obj, sx, sy, origin);
}

export function handleOrigin(b: Bounds, handle: string): Pt {
  const right = b.x + b.width;
  const bottom = b.y + b.height;
  const cx = b.x + b.width / 2;
  const cy = b.y + b.height / 2;
  if (handle === "nw") return { x: right, y: bottom };
  if (handle === "ne") return { x: b.x, y: bottom };
  if (handle === "sw") return { x: right, y: b.y };
  if (handle === "se") return { x: b.x, y: b.y };
  if (handle === "n") return { x: cx, y: bottom };
  if (handle === "s") return { x: cx, y: b.y };
  if (handle === "w") return { x: right, y: cy };
  if (handle === "e") return { x: b.x, y: cy };
  return { x: cx, y: cy };
}

export function applyBoundsResize(
  b: Bounds,
  handle: string,
  local: Pt,
  keepRatio: boolean,
  fromCenter = false,
): Bounds {
  if (fromCenter) {
    const cx = b.x + b.width / 2;
    const cy = b.y + b.height / 2;
    let hw = handle.includes("e") || handle.includes("w") ? Math.abs(local.x - cx) : b.width / 2;
    let hh = handle.includes("n") || handle.includes("s") ? Math.abs(local.y - cy) : b.height / 2;
    if (keepRatio) {
      const r = b.height / (b.width || 1);
      if (handle === "n" || handle === "s") hw = hh / (r || 1);
      else hh = hw * r;
    }
    return { x: cx - hw, y: cy - hh, width: Math.max(1, hw * 2), height: Math.max(1, hh * 2) };
  }
  let { x, y, width, height } = b;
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
    const r = b.height / (b.width || 1);
    if (handle === "n" || handle === "s") width = height / (r || 1);
    else if (handle === "e" || handle === "w") height = width * r;
    else height = width * r;
  }
  return { x, y, width: Math.max(1, width), height: Math.max(1, height) };
}

export type HandleName = "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se" | "rotate" | "start" | "end";

export function boundsHandles(b: Bounds, zoom: number, rotation = 0, origin?: Pt): { name: HandleName; pt: Pt }[] {
  const c = origin ?? { x: b.x + b.width / 2, y: b.y + b.height / 2 };
  const raw: { name: HandleName; pt: Pt }[] = [
    { name: "nw", pt: { x: b.x, y: b.y } },
    { name: "ne", pt: { x: b.x + b.width, y: b.y } },
    { name: "sw", pt: { x: b.x, y: b.y + b.height } },
    { name: "se", pt: { x: b.x + b.width, y: b.y + b.height } },
    { name: "n", pt: { x: c.x, y: b.y } },
    { name: "s", pt: { x: c.x, y: b.y + b.height } },
    { name: "w", pt: { x: b.x, y: c.y } },
    { name: "e", pt: { x: b.x + b.width, y: c.y } },
    { name: "rotate", pt: { x: c.x, y: b.y - 18 / zoom } },
  ];
  if (!rotation) return raw;
  const rot = (rotation * Math.PI) / 180;
  return raw.map((h) => ({ name: h.name, pt: rotatePt(h.pt, c, rot) }));
}

export function selectionHandles(obj: VecObj, zoom: number): { name: HandleName; pt: Pt }[] {
  if (obj.type === "line") {
    const mid = { x: (obj.x + obj.x2) / 2, y: (obj.y + obj.y2) / 2 };
    const raw: { name: HandleName; pt: Pt }[] = [
      { name: "start", pt: { x: obj.x, y: obj.y } },
      { name: "end", pt: { x: obj.x2, y: obj.y2 } },
      { name: "rotate", pt: { x: mid.x, y: mid.y - 18 / zoom } },
    ];
    if (!obj.rotation) return raw;
    const rot = (obj.rotation * Math.PI) / 180;
    return raw.map((h) => ({ name: h.name, pt: rotatePt(h.pt, mid, rot) }));
  }
  return boundsHandles(objBounds(obj), zoom, obj.rotation, objCenter(obj));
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
  if ("height" in next && typeof next.height === "number") (next as { height: number }).height = Math.max(1, next.height * Math.abs(sy));
  if (next.type === "text") next.fontSize = Math.max(8, next.fontSize * Math.abs(sy));
  return next;
}

export function scaleManyFromHandle(
  objs: VecObj[],
  box: Bounds,
  handle: string,
  local: Pt,
  keepRatio: boolean,
  fromCenter = false,
): VecObj[] {
  const next = applyBoundsResize(box, handle, local, keepRatio, fromCenter);
  const sx = next.width / (box.width || 1);
  const sy = next.height / (box.height || 1);
  const origin = fromCenter
    ? { x: box.x + box.width / 2, y: box.y + box.height / 2 }
    : handleOrigin(box, handle);
  return objs.map((o) => scaleObj(o, sx, sy, origin));
}

export function rotateObjAround(obj: VecObj, origin: Pt, deg: number): VecObj {
  if (!deg) return obj;
  const rad = (deg * Math.PI) / 180;
  const c = objCenter(obj);
  const nc = rotatePt(c, origin, rad);
  const moved = translateObj(obj, nc.x - c.x, nc.y - c.y);
  return { ...moved, rotation: moved.rotation + deg };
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

export function flipMany(objs: VecObj[], axis: "h" | "v"): VecObj[] {
  const box = unionBounds(objs.map(objWorldBounds));
  const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  return objs.map((o) => flipOne(o, axis, origin));
}

function flipOne(obj: VecObj, axis: "h" | "v", origin: Pt): VecObj {
  const mapX = (x: number) => (axis === "h" ? origin.x - (x - origin.x) : x);
  const mapY = (y: number) => (axis === "v" ? origin.y - (y - origin.y) : y);
  const rot = -obj.rotation;
  if (obj.type === "line") {
    return { ...obj, x: mapX(obj.x), y: mapY(obj.y), x2: mapX(obj.x2), y2: mapY(obj.y2), rotation: rot };
  }
  if (obj.type === "path") {
    return {
      ...obj,
      x: mapX(obj.x),
      y: mapY(obj.y),
      points: obj.points.map((p) => ({ ...p, x: mapX(p.x), y: mapY(p.y) })),
      rotation: rot,
    };
  }
  const x1 = mapX(obj.x);
  const y1 = mapY(obj.y);
  const x2 = "width" in obj ? mapX(obj.x + obj.width) : x1;
  const y2 = "height" in obj && typeof obj.height === "number" ? mapY(obj.y + obj.height) : y1;
  const next = { ...obj, x: Math.min(x1, x2), y: Math.min(y1, y2), rotation: rot };
  if ("width" in next) (next as { width: number }).width = Math.max(1, Math.abs(x2 - x1));
  if ("height" in next && typeof next.height === "number") (next as { height: number }).height = Math.max(1, Math.abs(y2 - y1));
  if (next.type === "group") next.children = obj.type === "group" ? obj.children.map((c) => flipOne(c, axis, origin)) : next.children;
  return next;
}

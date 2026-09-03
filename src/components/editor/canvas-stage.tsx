import { useCallback, useEffect, useRef, useState, type PointerEvent as PE, type WheelEvent as WE } from "react";
import { useWorkspaceLayout, isPhoneWidth } from "@/components/editor/use-layout";
import { hasArtboards, labelHit, rehomeObject } from "@/lib/documents/artboards";
import {
  makeEllipse,
  makePath,
  makePolygon,
  makeRect,
  makeText,
  noneFill,
  solid,
  stroke as mkStroke,
} from "@/lib/documents/factory";
import type { Artboard, Fill, FolioDoc, VecObj } from "@/lib/documents/types";
import { drawWorkspace, type Draft } from "@/lib/editor/draw";
import {
  applyArtboardHandle,
  applyHandleResize,
  hitArtboardHandle,
  hitHandle,
  hitPathNode,
  hitTestDoc,
  type Handle,
} from "@/lib/editor/hit-test";
import {
  clamp,
  dist,
  objBounds,
  objCenter,
  rectFromCenter,
  rectFromCorners,
  resizeObj,
  translateObj,
  unionBounds,
  type Pt,
} from "@/lib/editor/geometry";
import { liveMods, useEditor } from "@/lib/editor/store";
import { constrain45, snapBounds, snapPoint } from "@/lib/editor/snap";
import { sculptPath, smoothPoints, stabilizePoint } from "@/lib/editor/path-edit";
import { floodFill, paintStroke } from "@/lib/editor/pixel-bank";
import { pixelPaintTarget } from "@/lib/editor/pixel-target";

type Pointer = { id: number; x: number; y: number };

type Gesture =
  | { kind: "idle" }
  | { kind: "pinch" }
  | { kind: "pan"; last: Pt }
  | { kind: "move"; ids: string[]; origin: Pt; originals: VecObj[]; copied: boolean }
  | { kind: "artboard"; id: string; last: Pt; moved: boolean }
  | { kind: "ab-resize"; id: string; handle: Handle; start: Artboard }
  | { kind: "resize"; id: string; handle: Handle; start: VecObj }
  | { kind: "rotate"; id: string; start: VecObj; origin: Pt; startAng: number }
  | { kind: "shape"; start: Pt }
  | { kind: "pencil"; points: Pt[] }
  | { kind: "paint"; last: Pt; key: string; w: number; h: number }
  | { kind: "node"; id: string; index: number }
  | { kind: "gradient"; id: string; start: Pt };

let pinchLast: { d: number; m: Pt; zoom: number; panX: number; panY: number } | null = null;

function findObj(doc: FolioDoc, id: string): VecObj | null {
  for (const l of doc.layers) {
    const o = l.objects.find((x) => x.id === id);
    if (o) return o;
  }
  return null;
}

function fillColor(fill: Fill) {
  if (fill.kind === "solid") return fill.color;
  if (fill.kind === "linear" || fill.kind === "radial") return fill.stops[0]?.color ?? "#161618";
  return "#161618";
}

function shapeDraft(
  tool: string,
  a: Pt,
  b: Pt,
  constrain: boolean,
  center: boolean,
  sides: number,
  corner: number,
): Draft {
  const r = center ? rectFromCenter(a, b, constrain) : rectFromCorners(a, b, constrain, false);
  if (tool === "ellipse") return { kind: "ellipse", ...r };
  if (tool === "polygon") return { kind: "polygon", ...r, sides, star: false };
  if (tool === "star") return { kind: "polygon", ...r, sides, star: true };
  if (tool === "line") return { kind: "line", x: a.x, y: a.y, x2: b.x, y2: b.y };
  if (tool === "slice" || tool === "marquee" || tool === "crop" || tool === "lasso") return { kind: "marquee", ...r };
  return { kind: "rect", ...r, corner };
}

function commitDraft(doc: FolioDoc | null, d: Draft, st: ReturnType<typeof useEditor.getState>) {
  if (!doc) return;
  if (d.kind === "rect") st.addObject(makeRect({ ...d, fill: st.fill, stroke: st.stroke, corner: d.corner }));
  else if (d.kind === "ellipse") st.addObject(makeEllipse({ ...d, fill: st.fill, stroke: st.stroke }));
  else if (d.kind === "polygon") st.addObject(makePolygon({ ...d, fill: st.fill, stroke: st.stroke, sides: d.sides, star: d.star }));
  else if (d.kind === "line") {
    st.addObject({
      id: crypto.randomUUID?.() ?? `ln-${Date.now()}`,
      name: "直線",
      type: "line",
      visible: true,
      locked: false,
      opacity: 1,
      rotation: 0,
      fill: noneFill(),
      stroke: st.stroke.width ? st.stroke : mkStroke(fillColor(st.fill), 2),
      x: d.x,
      y: d.y,
      x2: d.x2,
      y2: d.y2,
    });
  }
  else if (d.kind === "slice") {
    st.addObject({
      id: crypto.randomUUID?.() ?? `s-${Date.now()}`,
      name: "切片",
      type: "slice",
      visible: true,
      locked: false,
      opacity: 1,
      rotation: 0,
      fill: noneFill(),
      stroke: mkStroke("#c5ccd6", 1),
      x: d.x,
      y: d.y,
      width: d.width,
      height: d.height,
    });
  }
}

export function CanvasStage() {
  const hostRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const pointers = useRef(new Map<number, Pointer>());
  const gesture = useRef<Gesture>({ kind: "idle" });
  const draft = useRef<Draft | null>(null);
  const fitted = useRef(false);
  const space = useRef(false);
  const size = useRef({ w: 0, h: 0, dpr: 1 });
  const lastLabelTap = useRef<{ id: string; t: number } | null>(null);
  const { phone } = useWorkspaceLayout();
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);

  const doc = useEditor((s) => s.doc);
  const status = useEditor((s) => s.status);
  const zoom = useEditor((s) => s.zoom);
  const panX = useEditor((s) => s.panX);
  const panY = useEditor((s) => s.panY);
  const tool = useEditor((s) => s.tool);
  const selectedIds = useEditor((s) => s.selectedIds);
  const selectedArtboardId = useEditor((s) => s.selectedArtboardId);
  const preview = useEditor((s) => s.preview);
  const persona = useEditor((s) => s.persona);
  const tick = useEditor((s) => s.tick);
  const editingTextId = useEditor((s) => s.editingTextId);
  const snapGuides = useEditor((s) => s.snapGuides);
  const showGrid = useEditor((s) => s.showGrid);
  const showGuides = useEditor((s) => s.showGuides);

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    const live = useEditor.getState().doc;
    if (!canvas || !host || !live) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    if (size.current.w < 8 || size.current.h < 8) {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
    }
    const dpr = size.current.dpr;
    const cssW = size.current.w;
    const cssH = size.current.h;
    if (cssW < 8 || cssH < 8) return;
    const st = useEditor.getState();
    const nodeObj = st.tool === "node" && st.selectedIds[0] ? findObj(live, st.selectedIds[0]) : null;
    const nodePoints = nodeObj?.type === "path" ? nodeObj.points.map((p) => ({ x: p.x, y: p.y })) : null;
    drawWorkspace(ctx, live, { zoom: st.zoom, panX: st.panX, panY: st.panY, cssW, cssH, dpr }, {
      selectedIds: st.selectedIds,
      selectedArtboardId: st.selectedArtboardId,
      draft: draft.current,
      showSlices: st.persona === "export",
      preview: st.preview,
      nodePoints,
      snapGuides: st.snapGuides,
      showGrid: st.showGrid,
      showGuides: st.showGuides,
    });
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    const canvas = canvasRef.current;
    if (!host || !canvas) return;
    const sync = () => {
      const r = host.getBoundingClientRect();
      const dpr = Math.min(2.5, window.devicePixelRatio || 1);
      size.current = { w: r.width, h: r.height, dpr };
      canvas.width = Math.max(1, Math.round(r.width * dpr));
      canvas.height = Math.max(1, Math.round(r.height * dpr));
      canvas.style.width = `${r.width}px`;
      canvas.style.height = `${r.height}px`;
      if (useEditor.getState().doc && !fitted.current && r.width > 8 && r.height > 8) {
        fitted.current = true;
        useEditor.getState().fit(r.width, r.height, isPhoneWidth(window.innerWidth));
      }
      paint();
    };
    const ro = new ResizeObserver(sync);
    ro.observe(host);
    sync();
    return () => ro.disconnect();
  }, [paint, doc?.id, status]);

  useEffect(() => {
    fitted.current = false;
  }, [doc?.id]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !doc) return;
    const r = host.getBoundingClientRect();
    if (r.width > 8 && r.height > 8) useEditor.getState().fit(r.width, r.height, phone);
  }, [phone, doc?.id]);

  useEffect(() => {
    paint();
  }, [doc, zoom, panX, panY, tool, selectedIds, selectedArtboardId, preview, persona, tick, snapGuides, showGrid, showGuides, paint]);

  useEffect(() => {
    const setModKeys = (e: KeyboardEvent, down: boolean) => {
      const st = useEditor.getState();
      if (e.key === "Shift") st.setKeys({ shift: down });
      if (e.key === "Alt") st.setKeys({ alt: down });
      if (e.key === "Meta") st.setKeys({ meta: down });
      if (e.key === "Control") st.setKeys({ ctrl: down });
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space") space.current = true;
      setModKeys(e, true);
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA")) return;
      const st = useEditor.getState();
      const key = e.key.toLowerCase();
      if ((e.metaKey || e.ctrlKey) && key === "z") {
        e.preventDefault();
        if (e.shiftKey) st.redo();
        else st.undo();
      }
      if ((e.metaKey || e.ctrlKey) && key === "d") {
        e.preventDefault();
        st.duplicateSelection();
      }
      if ((e.metaKey || e.ctrlKey) && key === "g") {
        e.preventDefault();
        if (e.shiftKey) st.ungroupSelection();
        else st.groupSelection();
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        st.deleteSelection();
      }
      if (e.key === "Escape") {
        if (st.preview) st.setPreview(false);
        else st.select([]);
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") space.current = false;
      setModKeys(e, false);
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
    };
  }, []);

  const worldOf = (clientX: number, clientY: number): Pt => {
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    const st = useEditor.getState();
    return { x: (clientX - r.left - st.panX) / st.zoom, y: (clientY - r.top - st.panY) / st.zoom };
  };

  const localOf = (clientX: number, clientY: number): Pt => {
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const applyPinch = (a: Pointer, b: Pointer) => {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const st = useEditor.getState();
    if (!pinchLast) {
      pinchLast = { d, m, zoom: st.zoom, panX: st.panX, panY: st.panY };
      return;
    }
    const factor = d / (pinchLast.d || 1);
    const next = clamp(pinchLast.zoom * factor, 0.04, 16);
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    const lx = m.x - r.left;
    const ly = m.y - r.top;
    const wx = (lx - pinchLast.panX) / pinchLast.zoom;
    const wy = (ly - pinchLast.panY) / pinchLast.zoom;
    st.setView({ zoom: next, panX: lx - wx * next, panY: ly - wy * next });
    gesture.current = { kind: "pinch" };
  };

  const onWheel = (e: WE) => {
    e.preventDefault();
    const st = useEditor.getState();
    const p = localOf(e.clientX, e.clientY);
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    const next = clamp(st.zoom * factor, 0.04, 16);
    const wx = (p.x - st.panX) / st.zoom;
    const wy = (p.y - st.panY) / st.zoom;
    st.setView({ zoom: next, panX: p.x - wx * next, panY: p.y - wy * next });
  };

  const onPointerDown = (e: PE<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      gesture.current = { kind: "pinch" };
      pinchLast = null;
      draft.current = null;
      paint();
      return;
    }
    if (e.button === 1 || space.current) {
      gesture.current = { kind: "pan", last: { x: e.clientX, y: e.clientY } };
      return;
    }
    const st = useEditor.getState();
    const live = st.doc;
    if (!live) return;
    const mods = liveMods();
    const raw = worldOf(e.clientX, e.clientY);
    const w = st.snapOn && !mods.nosnap ? snapPoint(live, raw, st.zoom, st.selectedIds, true) : raw;

    if (st.tool === "move" && st.selectedIds[0]) {
      const obj = findObj(live, st.selectedIds[0]);
      if (obj) {
        const h = hitHandle(obj, w, st.zoom);
        if (h === "rotate") {
          st.checkpoint("旋轉");
          gesture.current = { kind: "rotate", id: obj.id, start: structuredClone(obj), origin: objCenter(obj), startAng: Math.atan2(raw.y - objCenter(obj).y, raw.x - objCenter(obj).x) };
          return;
        }
        if (h && h !== "body") {
          st.checkpoint("縮放");
          gesture.current = { kind: "resize", id: obj.id, handle: h, start: structuredClone(obj) };
          return;
        }
      }
    }

    if (st.tool === "node") {
      const obj = st.selectedIds[0] ? findObj(live, st.selectedIds[0]) : null;
      if (obj?.type === "path") {
        const idx = hitPathNode(obj, w, st.zoom);
        if (idx >= 0) {
          st.checkpoint("節點");
          gesture.current = { kind: "node", id: obj.id, index: idx };
          return;
        }
      }
      const hit = hitTestDoc(live, w, st.zoom);
      if (hit) st.select([hit.obj.id]);
      else st.select([]);
      return;
    }

    if (st.tool === "move") {
      if (hasArtboards(live) && live.artboards) {
        for (const f of [...live.artboards].reverse()) {
          if (labelHit(f, w, st.zoom)) {
            const now = performance.now();
            const prev = lastLabelTap.current;
            if (prev && prev.id === f.id && now - prev.t < 420) {
              lastLabelTap.current = null;
              st.selectArtboard(f.id);
              setRename({ id: f.id, name: f.name });
              gesture.current = { kind: "idle" };
              return;
            }
            lastLabelTap.current = { id: f.id, t: now };
            st.selectArtboard(f.id);
            gesture.current = { kind: "artboard", id: f.id, last: w, moved: false };
            return;
          }
        }
        if (!st.selectedIds.length && st.selectedArtboardId) {
          const f = live.artboards.find((a) => a.id === st.selectedArtboardId);
          if (f) {
            const h = hitArtboardHandle(f, w, st.zoom);
            if (h) {
              st.checkpoint("調整畫板");
              gesture.current = { kind: "ab-resize", id: f.id, handle: h, start: { ...f } };
              return;
            }
          }
        }
      }
      const hit = hitTestDoc(live, w, st.zoom);
      if (hit) {
        const ids = e.shiftKey
          ? [...new Set([...st.selectedIds, hit.obj.id])]
          : st.selectedIds.includes(hit.obj.id)
            ? st.selectedIds
            : [hit.obj.id];
        st.select(ids);
        const nowDoc = useEditor.getState().doc!;
        const originals = ids.map((id) => findObj(nowDoc, id)).filter((o): o is VecObj => !!o);
        gesture.current = { kind: "move", ids, origin: raw, originals, copied: false };
      } else {
        const ab = live.artboards?.find((a) => w.x >= a.x && w.y >= a.y && w.x <= a.x + a.width && w.y <= a.y + a.height);
        if (ab) {
          const dragBoard = st.selectedArtboardId === ab.id && st.selectedIds.length === 0;
          st.selectArtboard(ab.id);
          if (dragBoard) gesture.current = { kind: "artboard", id: ab.id, last: w, moved: false };
        } else st.select([]);
      }
      return;
    }

    if (st.tool === "text") {
      const obj = makeText({ x: w.x, y: w.y, text: "文字", fontSize: st.fontSize, fontWeight: st.fontWeight, fontFamily: st.fontFamily, fill: st.fill.kind === "none" ? solid("#161618") : st.fill, width: 240 });
      st.addObject(obj);
      st.setEditingText(obj.id);
      return;
    }

    if (st.tool === "fill") {
      if (st.persona === "pixel") {
        const layerId = st.ensurePixelLayer();
        const t = pixelPaintTarget(live, layerId, w, st.selectedArtboardId);
        const color = fillColor(st.fill);
        st.checkpoint("填色", true);
        floodFill(t.key, t.width, t.height, t.local.x, t.local.y, color, st.fill.kind === "solid" ? st.fill.opacity : 1);
        st.markDirty();
        return;
      }
      const hit = hitTestDoc(live, w, st.zoom);
      if (hit) st.select([hit.obj.id]);
      st.setFill(st.fill.kind === "none" ? solid("#161618") : st.fill);
      if (!hit) st.setBackground(fillColor(st.fill));
      return;
    }

    if (st.tool === "gradient") {
      const hit = hitTestDoc(live, w, st.zoom);
      if (hit) {
        st.select([hit.obj.id]);
        st.checkpoint("漸層");
        gesture.current = { kind: "gradient", id: hit.obj.id, start: w };
      }
      return;
    }

    if (st.tool === "brush" || st.tool === "pixel-pencil" || st.tool === "eraser") {
      const layerId = st.ensurePixelLayer();
      const t = pixelPaintTarget(live, layerId, w, st.selectedArtboardId);
      st.checkpoint(st.tool === "eraser" ? "橡皮擦" : "筆刷", true);
      paintStroke(t.key, t.width, t.height, t.local, t.local, {
        size: st.brushSize,
        color: fillColor(st.fill),
        opacity: st.brushOpacity,
        hardness: st.brushHardness,
        erase: st.tool === "eraser",
        pixel: st.tool === "pixel-pencil",
      });
      gesture.current = { kind: "paint", last: w, key: t.key, w: t.width, h: t.height };
      st.nudgeTick();
      return;
    }

    if (st.tool === "pen" || st.tool === "pencil") {
      gesture.current = { kind: "pencil", points: [w] };
      draft.current = { kind: "path", points: [w], closed: false };
      paint();
      return;
    }

    if (st.tool === "rect" || st.tool === "ellipse" || st.tool === "polygon" || st.tool === "star" || st.tool === "line" || st.tool === "marquee" || st.tool === "crop" || st.tool === "slice" || st.tool === "lasso") {
      gesture.current = { kind: "shape", start: w };
      draft.current = shapeDraft(st.tool, w, w, mods.constrain, mods.center, st.polygonSides, st.rectCorner);
      paint();
    }
  };

  const onPointerMove = (e: PE<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
    const pts = [...pointers.current.values()];
    if (pts.length >= 2 || gesture.current.kind === "pinch") {
      if (pts.length >= 2) applyPinch(pts[0]!, pts[1]!);
      return;
    }
    const st = useEditor.getState();
    const live = st.doc;
    if (!live) return;
    const mods = liveMods();
    const raw = worldOf(e.clientX, e.clientY);
    const w = st.snapOn && !mods.nosnap ? snapPoint(live, raw, st.zoom, st.selectedIds, true) : raw;
    const g = gesture.current;

    if (g.kind === "pan") {
      st.setView({ panX: st.panX + e.clientX - g.last.x, panY: st.panY + e.clientY - g.last.y });
      gesture.current = { kind: "pan", last: { x: e.clientX, y: e.clientY } };
      return;
    }
    if (g.kind === "artboard") {
      const dx = raw.x - g.last.x;
      const dy = raw.y - g.last.y;
      if (!g.moved && Math.hypot(dx, dy) * st.zoom < 4) return;
      if (!g.moved) st.checkpoint("移動畫板");
      st.patchArtboardLive(g.id, dx, dy);
      gesture.current = { kind: "artboard", id: g.id, last: raw, moved: true };
      return;
    }
    if (g.kind === "ab-resize") {
      const next = applyArtboardHandle(g.start, g.handle, raw);
      st.patchArtboardFrame(g.id, { x: next.x, y: next.y, width: next.width, height: next.height });
      return;
    }
    if (g.kind === "move") {
      const ids = g.ids;
      const originals = g.originals;
      let copied = g.copied;
      if (!copied) {
        st.checkpoint("移動");
        copied = true;
        gesture.current = { ...g, copied: true };
      }
      let dx = raw.x - g.origin.x;
      let dy = raw.y - g.origin.y;
      if (mods.constrain) {
        const c = constrain45(dx, dy);
        dx = c.x;
        dy = c.y;
      }
      let guides: { axis: "x" | "y"; at: number }[] = [];
      if (st.snapOn && !mods.nosnap) {
        const translated = originals.map((o) => translateObj(o, dx, dy));
        const u = unionBounds(translated.map(objBounds));
        const snapped = snapBounds(live, u, st.zoom, ids, true);
        dx += snapped.bounds.x - u.x;
        dy += snapped.bounds.y - u.y;
        guides = snapped.guides;
      }
      st.setSnapGuides(guides);
      const byId = new Map(originals.map((o) => [o.id, o]));
      st.patchLive((o) => {
        const src = byId.get(o.id);
        return src ? translateObj(src, dx, dy) : o;
      });
      return;
    }
    if (g.kind === "resize") {
      const next = resizeObj(g.start, g.handle, w, mods.constrain);
      st.patchLive((o) => (o.id === g.id ? next : o));
      return;
    }
    if (g.kind === "rotate") {
      const ang = (Math.atan2(raw.y - g.origin.y, raw.x - g.origin.x) - g.startAng) * (180 / Math.PI);
      st.patchLive((o) => (o.id === g.id ? { ...o, rotation: g.start.rotation + ang } : o));
      return;
    }
    if (g.kind === "shape") {
      draft.current = shapeDraft(st.tool, g.start, w, mods.constrain, mods.center, st.polygonSides, st.rectCorner);
      paint();
      return;
    }
    if (g.kind === "pencil") {
      const last = g.points[g.points.length - 1]!;
      const next = st.tool === "pencil" ? stabilizePoint(last, w, st.pencilStab) : w;
      if (dist(last, next) < 1 / st.zoom) return;
      const points = [...g.points, next];
      gesture.current = { kind: "pencil", points };
      draft.current = { kind: "path", points, closed: false };
      paint();
      return;
    }
    if (g.kind === "paint") {
      const t = pixelPaintTarget(live, g.key.split("::")[0]!, w, st.selectedArtboardId);
      paintStroke(g.key, g.w, g.h, { x: g.last.x - (live.artboards?.find((a) => a.id === t.artboardId)?.x ?? 0), y: g.last.y - (live.artboards?.find((a) => a.id === t.artboardId)?.y ?? 0) }, t.local, {
        size: st.brushSize,
        color: fillColor(st.fill),
        opacity: st.brushOpacity,
        hardness: st.brushHardness,
        erase: st.tool === "eraser",
        pixel: st.tool === "pixel-pencil",
      });
      gesture.current = { ...g, last: w };
      st.nudgeTick();
      return;
    }
    if (g.kind === "node") {
      const obj = findObj(live, g.id);
      if (obj?.type === "path" && g.index < 0) {
        const next = sculptPath(obj, raw, 28 / st.zoom);
        st.patchLive((o) => (o.id === g.id ? next : o));
        return;
      }
      st.patchLive((o) => {
        if (o.id !== g.id || o.type !== "path") return o;
        return { ...o, points: o.points.map((p, i) => (i === g.index ? { ...p, x: w.x, y: w.y } : p)) };
      });
      return;
    }
    if (g.kind === "gradient") {
      const ang = (Math.atan2(raw.y - g.start.y, raw.x - g.start.x) * 180) / Math.PI;
      const a = fillColor(st.fill);
      const b = st.stroke.color;
      st.patchLive((o) =>
        o.id === g.id
          ? { ...o, fill: { kind: "linear", angle: ang, stops: [{ offset: 0, color: a, opacity: 1 }, { offset: 1, color: b, opacity: 1 }] } }
          : o,
      );
    }
  };

  const onPointerUp = (e: PE<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2 && gesture.current.kind === "pinch") {
      pinchLast = null;
      gesture.current = { kind: "idle" };
      return;
    }
    const st = useEditor.getState();
    const g = gesture.current;
    const d = draft.current;
    if (g.kind === "shape" && d) commitDraft(st.doc, d, st);
    if (g.kind === "pencil" && g.points.length > 1) {
      const first = g.points[0]!;
      const last = g.points[g.points.length - 1]!;
      const autoClose = st.tool === "pencil" && (st.pencilClose || dist(first, last) < 14 / st.zoom);
      const ink = st.stroke.width > 0 ? st.stroke : mkStroke(fillColor(st.fill), 2);
      const useSmooth = st.tool === "pen" ? st.penMode !== "sharp" : st.penMode === "curve";
      const points = useSmooth ? smoothPoints(g.points, autoClose) : g.points.map((p) => ({ x: p.x, y: p.y }));
      st.addObject(makePath({ points, closed: autoClose, fill: autoClose ? st.fill : noneFill(), stroke: ink }));
    }
    if (g.kind === "move") {
      const live = useEditor.getState();
      if (live.doc && hasArtboards(live.doc)) live.patchLive((o) => (g.ids.includes(o.id) ? rehomeObject(o, live.doc!) : o));
      live.markDirty();
    }
    if (g.kind === "artboard" && g.moved) st.markDirty();
    if (g.kind === "ab-resize" || g.kind === "paint" || g.kind === "resize" || g.kind === "rotate" || g.kind === "node" || g.kind === "gradient") st.markDirty();
    st.setSnapGuides([]);
    draft.current = null;
    gesture.current = { kind: "idle" };
    paint();
  };

  const editing = editingTextId && doc ? findObj(doc, editingTextId) : null;
  const renameBoard = rename && doc?.artboards?.find((a) => a.id === rename.id);
  const waiting = status === "loading" || !doc;

  return (
    <div ref={hostRef} data-canvas-host className="relative min-h-0 flex-1 touch-none bg-paste">
      <canvas
        ref={canvasRef}
        className="block size-full touch-none"
        onWheel={waiting ? undefined : onWheel}
        onPointerDown={waiting ? undefined : onPointerDown}
        onPointerMove={waiting ? undefined : onPointerMove}
        onPointerUp={waiting ? undefined : onPointerUp}
        onPointerCancel={waiting ? undefined : onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />
      {waiting ? (
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center text-sm text-muted">開啟中…</div>
      ) : null}
      {renameBoard ? (
        <input
          autoFocus
          data-testid="artboard-rename"
          value={rename!.name}
          className="absolute h-7 rounded-sm border border-border bg-surface px-1.5 text-xs text-fg outline-none"
          style={{
            left: renameBoard.x * zoom + panX,
            top: renameBoard.y * zoom + panY - 28,
            width: Math.max(96, Math.min(240, renameBoard.width * zoom * 0.4)),
          }}
          onChange={(e) => setRename({ id: renameBoard.id, name: e.target.value })}
          onBlur={() => {
            const next = rename!.name.trim();
            if (next && next !== renameBoard.name) useEditor.getState().renameArtboard(renameBoard.id, next);
            setRename(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === "Escape") (e.target as HTMLInputElement).blur();
          }}
        />
      ) : null}
      {editing && editing.type === "text" ? (
        <textarea
          autoFocus
          defaultValue={editing.text}
          className="absolute resize-none bg-transparent p-0 text-ink outline-none"
          style={{
            left: editing.x * zoom + panX,
            top: editing.y * zoom + panY,
            width: Math.max(80, editing.width * zoom),
            height: Math.max(32, editing.fontSize * editing.lineHeight * 2 * zoom),
            fontFamily: editing.fontFamily,
            fontSize: editing.fontSize * zoom,
            fontWeight: editing.fontWeight,
            lineHeight: editing.lineHeight,
            color: editing.fill.kind === "solid" ? editing.fill.color : "#161618",
          }}
          onBlur={(e) => {
            const text = e.target.value;
            useEditor.getState().updateObjects("文字", (o) => (o.id === editing.id && o.type === "text" ? { ...o, text } : o));
            useEditor.getState().setEditingText(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") (e.target as HTMLTextAreaElement).blur();
          }}
        />
      ) : null}
    </div>
  );
}

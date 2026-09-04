import { useCallback, useEffect, useRef, useState, type PointerEvent as PE, type WheelEvent as WE } from "react";
import { toast } from "sonner";
import { useWorkspaceLayout, isPhoneWidth, fitCanvas } from "@/components/editor/use-layout";
import { ObjectMenu } from "@/components/editor/object-menu";
import { SiteOverlay } from "@/components/editor/site-overlay";
import { composeCrop, cropFromBox } from "@/lib/design/assets";
import { findObject } from "@/lib/commands/walk";
import { hasArtboards, labelHit, rehomeObject, unionFrames } from "@/lib/documents/artboards";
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
import type { Artboard, Fill, FolioDoc, TextObj, VecObj } from "@/lib/documents/types";
import { drawWorkspace, shapeDraft, type Draft } from "@/lib/editor/draw";
import {
  applyArtboardHandle,
  hitArtboardHandle,
  hitBoundsHandle,
  hitHandle,
  hitPathNode,
  hitTestDoc,
  type Handle,
} from "@/lib/editor/hit-test";
import {
  dist,
  objBounds,
  objCenter,
  objWorldBounds,
  keepRatioFor,
  intersectBounds,
  resizeObj,
  rotateObjAround,
  rotatePt,
  scaleManyFromHandle,
  snapAngleDeg,
  translateObj,
  unionBounds,
  type Bounds,
  type Pt,
} from "@/lib/editor/geometry";
import { liveMods, useEditor } from "@/lib/editor/store";
import { constrain45, snapBounds, snapPoint, snapResizedBounds, type SnapGuide } from "@/lib/editor/snap";
import { sculptPath, smoothPoints, stabilizePoint } from "@/lib/editor/path-edit";
import { floodFill, paintStroke, samplePixelColor } from "@/lib/editor/pixel-bank";
import { pixelPaintTarget } from "@/lib/editor/pixel-target";
import { capturePinch, clientToWorld, pinchView, shouldCancelDrawForPinch, zoomAt, clampView, type PinchStart } from "@/lib/editor/coords";
import { HOLD_MS, isDoubleTap, movedPastThreshold, type TapStamp } from "@/lib/editor/touch";
import { subscribeCanvasPaint, requestCanvasPaint } from "@/lib/editor/paint-bus";
import { marqueeTooSmall, objectsInPolygon, objectsInRect } from "@/lib/editor/select";
import { sourceOfArtboard } from "@/lib/site/source";
import { isTypingTarget, matchHotkey } from "@/lib/editor/shortcuts";
import { runHotkey } from "@/lib/editor/run-hotkey";
import type { MeasureHud } from "@/lib/editor/measure";
import { isAutoHeight, layoutTextObj, panToRevealBox, textBoxHeight } from "@/lib/editor/text-layout";

type Pointer = { id: number; x: number; y: number };

type Gesture =
  | { kind: "idle" }
  | { kind: "pinch" }
  | { kind: "pan"; last: Pt }
  | { kind: "move"; ids: string[]; origin: Pt; originals: VecObj[]; copied: boolean; startClient: Pt; pointerType: string }
  | { kind: "artboard"; id: string; last: Pt; moved: boolean; startClient: Pt; pointerType: string }
  | { kind: "ab-resize"; id: string; handle: Handle; start: Artboard }
  | { kind: "resize"; ids: string[]; handle: Handle; starts: VecObj[]; box: Bounds }
  | { kind: "rotate"; ids: string[]; starts: VecObj[]; origin: Pt; startAng: number }
  | { kind: "shape"; start: Pt; startClient: Pt; pointerType: string }
  | { kind: "pencil"; points: Pt[] }
  | { kind: "paint"; last: Pt; key: string; w: number; h: number }
  | { kind: "node"; id: string; index: number }
  | { kind: "gradient"; id: string; start: Pt }
  | { kind: "lasso"; points: Pt[] }
  | { kind: "crop"; id: string; start: Pt; startClient: Pt; pointerType: string };

function findObj(doc: FolioDoc, id: string): VecObj | null {
  return findObject(doc, id)?.obj ?? null;
}

function mapDoc(doc: FolioDoc, map: (o: VecObj) => VecObj): FolioDoc {
  return {
    ...doc,
    layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: mapObjectTreeFrom(l.objects, map) } : l)),
  };
}

function mapObjectTreeFrom(objects: VecObj[], map: (o: VecObj) => VecObj): VecObj[] {
  return objects.map((obj) => {
    const next = map(obj);
    if (next.type === "group") {
      const same = obj.type === "group" && next.children === obj.children;
      return { ...next, children: same ? mapObjectTreeFrom(obj.children, map) : next.children };
    }
    return next;
  });
}

function fillColor(fill: Fill) {
  if (fill.kind === "solid") return fill.color;
  if (fill.kind === "linear" || fill.kind === "radial") return fill.stops[0]?.color ?? "#161618";
  return "#161618";
}

function pointerKind(e: { pointerType?: string }): "fine" | "coarse" {
  return e.pointerType === "touch" ? "coarse" : "fine";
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
  const lastLabelTap = useRef<TapStamp | null>(null);
  const lastObjTap = useRef<TapStamp | null>(null);
  const lastEmptyTap = useRef<TapStamp | null>(null);
  const pinchRef = useRef<PinchStart | null>(null);
  const hold = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdOrigin = useRef<{ x: number; y: number } | null>(null);
  const overlayMap = useRef<((o: VecObj) => VecObj) | null>(null);
  const guidesRef = useRef<SnapGuide[]>([]);
  const measureRef = useRef<MeasureHud | null>(null);
  const { phone } = useWorkspaceLayout();
  const [rename, setRename] = useState<{ id: string; name: string } | null>(null);
  const [menu, setMenu] = useState<{ x: number; y: number; ids: string[] } | null>(null);

  const status = useEditor((s) => s.status);
  const docId = useEditor((s) => s.doc?.id);
  const doc = useEditor((s) => s.doc);
  const preview = useEditor((s) => s.preview);
  const editingTextId = useEditor((s) => s.editingTextId);
  const overlayActive = Boolean(editingTextId) || Boolean(rename);
  const zoom = useEditor((s) => (overlayActive ? s.zoom : 0)) || useEditor.getState().zoom;
  const panX = useEditor((s) => (overlayActive ? s.panX : 0)) || useEditor.getState().panX;
  const panY = useEditor((s) => (overlayActive ? s.panY : 0)) || useEditor.getState().panY;

  const paint = useCallback(() => {
    const canvas = canvasRef.current;
    const host = hostRef.current;
    const st = useEditor.getState();
    const live = st.proposalPreview && st.proposalDoc ? st.proposalDoc : st.doc;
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
    const mapped = overlayMap.current ? mapDoc(live, overlayMap.current) : live;
    const nodeObj = st.tool === "node" && st.selectedIds[0] ? findObj(mapped, st.selectedIds[0]) : null;
    const nodePoints = nodeObj?.type === "path" ? nodeObj.points.map((p) => ({ x: p.x, y: p.y })) : null;
    drawWorkspace(
      ctx,
      mapped,
      { zoom: st.zoom, panX: st.panX, panY: st.panY, cssW, cssH, dpr },
      {
        selectedIds: st.selectedIds,
        selectedArtboardId: st.selectedArtboardId,
        draft: draft.current,
        showSlices: st.persona === "export",
        preview: st.preview,
        nodePoints,
        snapGuides: guidesRef.current,
        showGrid: st.showGrid,
        showGuides: st.showGuides,
        measure: measureRef.current,
        handlePx: phone ? 14 : 8,
        editingTextId: st.editingTextId,
      },
    );
  }, [phone]);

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
  }, [paint, docId, status]);

  useEffect(() => {
    fitted.current = false;
  }, [docId, phone]);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !docId) return;
    const r = host.getBoundingClientRect();
    if (r.width > 8 && r.height > 8) useEditor.getState().fit(r.width, r.height, phone);
  }, [phone, docId]);

  useEffect(() => {
    if (!editingTextId) return;
    const host = hostRef.current;
    if (!host) return;
    const reveal = () => {
      const st = useEditor.getState();
      const obj = st.doc ? findObj(st.doc, editingTextId) : null;
      if (!obj || obj.type !== "text") return;
      const r = host.getBoundingClientRect();
      const box = { x: obj.x, y: obj.y, width: obj.width, height: textBoxHeight(obj) };
      const next = panToRevealBox(box, { zoom: st.zoom, panX: st.panX, panY: st.panY }, r.width, r.height, 20);
      if (next) st.setView(next);
    };
    reveal();
    const vv = window.visualViewport;
    vv?.addEventListener("resize", reveal);
    vv?.addEventListener("scroll", reveal);
    return () => {
      vv?.removeEventListener("resize", reveal);
      vv?.removeEventListener("scroll", reveal);
    };
  }, [editingTextId]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const wheel = (ev: WheelEvent) => {
      ev.preventDefault();
      onWheel(ev as unknown as WE);
    };
    canvas.addEventListener("wheel", wheel, { passive: false });
    return () => canvas.removeEventListener("wheel", wheel);
  });

  useEffect(() => {
    let raf = 0;
    let dirty = true;
    const mark = () => {
      dirty = true;
    };
    const unsubStore = useEditor.subscribe(mark);
    const unsubPaint = subscribeCanvasPaint(mark);
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (!dirty) return;
      dirty = false;
      paint();
    };
    raf = requestAnimationFrame(loop);
    return () => {
      cancelAnimationFrame(raf);
      unsubStore();
      unsubPaint();
    };
  }, [paint]);

  useEffect(() => {
    const setModKeys = (e: KeyboardEvent, down: boolean) => {
      const st = useEditor.getState();
      if (e.key === "Shift") st.setKeys({ shift: down });
      if (e.key === "Alt") st.setKeys({ alt: down });
      if (e.key === "Meta") st.setKeys({ meta: down });
      if (e.key === "Control") st.setKeys({ ctrl: down });
    };
    const down = (e: KeyboardEvent) => {
      if (e.code === "Space" && !isTypingTarget(e.target)) space.current = true;
      setModKeys(e, true);
      if (isTypingTarget(e.target) && e.key !== "Escape") return;
      const st = useEditor.getState();
      if ((st.helpOpen || st.paletteOpen) && e.key !== "Escape") {
        const peek = matchHotkey(e, st.persona);
        if (peek?.kind !== "help" && peek?.kind !== "palette") return;
      }
      const action = matchHotkey(e, st.persona);
      if (!action) return;
      e.preventDefault();
      runHotkey(action);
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

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith("image/") || /\.svg$/i.test(f.name));
      if (!files.length) return;
      e.preventDefault();
      void useEditor.getState().importImages(files, undefined, "paste");
    };
    window.addEventListener("paste", onPaste);
    return () => window.removeEventListener("paste", onPaste);
  }, []);

  const clearHold = () => {
    if (hold.current) {
      clearTimeout(hold.current);
      hold.current = null;
    }
    holdOrigin.current = null;
  };

  const worldOf = (clientX: number, clientY: number): Pt => {
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    const st = useEditor.getState();
    return clientToWorld({ x: clientX, y: clientY }, r, st);
  };

  const localOf = (clientX: number, clientY: number): Pt => {
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    return { x: clientX - r.left, y: clientY - r.top };
  };

  const commitView = (next: { zoom: number; panX: number; panY: number }) => {
    const host = hostRef.current;
    const st = useEditor.getState();
    const r = host?.getBoundingClientRect();
    if (!st.doc || !r || r.width < 8) {
      st.setView(next);
      return;
    }
    st.setView(clampView(next, unionFrames(st.doc), r.width, r.height));
  };

  const applyPinch = (a: Pointer, b: Pointer) => {
    const host = hostRef.current!;
    const r = host.getBoundingClientRect();
    const st = useEditor.getState();
    if (!pinchRef.current) {
      pinchRef.current = capturePinch({ x: a.x, y: a.y }, { x: b.x, y: b.y }, st);
      return;
    }
    commitView(pinchView(pinchRef.current, { x: a.x, y: a.y }, { x: b.x, y: b.y }, r));
    gesture.current = { kind: "pinch" };
  };

  const onWheel = (e: WE) => {
    e.preventDefault();
    const st = useEditor.getState();
    const p = localOf(e.clientX, e.clientY);
    const factor = e.deltaY > 0 ? 0.92 : 1.08;
    commitView(zoomAt(p, st, st.zoom * factor));
  };

  const onPointerDown = (e: PE<HTMLCanvasElement>) => {
    if (e.button === 2) return;
    e.preventDefault();
    setMenu(null);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* untrusted or already captured */
    }
    pointers.current.set(e.pointerId, { id: e.pointerId, x: e.clientX, y: e.clientY });
    if (pointers.current.size >= 2) {
      overlayMap.current = null;
      draft.current = null;
      clearHold();
      pinchRef.current = null;
      gesture.current = { kind: "pinch" };
      if (shouldCancelDrawForPinch(pointers.current.size, true)) paint();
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

    if (st.tool === "move" && st.selectedIds.length) {
      const selected = st.selectedIds.map((id) => findObj(live, id)).filter((o): o is VecObj => !!o && !o.locked);
      const pk = pointerKind(e);
      if (selected.length === 1) {
        const obj = selected[0]!;
        const h = hitHandle(obj, raw, st.zoom, pk);
        if (h === "rotate") {
          st.checkpoint("旋轉");
          const origin = objCenter(obj);
          gesture.current = {
            kind: "rotate",
            ids: [obj.id],
            starts: [structuredClone(obj)],
            origin,
            startAng: Math.atan2(raw.y - origin.y, raw.x - origin.x),
          };
          return;
        }
        if (h && h !== "body" && h !== "node") {
          st.checkpoint("縮放");
          gesture.current = {
            kind: "resize",
            ids: [obj.id],
            handle: h,
            starts: [structuredClone(obj)],
            box: objBounds(obj),
          };
          return;
        }
      } else if (selected.length > 1) {
        const box = unionBounds(selected.map(objWorldBounds));
        const h = hitBoundsHandle(box, raw, st.zoom, pk);
        if (h === "rotate") {
          st.checkpoint("旋轉");
          const origin = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
          gesture.current = {
            kind: "rotate",
            ids: selected.map((o) => o.id),
            starts: selected.map((o) => structuredClone(o)),
            origin,
            startAng: Math.atan2(raw.y - origin.y, raw.x - origin.x),
          };
          return;
        }
        if (h) {
          st.checkpoint("縮放");
          gesture.current = {
            kind: "resize",
            ids: selected.map((o) => o.id),
            handle: h,
            starts: selected.map((o) => structuredClone(o)),
            box,
          };
          return;
        }
      }
    }

    if (st.tool === "node") {
      const obj = st.selectedIds[0] ? findObj(live, st.selectedIds[0]) : null;
      if (obj?.type === "path") {
        const idx = hitPathNode(obj, raw, st.zoom);
        if (idx >= 0) {
          st.checkpoint("節點");
          gesture.current = { kind: "node", id: obj.id, index: idx };
          return;
        }
      }
      const hit = hitTestDoc(live, raw, st.zoom);
      if (hit) st.select([hit.obj.id]);
      else st.select([]);
      return;
    }

    if (st.tool === "move") {
      if (hasArtboards(live) && live.artboards) {
        for (const f of [...live.artboards].reverse()) {
          if (labelHit(f, raw, st.zoom)) {
            const now = performance.now();
            const prev = lastLabelTap.current;
            if (prev && prev.id === f.id && now - prev.t < 420) {
              lastLabelTap.current = null;
              st.selectArtboard(f.id);
              setRename({ id: f.id, name: f.name });
              gesture.current = { kind: "idle" };
              return;
            }
            lastLabelTap.current = { id: f.id, t: now, x: e.clientX, y: e.clientY };
            st.selectArtboard(f.id);
            gesture.current = { kind: "artboard", id: f.id, last: raw, moved: false, startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType };
            return;
          }
        }
        if (!st.selectedIds.length && st.selectedArtboardId) {
          const f = live.artboards.find((a) => a.id === st.selectedArtboardId);
          if (f) {
            const h = hitArtboardHandle(f, raw, st.zoom);
            if (h) {
              st.checkpoint("調整畫板");
              gesture.current = { kind: "ab-resize", id: f.id, handle: h, start: { ...f } };
              return;
            }
          }
        }
      }
      const hit = hitTestDoc(live, raw, st.zoom);
      if (hit) {
        if (e.shiftKey) {
          st.select([hit.obj.id], true);
        } else if (!st.selectedIds.includes(hit.obj.id)) {
          st.select([hit.obj.id]);
        }
        const ids = useEditor.getState().selectedIds;
        if (!ids.length) {
          gesture.current = { kind: "idle" };
          return;
        }
        if (hit.obj.locked) {
          gesture.current = { kind: "idle" };
          return;
        }
        const nowDoc = useEditor.getState().doc!;
        const originals = ids.map((id) => findObj(nowDoc, id)).filter((o): o is VecObj => !!o && !o.locked);
        gesture.current = {
          kind: "move",
          ids: originals.map((o) => o.id),
          origin: raw,
          originals,
          copied: false,
          startClient: { x: e.clientX, y: e.clientY },
          pointerType: e.pointerType,
        };
        holdOrigin.current = { x: e.clientX, y: e.clientY };
        hold.current = setTimeout(() => {
          hold.current = null;
          if (gesture.current.kind !== "move" || gesture.current.copied) return;
          setMenu({ x: e.clientX, y: e.clientY, ids });
          overlayMap.current = null;
          measureRef.current = null;
          gesture.current = { kind: "idle" };
        }, HOLD_MS);
      } else {
        const ab = live.artboards?.find((a) => raw.x >= a.x && raw.y >= a.y && raw.x <= a.x + a.width && raw.y <= a.y + a.height);
        if (ab) st.selectArtboard(ab.id);
        else st.select([]);
        gesture.current = { kind: "shape", start: raw, startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType };
        draft.current = { kind: "marquee", x: raw.x, y: raw.y, width: 0, height: 0 };
      }
      return;
    }

    if (st.tool === "text") {
      const existing = hitTestDoc(live, raw, st.zoom);
      if (existing?.obj.type === "text" && !existing.obj.locked) {
        st.select([existing.obj.id]);
        st.setEditingText(existing.obj.id);
        return;
      }
      const obj = makeText({ x: w.x, y: w.y, text: "文字", fontSize: st.fontSize, fontWeight: st.fontWeight, fontFamily: st.fontFamily, fill: st.fill.kind === "none" ? solid("#161618") : st.fill, width: 240 });
      st.addObject(obj);
      st.setEditingText(obj.id);
      return;
    }

    if (st.tool === "fill") {
      const layerId = live.layers.find((l) => l.kind === "pixel" && l.visible)?.id ?? st.activeLayerId;
      const t = pixelPaintTarget(live, layerId || "px", w, st.selectedArtboardId);
      const board = live.artboards?.find((a) => a.id === t.artboardId) ?? null;
      const source = sourceOfArtboard(live, board);
      if (source?.mode === "snapshot") {
        const sampled = samplePixelColor(t.key, t.local.x, t.local.y);
        if (sampled) {
          st.setFill(solid(sampled));
          toast.message(`已取色 ${sampled}`);
          return;
        }
      }
      if (st.persona === "pixel") {
        const ensured = st.ensurePixelLayer();
        const target = pixelPaintTarget(live, ensured, w, st.selectedArtboardId);
        const color = fillColor(st.fill);
        st.checkpoint("填色", true);
        floodFill(target.key, target.width, target.height, target.local.x, target.local.y, color, st.fill.kind === "solid" ? st.fill.opacity : 1);
        st.markDirty();
        return;
      }
      const hit = hitTestDoc(live, raw, st.zoom);
      if (hit) st.select([hit.obj.id]);
      st.setFill(st.fill.kind === "none" ? solid("#161618") : st.fill);
      if (!hit) st.setBackground(fillColor(st.fill));
      return;
    }

    if (st.tool === "gradient") {
      const hit = hitTestDoc(live, raw, st.zoom);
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
      requestCanvasPaint();
      return;
    }

    if (st.tool === "pen" || st.tool === "pencil") {
      gesture.current = { kind: "pencil", points: [w] };
      draft.current = { kind: "path", points: [w], closed: false };
      paint();
      return;
    }

    if (st.tool === "crop") {
      const hit = hitTestDoc(live, raw, st.zoom);
      const selected = st.selectedIds[0] ? findObj(live, st.selectedIds[0]) : null;
      const img =
        hit?.obj.type === "image" ? hit.obj : selected?.type === "image" ? selected : null;
      if (!img || img.type !== "image") {
        toast.message("選一張圖片後再裁切。裁切只改檢視範圍，可還原。");
        gesture.current = { kind: "idle" };
        return;
      }
      if (!st.selectedIds.includes(img.id)) st.select([img.id]);
      gesture.current = { kind: "crop", id: img.id, start: w, startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType };
      draft.current = { kind: "marquee", x: w.x, y: w.y, width: 0, height: 0 };
      paint();
      return;
    }

    if (st.tool === "lasso") {
      gesture.current = { kind: "lasso", points: [w] };
      draft.current = { kind: "path", points: [w], closed: true };
      paint();
      return;
    }

    if (st.tool === "rect" || st.tool === "ellipse" || st.tool === "polygon" || st.tool === "star" || st.tool === "line" || st.tool === "marquee" || st.tool === "slice") {
      gesture.current = { kind: "shape", start: w, startClient: { x: e.clientX, y: e.clientY }, pointerType: e.pointerType };
      draft.current = shapeDraft(st.tool, w, w, mods.constrain, mods.center, st.polygonSides, st.rectCorner);
      paint();
    }
  };

  const onPointerMove = (e: PE<HTMLCanvasElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    if (hold.current && holdOrigin.current) {
      if (movedPastThreshold(holdOrigin.current, { x: e.clientX, y: e.clientY }, e.pointerType)) clearHold();
    }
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
      commitView({
        zoom: st.zoom,
        panX: st.panX + e.clientX - g.last.x,
        panY: st.panY + e.clientY - g.last.y,
      });
      gesture.current = { kind: "pan", last: { x: e.clientX, y: e.clientY } };
      return;
    }
    if (g.kind === "artboard") {
      if (!g.moved && !movedPastThreshold(g.startClient, { x: e.clientX, y: e.clientY }, g.pointerType)) return;
      const dx = raw.x - g.last.x;
      const dy = raw.y - g.last.y;
      if (!g.moved) st.checkpoint("移動畫板");
      st.patchArtboardLive(g.id, dx, dy);
      gesture.current = { kind: "artboard", id: g.id, last: raw, moved: true, startClient: g.startClient, pointerType: g.pointerType };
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
        if (!movedPastThreshold(g.startClient, { x: e.clientX, y: e.clientY }, g.pointerType)) return;
        clearHold();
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
        const u = unionBounds(translated.map(objWorldBounds));
        const snapped = snapBounds(live, u, st.zoom, ids, true);
        dx += snapped.bounds.x - u.x;
        dy += snapped.bounds.y - u.y;
        guides = snapped.guides;
      }
      guidesRef.current = guides;
      const byId = new Map(originals.map((o) => [o.id, o]));
      overlayMap.current = (o) => {
        const src = byId.get(o.id);
        return src ? translateObj(src, dx, dy) : o;
      };
      const u = unionBounds(originals.map((o) => objWorldBounds(translateObj(o, dx, dy))));
      measureRef.current = { kind: "delta", dx, dy, at: { x: u.x + u.width / 2, y: u.y + u.height } };
      paint();
      return;
    }
    if (g.kind === "resize") {
      if (g.starts.some((o) => o.locked)) return;
      if (g.starts.length === 1) {
        const start = g.starts[0]!;
        const local =
          start.rotation && g.handle !== "start" && g.handle !== "end"
            ? rotatePt(w, objCenter(start), (-start.rotation * Math.PI) / 180)
            : w;
        const keep = keepRatioFor(start, mods.constrain);
        const next = resizeObj(start, g.handle, local, keep, mods.center);
        overlayMap.current = (o) => (o.id === start.id ? next : o);
        let box = objWorldBounds(next);
        if (st.snapOn && !mods.nosnap && !start.rotation) {
          const snapped = snapResizedBounds(box, g.handle, live, st.zoom, [start.id]);
          if (snapped.guides.length) {
            overlayMap.current = (o) => (o.id === start.id ? resizeObj(start, g.handle, {
              x: g.handle.includes("w") ? snapped.bounds.x : snapped.bounds.x + snapped.bounds.width,
              y: g.handle.includes("n") ? snapped.bounds.y : snapped.bounds.y + snapped.bounds.height,
            }, keep, mods.center) : o);
            box = snapped.bounds;
            guidesRef.current = snapped.guides;
          }
        }
        measureRef.current = { kind: "size", width: box.width, height: box.height, at: { x: box.x + box.width / 2, y: box.y + box.height } };
      } else {
        const keep = g.starts.every((o) => o.type === "image") ? !mods.constrain : mods.constrain;
        let nexts = scaleManyFromHandle(g.starts, g.box, g.handle, w, keep, mods.center);
        let box = unionBounds(nexts.map(objWorldBounds));
        if (st.snapOn && !mods.nosnap) {
          const snapped = snapResizedBounds(box, g.handle, live, st.zoom, g.ids);
          if (snapped.guides.length) {
            nexts = scaleManyFromHandle(
              g.starts,
              g.box,
              g.handle,
              {
                x: g.handle.includes("w") ? snapped.bounds.x : snapped.bounds.x + snapped.bounds.width,
                y: g.handle.includes("n") ? snapped.bounds.y : snapped.bounds.y + snapped.bounds.height,
              },
              keep,
              mods.center,
            );
            box = snapped.bounds;
            guidesRef.current = snapped.guides;
          }
        }
        const byId = new Map(nexts.map((o) => [o.id, o]));
        overlayMap.current = (o) => byId.get(o.id) ?? o;
        measureRef.current = { kind: "size", width: box.width, height: box.height, at: { x: box.x + box.width / 2, y: box.y + box.height } };
      }
      paint();
      return;
    }
    if (g.kind === "rotate") {
      let ang = (Math.atan2(raw.y - g.origin.y, raw.x - g.origin.x) - g.startAng) * (180 / Math.PI);
      if (mods.constrain) {
        const abs = snapAngleDeg((g.starts[0]?.rotation ?? 0) + ang);
        ang = abs - (g.starts[0]?.rotation ?? 0);
      }
      if (g.starts.length === 1) {
        const start = g.starts[0]!;
        overlayMap.current = (o) => (o.id === start.id ? { ...start, rotation: start.rotation + ang } : o);
      } else {
        const byId = new Map(g.starts.map((o) => [o.id, rotateObjAround(o, g.origin, ang)]));
        overlayMap.current = (o) => byId.get(o.id) ?? o;
      }
      measureRef.current = { kind: "angle", deg: (g.starts[0]?.rotation ?? 0) + ang, at: g.origin };
      paint();
      return;
    }
    if (g.kind === "shape") {
      if (!movedPastThreshold(g.startClient, { x: e.clientX, y: e.clientY }, g.pointerType)) return;
      const marquee = st.tool === "move" || st.tool === "marquee";
      draft.current = shapeDraft(
        st.tool,
        g.start,
        w,
        marquee ? false : mods.constrain,
        marquee ? false : mods.center,
        st.polygonSides,
        st.rectCorner,
      );
      const d = draft.current;
      if (d && "width" in d) {
        measureRef.current = { kind: "size", width: d.width, height: d.height, at: { x: d.x + d.width / 2, y: d.y + d.height } };
      } else if (d && d.kind === "line") {
        measureRef.current = {
          kind: "size",
          width: Math.abs(d.x2 - d.x),
          height: Math.abs(d.y2 - d.y),
          at: { x: (d.x + d.x2) / 2, y: Math.max(d.y, d.y2) },
        };
      }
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
      requestCanvasPaint();
      return;
    }
    if (g.kind === "lasso") {
      const last = g.points[g.points.length - 1]!;
      if (dist(last, w) < 2 / st.zoom) return;
      const points = [...g.points, w];
      gesture.current = { kind: "lasso", points };
      draft.current = { kind: "path", points, closed: true };
      paint();
      return;
    }
    if (g.kind === "crop") {
      const img = findObj(live, g.id);
      if (!img || img.type !== "image") return;
      const x = Math.min(g.start.x, w.x);
      const y = Math.min(g.start.y, w.y);
      let width = Math.abs(w.x - g.start.x);
      let height = Math.abs(w.y - g.start.y);
      if (mods.constrain) {
        const s = Math.min(width, height);
        width = s;
        height = s;
      }
      const hit = intersectBounds({ x, y, width, height }, objBounds(img));
      draft.current = hit ? { kind: "marquee", ...hit } : { kind: "marquee", x, y, width, height };
      paint();
      return;
    }
    if (g.kind === "node") {
      const obj = findObj(live, g.id);
      if (obj?.type === "path" && g.index < 0) {
        const next = sculptPath(obj, raw, 28 / st.zoom);
        overlayMap.current = (o) => (o.id === g.id ? next : o);
        paint();
        return;
      }
      overlayMap.current = (o) => {
        if (o.id !== g.id || o.type !== "path") return o;
        return { ...o, points: o.points.map((p, i) => (i === g.index ? { ...p, x: w.x, y: w.y } : p)) };
      };
      paint();
      return;
    }
    if (g.kind === "gradient") {
      const ang = (Math.atan2(raw.y - g.start.y, raw.x - g.start.x) * 180) / Math.PI;
      const a = fillColor(st.fill);
      const b = st.stroke.color;
      overlayMap.current = (o) =>
        o.id === g.id
          ? { ...o, fill: { kind: "linear", angle: ang, stops: [{ offset: 0, color: a, opacity: 1 }, { offset: 1, color: b, opacity: 1 }] } }
          : o;
      paint();
    }
  };

  const onPointerUp = (e: PE<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    clearHold();
    if (pointers.current.size < 2 && gesture.current.kind === "pinch") {
      pinchRef.current = null;
      gesture.current = { kind: "idle" };
      return;
    }
    const st = useEditor.getState();
    const g = gesture.current;
    const d = draft.current;
    const tap: TapStamp = { id: "", t: performance.now(), x: e.clientX, y: e.clientY };
    if (overlayMap.current && st.doc && !(g.kind === "move" && !g.copied)) {
      const map = overlayMap.current;
      overlayMap.current = null;
      st.patchLive(map);
    }
    if (g.kind === "shape" && d) {
      if (d.kind === "marquee") {
        if (!marqueeTooSmall(d, st.zoom) && st.doc) {
          const extra = objectsInRect(st.doc, d, d.mode ?? "intersect");
          st.select(liveMods().constrain ? [...new Set([...st.selectedIds, ...extra])] : extra);
        } else {
          tap.id = "__empty__";
          if (isDoubleTap(lastEmptyTap.current, tap, e.pointerType)) {
            lastEmptyTap.current = null;
            fitCanvas(phone);
          } else {
            lastEmptyTap.current = tap;
          }
        }
      } else commitDraft(st.doc, d, st);
    }
    if (g.kind === "lasso" && g.points.length > 2 && st.doc) {
      const extra = objectsInPolygon(st.doc, g.points);
      st.select(liveMods().constrain ? [...new Set([...st.selectedIds, ...extra])] : extra);
    }
    if (g.kind === "crop" && d?.kind === "marquee" && st.doc) {
      const img = findObj(st.doc, g.id);
      if (img?.type === "image" && !marqueeTooSmall(d, st.zoom)) {
        const local = cropFromBox(objBounds(img), d);
        st.dispatch({ op: "updateObject", id: img.id, patch: { crop: composeCrop(img.crop, local) } }, "canvas");
      }
    }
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
      if (g.copied) {
        const live = useEditor.getState();
        if (live.doc && hasArtboards(live.doc)) live.patchLive((o) => (g.ids.includes(o.id) ? rehomeObject(o, live.doc!) : o));
        live.markDirty();
      } else {
        const id = g.ids[0] ?? "";
        const obj = id && st.doc ? findObj(st.doc, id) : null;
        tap.id = id;
        if (obj?.type === "text" && isDoubleTap(lastObjTap.current, tap, e.pointerType)) {
          lastObjTap.current = null;
          st.setEditingText(obj.id);
        } else if (id) {
          lastObjTap.current = tap;
        }
      }
    }
    if (g.kind === "artboard" && g.moved) st.markDirty();
    if (g.kind === "ab-resize" || g.kind === "paint" || g.kind === "resize" || g.kind === "rotate" || g.kind === "node" || g.kind === "gradient" || g.kind === "crop") st.markDirty();
    guidesRef.current = [];
    measureRef.current = null;
    st.setSnapGuides([]);
    overlayMap.current = null;
    draft.current = null;
    gesture.current = { kind: "idle" };
    paint();
  };

  const editing = editingTextId && doc ? findObj(doc, editingTextId) : null;
  const renameBoard = rename && doc?.artboards?.find((a) => a.id === rename.id);
  const waiting = status === "loading" || !doc;

  return (
    <div
      ref={hostRef}
      data-canvas-host
      data-testid="canvas-stage"
      className="relative min-h-0 flex-1 touch-none bg-paste"
      onDragOver={(e) => {
        if ([...e.dataTransfer.items].some((it) => it.kind === "file")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "copy";
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        const files = [...e.dataTransfer.files];
        if (!files.length) return;
        const at = worldOf(e.clientX, e.clientY);
        void useEditor.getState().importImages(files, at, "drop");
      }}
    >
      <canvas
        ref={canvasRef}
        data-testid="canvas"
        className="relative z-[1] block size-full touch-none"
        onWheel={waiting ? undefined : onWheel}
        onPointerDown={waiting ? undefined : onPointerDown}
        onPointerMove={waiting ? undefined : onPointerMove}
        onPointerUp={waiting ? undefined : onPointerUp}
        onPointerCancel={waiting ? undefined : onPointerUp}
        onLostPointerCapture={waiting ? undefined : onPointerUp}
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
        <TextEditOverlay obj={editing} zoom={zoom} panX={panX} panY={panY} />
      ) : null}
      {menu ? <ObjectMenu x={menu.x} y={menu.y} ids={menu.ids} onClose={() => setMenu(null)} /> : null}
      {!waiting && !preview ? <SiteOverlay /> : null}
    </div>
  );
}

function TextEditOverlay({ obj, zoom, panX, panY }: { obj: TextObj; zoom: number; panX: number; panY: number }) {
  const [draft, setDraft] = useState(obj.text);
  const auto = isAutoHeight(obj);
  const live = layoutTextObj({ ...obj, text: draft });
  const height = (auto ? live.height : Math.max(obj.fontSize, obj.height ?? live.height)) * zoom;
  const color = obj.fill.kind === "solid" ? obj.fill.color : "#161618";
  const box = obj.boxFill?.kind === "solid" ? obj.boxFill.color : "transparent";
  const padLeft = obj.list && obj.list !== "none" ? obj.fontSize * 0.15 * zoom : 0;

  // Keep local draft while this overlay is mounted so store paints do not steal the caret.
  useEffect(() => {
    setDraft(obj.text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [obj.id]);

  const commit = (text: string) => {
    const st = useEditor.getState();
    if (text !== obj.text) st.dispatch({ op: "updateText", id: obj.id, text }, "canvas");
    st.setEditingText(null);
  };

  return (
    <div className="pointer-events-none absolute inset-0 z-[2]">
      <textarea
        autoFocus
        data-testid="text-editor"
        aria-label="編輯文字"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        className="pointer-events-auto absolute resize-none overflow-hidden bg-transparent p-0 text-ink outline-none"
        style={{
          left: obj.x * zoom + panX,
          top: obj.y * zoom + panY,
          width: Math.max(48, obj.width * zoom),
          height: Math.max(obj.fontSize * zoom, height),
          fontFamily: `${obj.fontFamily}, "Noto Sans TC", "PingFang TC", "Microsoft JhengHei", sans-serif`,
          fontSize: obj.fontSize * zoom,
          fontWeight: obj.fontWeight,
          lineHeight: obj.lineHeight,
          letterSpacing: `${obj.letterSpacing * zoom}px`,
          textAlign: obj.align,
          color,
          background: box,
          caretColor: color,
          whiteSpace: "pre-wrap",
          overflowWrap: "anywhere",
          wordBreak: "break-word",
          paddingLeft: padLeft,
          touchAction: "manipulation",
          userSelect: "text",
          WebkitUserSelect: "text",
        }}
        onFocus={(e) => {
          if (obj.text === "文字" || obj.text === "") e.currentTarget.select();
        }}
        onBlur={(e) => commit(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            e.preventDefault();
            e.stopPropagation();
            commit(draft);
          }
          e.stopPropagation();
        }}
      />
      {live.overflow ? (
        <div
          className="pointer-events-none absolute rounded-sm bg-danger px-1.5 py-0.5 font-mono text-micro text-danger-fg"
          style={{ left: obj.x * zoom + panX, top: obj.y * zoom + panY + height + 4 }}
        >
          溢位
        </div>
      ) : null}
    </div>
  );
}

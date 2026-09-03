import { create } from "zustand";
import type {
  Artboard,
  ComponentDef,
  DesignToken,
  ExternalSource,
  Fill,
  FolioDoc,
  Layer,
  StudioId,
  Stroke,
  TextStyle,
  ToolId,
  VecObj,
  Persona,
  SiteMode,
  SiteViewport,
} from "@/lib/documents/types";
import { DEFAULT_FILL, DEFAULT_STROKE } from "@/lib/documents/types";
import { cloneDoc, createDoc, createFromPreset, makeLayer, nextName } from "@/lib/documents/factory";
import { presetToPixels, type SizePreset } from "@/lib/documents/presets";
import { deleteDocument, loadDocument, saveDocument } from "@/lib/documents/storage";
import { SAMPLE_TEMPLATES } from "@/lib/documents/samples";
import {
  exportFrame,
  hasArtboards,
  moveArtboardContents,
  pixelKey,
  rehomeObject,
  syncExtent,
  unionFrames,
} from "@/lib/documents/artboards";
import { applyCommand } from "@/lib/commands/apply";
import { parseCommand } from "@/lib/commands/parse";
import { runCommand } from "@/lib/commands/run";
import type { CommandRecord, CommandResult, CommandSource, FolioCommand, ImportSiteCommand } from "@/lib/commands/types";
import { applyConstraints } from "@/lib/design/constraints";
import { toolsInPersona } from "@/lib/editor/catalog";
import { thumbnailDataUrl } from "@/lib/editor/draw";
import { translateObj } from "@/lib/editor/geometry";
import { toCurves, cloneTree } from "@/lib/editor/convert";
import { shouldMergeNudge } from "@/lib/editor/history-merge";
import { requestCanvasPaint } from "@/lib/editor/paint-bus";
import { selectableOnArtboard } from "@/lib/editor/select";
import { alignDeltas, distributeDeltas, selectedObjects, type AlignEdge } from "@/lib/editor/arrange";
import { effectiveMods, type KeyMods, type ModId } from "@/lib/editor/mods";
import { loadWorkspacePrefs, saveWorkspacePrefs } from "@/lib/editor/prefs";
import type { SnapGuide } from "@/lib/editor/snap";
import { getBridgeHost } from "@/lib/site/bridge/host";
import {
  cloneImageData,
  copyPixelCanvas,
  disposeMissing,
  hydrateFromUrl,
  restoreImageData,
} from "@/lib/editor/pixel-bank";
import { uid } from "@/lib/utils";
import { roundPx, unitToPx } from "@/lib/units";
import { publishDocument } from "@/lib/publish/actions";
import { fetchWebsiteMeta, fetchWebsiteProbe } from "@/lib/publish/website";

type Hist = {
  label: string;
  layers: Layer[];
  background: string;
  artboards: Artboard[];
  tokens: DesignToken[];
  styles: TextStyle[];
  components: ComponentDef[];
  sources: ExternalSource[];
  pixels?: Record<string, ImageData>;
};

export type DesignProposal = {
  id: string;
  title: string;
  summary: string;
  commands: FolioCommand[];
  affectedIds: string[];
  previewAfter: string;
  source: CommandSource;
};

export type ImportWebsiteInput = {
  url?: string;
  mode?: SiteMode;
  name?: string;
  title?: string;
  viewport?: SiteViewport;
  width?: number;
  height?: number;
  background?: string;
  zoom?: number;
  interactive?: boolean;
  notes?: string;
  snapshotImage?: string;
  reconstruct?: boolean;
  patch?: {
    mode?: SiteMode;
    name?: string;
    viewport?: SiteViewport;
    width?: number;
    height?: number;
    background?: string;
    zoom?: number;
    interactive?: boolean;
    notes?: string;
    snapshotImage?: string | null;
  };
};

export type SaveState = "saved" | "saving" | "unsaved" | "error";

function defaultTool(p: Persona): ToolId {
  if (p === "pixel") return "brush";
  if (p === "export") return "move";
  return "move";
}

function fitRect(x: number, y: number, w: number, h: number, cssW: number, cssH: number, pad: number) {
  const zoom = Math.max(0.04, Math.min((cssW - pad * 2) / w, (cssH - pad * 2) / h, 8));
  return {
    zoom,
    panX: (cssW - w * zoom) / 2 - x * zoom,
    panY: (cssH - h * zoom) / 2 - y * zoom,
  };
}

function pixelIds(doc: FolioDoc): string[] {
  const ids: string[] = [];
  for (const l of doc.layers) {
    if (l.kind !== "pixel") continue;
    ids.push(l.id);
    for (const ab of doc.artboards ?? []) ids.push(pixelKey(l.id, ab.id));
  }
  return ids;
}

function snapshot(doc: FolioDoc, withPixels: boolean): Hist {
  const layers = structuredClone(doc.layers) as Layer[];
  const pixels: Record<string, ImageData> = {};
  if (withPixels) {
    for (const key of pixelIds(doc)) {
      const live = cloneImageData(key);
      if (live) pixels[key] = live;
    }
  }
  return {
    label: "",
    layers,
    background: doc.background,
    artboards: structuredClone(doc.artboards ?? []),
    tokens: structuredClone(doc.tokens ?? []),
    styles: structuredClone(doc.styles ?? []),
    components: structuredClone(doc.components ?? []),
    sources: structuredClone(doc.sources ?? []),
    pixels: withPixels ? pixels : undefined,
  };
}

function restoreHist(doc: FolioDoc, h: Hist): FolioDoc {
  if (h.pixels) {
    for (const [id, data] of Object.entries(h.pixels)) restoreImageData(id, data);
  }
  return {
    ...doc,
    layers: structuredClone(h.layers) as Layer[],
    background: h.background,
    artboards: h.artboards.length ? structuredClone(h.artboards) : undefined,
    tokens: structuredClone(h.tokens),
    styles: structuredClone(h.styles ?? []),
    components: structuredClone(h.components ?? []),
    sources: structuredClone(h.sources ?? []),
  };
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let editorEpoch = 0;

type EditorState = {
  doc: FolioDoc | null;
  status: "idle" | "loading" | "ready" | "missing";
  persona: Persona;
  tool: ToolId;
  selectedIds: string[];
  selectedArtboardId: string | null;
  activeLayerId: string | null;
  zoom: number;
  panX: number;
  panY: number;
  preview: boolean;
  leftCollapsed: boolean;
  rightCollapsed: boolean;
  leftOpen: boolean;
  rightOpen: boolean;
  pinnedStudio: StudioId | null;
  colorTarget: "fill" | "stroke";
  fill: Fill;
  stroke: Stroke;
  brushSize: number;
  brushHardness: number;
  brushOpacity: number;
  polygonSides: number;
  rectCorner: number;
  fontSize: number;
  fontWeight: number;
  fontFamily: string;
  exportFormat: "png" | "jpg" | "svg";
  exportScale: number;
  exportBg: "document" | "white" | "transparent";
  past: Hist[];
  future: Hist[];
  saveState: SaveState;
  persistHint: boolean;
  editingTextId: string | null;
  addBoardOpen: boolean;
  publishOpen: boolean;
  tick: number;
  lockedMods: ModId[];
  heldMods: ModId[];
  keys: KeyMods;
  snapOn: boolean;
  showGuides: boolean;
  showGrid: boolean;
  snapGuides: SnapGuide[];
  clipboard: VecObj[];
  penMode: "sharp" | "smooth" | "curve";
  pencilStab: number;
  pencilClose: boolean;
  pencilSculpt: boolean;
  commandLog: CommandRecord[];
  lastCommand: CommandRecord | null;
  proposal: DesignProposal | null;
  proposalDoc: FolioDoc | null;
  proposalPreview: boolean;

  load: (id: string) => Promise<void>;
  close: () => Promise<void>;
  setPersona: (p: Persona) => void;
  setTool: (t: ToolId) => void;
  select: (ids: string[], additive?: boolean) => void;
  selectArtboard: (id: string | null) => void;
  setActiveLayer: (id: string | null) => void;
  setView: (v: Partial<Pick<EditorState, "zoom" | "panX" | "panY">>) => void;
  fit: (cssW: number, cssH: number, compact?: boolean) => void;
  focusArtboard: (id: string, cssW: number, cssH: number) => void;
  setPreview: (v: boolean) => void;
  toggleRail: (side: "left" | "right") => void;
  setDrawer: (side: "left" | "right", open: boolean) => void;
  setPinnedStudio: (id: StudioId | null) => void;
  setFill: (fill: Fill) => void;
  setStroke: (stroke: Partial<Stroke>) => void;
  setColorTarget: (t: "fill" | "stroke") => void;
  setBrush: (p: Partial<Pick<EditorState, "brushSize" | "brushHardness" | "brushOpacity">>) => void;
  setOption: (p: Partial<Pick<EditorState, "polygonSides" | "rectCorner" | "fontSize" | "fontWeight" | "fontFamily">>) => void;
  setExport: (p: Partial<Pick<EditorState, "exportFormat" | "exportScale" | "exportBg">>) => void;
  mutate: (label: string, fn: (doc: FolioDoc) => FolioDoc, pixels?: boolean) => void;
  dispatch: (raw: unknown, source?: CommandSource) => CommandResult;
  addObject: (obj: VecObj, layerId?: string) => void;
  updateObjects: (label: string, fn: (obj: VecObj) => VecObj) => void;
  deleteSelection: () => void;
  duplicateSelection: (dx?: number, dy?: number) => void;
  copySelection: () => void;
  pasteClipboard: () => void;
  cutSelection: () => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  convertSelection: () => void;
  bringToFront: () => void;
  sendToBack: () => void;
  alignSelection: (edge: AlignEdge) => void;
  distributeSelection: (axis: "h" | "v") => void;
  nudgeSelection: (dx: number, dy: number) => void;
  selectAll: () => void;
  toggleSelectionLock: () => void;
  toggleSelectionVisible: () => void;
  toggleModLock: (id: ModId) => void;
  setHeldMods: (ids: ModId[]) => void;
  setKeys: (keys: Partial<KeyMods>) => void;
  toggleSnap: () => void;
  toggleGuides: () => void;
  toggleGrid: () => void;
  setSnapGuides: (guides: SnapGuide[]) => void;
  setPenMode: (m: EditorState["penMode"]) => void;
  setPencil: (p: Partial<Pick<EditorState, "pencilStab" | "pencilClose" | "pencilSculpt">>) => void;
  addLayer: (kind: Layer["kind"]) => void;
  updateLayer: (id: string, patch: Partial<Layer>) => void;
  removeLayer: (id: string) => void;
  moveLayer: (id: string, dir: -1 | 1) => void;
  renameDoc: (name: string) => void;
  setBackground: (bg: string) => void;
  addArtboard: (preset: SizePreset, name?: string) => void;
  moveArtboard: (id: string, dx: number, dy: number) => void;
  patchArtboardLive: (id: string, dx: number, dy: number) => void;
  patchArtboardFrame: (id: string, patch: Partial<Pick<Artboard, "x" | "y" | "width" | "height">>) => void;
  updateArtboard: (id: string, patch: Partial<Artboard>) => void;
  duplicateArtboard: (id: string) => void;
  deleteArtboard: (id: string) => void;
  renameArtboard: (id: string, name: string) => void;
  rehomeSelection: () => void;
  setAddBoardOpen: (v: boolean) => void;
  setPublishOpen: (v: boolean) => void;
  importWebsite: (urlOrInput: string | ImportWebsiteInput) => Promise<CommandResult>;
  updateWebsite: (sourceId: string, patch: NonNullable<ImportWebsiteInput["patch"]>) => CommandResult;
  patchSourceLive: (sourceId: string, patch: Partial<ExternalSource>) => void;
  publishNow: (name?: string) => Promise<CommandResult>;
  undo: () => void;
  redo: () => void;
  setEditingText: (id: string | null) => void;
  flush: () => Promise<void>;
  checkpoint: (label: string, withPixels?: boolean) => void;
  markDirty: () => void;
  ensurePixelLayer: () => string;
  nudgeTick: () => void;
  patchLive: (fn: (obj: VecObj) => VecObj) => void;
  applyProposal: () => CommandResult | null;
  rejectProposal: () => void;
  setProposalPreview: (v: boolean) => void;
};

const prefs = typeof window !== "undefined" ? loadWorkspacePrefs() : {};

async function persistNow() {
  const st = useEditor.getState();
  if (!st.doc) return;
  useEditor.setState({ saveState: "saving" });
  try {
    const packed = { ...st.doc, updatedAt: Date.now() };
    let thumb: string | null = null;
    try {
      thumb = thumbnailDataUrl(packed);
    } catch {
      thumb = null;
    }
    await saveDocument(packed, thumb);
    useEditor.setState((s) => (s.doc?.id === packed.id ? { saveState: "saved", doc: { ...s.doc, updatedAt: packed.updatedAt } } : {}));
  } catch {
    useEditor.setState({ saveState: "error" });
  }
}

function scheduleSave() {
  const st = useEditor.getState();
  if (!st.doc) return;
  useEditor.setState({ saveState: "unsaved" });
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    void persistNow();
  }, 700);
}

export const useEditor = create<EditorState>((set, get) => ({
  doc: null,
  status: "idle",
  persona: "vector",
  tool: "move",
  selectedIds: [],
  selectedArtboardId: null,
  activeLayerId: null,
  zoom: 0.4,
  panX: 40,
  panY: 40,
  preview: false,
  leftCollapsed: false,
  rightCollapsed: false,
  leftOpen: false,
  rightOpen: false,
  pinnedStudio: "layers",
  colorTarget: "fill",
  fill: DEFAULT_FILL,
  stroke: DEFAULT_STROKE,
  brushSize: 24,
  brushHardness: 0.8,
  brushOpacity: 1,
  polygonSides: 5,
  rectCorner: 0,
  fontSize: 24,
  fontWeight: 500,
  fontFamily: "Instrument Sans",
  exportFormat: "png",
  exportScale: 1,
  exportBg: "document",
  past: [],
  future: [],
  saveState: "saved",
  persistHint: false,
  editingTextId: null,
  addBoardOpen: false,
  publishOpen: false,
  tick: 0,
  lockedMods: [],
  heldMods: [],
  keys: { shift: false, alt: false, meta: false, ctrl: false },
  snapOn: prefs.snapOn !== false,
  showGuides: prefs.showGuides !== false,
  showGrid: !!prefs.showGrid,
  snapGuides: [],
  clipboard: [],
  penMode: "smooth",
  pencilStab: 0.35,
  pencilClose: false,
  pencilSculpt: false,
  commandLog: [],
  lastCommand: null,
  proposal: null,
  proposalDoc: null,
  proposalPreview: false,

  load: async (id) => {
    const epoch = ++editorEpoch;
    set({ status: "loading", selectedIds: [], selectedArtboardId: null, past: [], future: [], preview: false });
    const doc = await loadDocument(id);
    if (epoch !== editorEpoch) return;
    if (!doc) {
      set({ status: "missing", doc: null });
      return;
    }
    doc.openedAt = Date.now();
    for (const l of doc.layers) {
      if (l.kind !== "pixel") continue;
      if (l.pixels) {
        try {
          await hydrateFromUrl(l.id, l.pixels, doc.width, doc.height);
        } catch {
          /* empty */
        }
      }
      if (l.pixelsByBoard) {
        for (const [abId, url] of Object.entries(l.pixelsByBoard)) {
          const ab = doc.artboards?.find((a) => a.id === abId);
          if (!ab) continue;
          try {
            await hydrateFromUrl(pixelKey(l.id, abId), url, ab.width, ab.height);
          } catch {
            /* empty */
          }
        }
      }
    }
    if (epoch !== editorEpoch) return;
    const live = [...doc.layers].reverse().find((l) => l.kind === "vector") ?? doc.layers[0];
    set({
      doc,
      status: "ready",
      activeLayerId: live?.id ?? null,
      selectedArtboardId: doc.artboards?.[0]?.id ?? null,
      persona: "vector",
      tool: "move",
      selectedIds: [],
      saveState: "saved",
      persistHint: typeof indexedDB !== "undefined",
    });
    void saveDocument(doc);
  },

  close: async () => {
    const epoch = ++editorEpoch;
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    await persistNow();
    if (epoch !== editorEpoch) return;
    const ids = new Set(get().doc?.layers.filter((l) => l.kind === "pixel").map((l) => l.id) ?? []);
    disposeMissing(ids);
    set({ doc: null, status: "idle", selectedIds: [], selectedArtboardId: null, past: [], future: [], heldMods: [], proposal: null, proposalDoc: null, proposalPreview: false });
  },

  setPersona: (p) => {
    const tool = toolsInPersona(p).includes(get().tool) ? get().tool : defaultTool(p);
    set({ persona: p, tool, leftOpen: false });
  },
  setTool: (t) => set({ tool: t, leftOpen: false }),
  select: (ids, additive) => {
    if (additive) {
      const cur = new Set(get().selectedIds);
      for (const id of ids) {
        if (cur.has(id)) cur.delete(id);
        else cur.add(id);
      }
      set({ selectedIds: [...cur] });
    } else set({ selectedIds: ids });
    const doc = get().doc;
    if (doc && ids[0]) {
      for (const l of doc.layers) {
        if (l.objects.some((o) => o.id === ids[0])) {
          set({ activeLayerId: l.id });
          const obj = l.objects.find((o) => o.id === ids[0]);
          if (obj) {
            set({
              fill: obj.fill,
              stroke: obj.stroke,
              selectedArtboardId: obj.artboardId ?? get().selectedArtboardId,
            });
            if (obj.type === "text") set({ fontSize: obj.fontSize, fontWeight: obj.fontWeight, fontFamily: obj.fontFamily });
            if (obj.type === "rect") set({ rectCorner: obj.corner });
            if (obj.type === "polygon") set({ polygonSides: obj.sides });
          }
        }
      }
    }
  },
  selectArtboard: (id) => set({ selectedArtboardId: id, selectedIds: [] }),
  setActiveLayer: (id) => set({ activeLayerId: id, selectedIds: [] }),
  setView: (v) => set(v),
  fit: (cssW, cssH, compact) => {
    const doc = get().doc;
    if (!doc) return;
    if (hasArtboards(doc)) {
      if (compact) {
        const id = get().selectedArtboardId ?? doc.artboards?.[0]?.id;
        const ab = doc.artboards?.find((a) => a.id === id) ?? doc.artboards?.[0];
        if (ab) {
          set(fitRect(ab.x, ab.y - 28, ab.width, ab.height + 28, cssW, cssH, 40));
          return;
        }
      }
      const u = unionFrames(doc);
      set(fitRect(u.x, u.y, u.width, u.height, cssW, cssH, 64));
      return;
    }
    set(fitRect(0, 0, doc.width, doc.height, cssW, cssH, 56));
  },
  focusArtboard: (id, cssW, cssH) => {
    const doc = get().doc;
    const ab = doc?.artboards?.find((a) => a.id === id);
    if (!ab) return;
    set({ selectedArtboardId: id, selectedIds: [], ...fitRect(ab.x, ab.y - 28, ab.width, ab.height + 28, cssW, cssH, 40) });
  },
  setPreview: (v) => set({ preview: v, leftOpen: false, rightOpen: false }),
  toggleRail: (side) =>
    set((s) => (side === "left" ? { leftCollapsed: !s.leftCollapsed } : { rightCollapsed: !s.rightCollapsed })),
  setDrawer: (side, open) => set(side === "left" ? { leftOpen: open } : { rightOpen: open }),
  setPinnedStudio: (id) =>
    set((s) => ({ pinnedStudio: s.pinnedStudio === id ? null : id, rightOpen: true, rightCollapsed: false })),
  setFill: (fill) => {
    set({ fill });
    const { selectedIds } = get();
    if (!selectedIds.length) return;
    if (fill.kind === "solid") {
      get().dispatch({ op: "updateColor", ids: selectedIds, target: "fill", color: fill.color, opacity: fill.opacity }, "canvas");
    } else {
      get().updateObjects("填色", (o) => (selectedIds.includes(o.id) ? { ...o, fill } : o));
    }
  },
  setStroke: (patch) => {
    const stroke = { ...get().stroke, ...patch };
    set({ stroke });
    const { selectedIds } = get();
    if (!selectedIds.length) return;
    if (patch.color != null) {
      get().dispatch(
        { op: "updateColor", ids: selectedIds, target: "stroke", color: stroke.color, opacity: stroke.opacity },
        "canvas",
      );
      if (patch.width != null || patch.cap != null || patch.join != null || patch.dash != null || patch.align != null) {
        get().updateObjects("筆畫", (o) => (selectedIds.includes(o.id) ? { ...o, stroke } : o));
      }
    } else {
      get().updateObjects("筆畫", (o) => (selectedIds.includes(o.id) ? { ...o, stroke } : o));
    }
  },
  setColorTarget: (t) => set({ colorTarget: t }),
  setBrush: (p) => set(p),
  setOption: (p) => {
    set(p);
    const selectedIds = get().selectedIds;
    if (p.rectCorner != null) {
      get().updateObjects("圓角", (o) => (o.type === "rect" && selectedIds.includes(o.id) ? { ...o, corner: p.rectCorner! } : o));
    }
    if (p.polygonSides != null) {
      get().updateObjects("邊數", (o) =>
        o.type === "polygon" && selectedIds.includes(o.id) ? { ...o, sides: p.polygonSides! } : o,
      );
    }
    if (p.fontSize != null || p.fontWeight != null || p.fontFamily != null) {
      get().dispatch(
        {
          op: "updateText",
          ids: selectedIds,
          fontSize: p.fontSize,
          fontWeight: p.fontWeight,
          fontFamily: p.fontFamily,
        },
        "canvas",
      );
    }
  },
  setExport: (p) => set(p),

  mutate: (label, fn, pixels = false) => {
    const doc = get().doc;
    if (!doc) return;
    const snap = snapshot(doc, pixels);
    snap.label = label;
    const next = syncExtent(fn(doc));
    const ids = new Set(next.layers.filter((l) => l.kind === "pixel").map((l) => l.id));
    disposeMissing(ids);
    set({ doc: { ...next, updatedAt: Date.now() }, past: [...get().past, snap].slice(-40), future: [] });
    scheduleSave();
  },

  dispatch: (raw, source = "canvas") => {
    const recId = uid();
    const at = Date.now();
    const push = (rec: CommandRecord) =>
      set((s) => ({ commandLog: [...s.commandLog, rec].slice(-40), lastCommand: rec }));
    const parsed = parseCommand(raw);
    if (!parsed.ok) {
      const rec: CommandRecord = {
        id: recId,
        at,
        op: "invalid",
        label: "無效指令",
        before: "",
        after: "",
        affectedIds: [],
        ok: false,
        error: parsed.error.message,
        source,
      };
      push(rec);
      return { ok: false, op: "invalid", label: "無效指令", before: "", after: "", affectedIds: [], error: parsed.error };
    }
    const doc = get().doc;
    if (!doc) {
      const rec: CommandRecord = {
        id: recId,
        at,
        op: parsed.command.op,
        label: parsed.command.op,
        before: "",
        after: "",
        affectedIds: [],
        ok: false,
        error: "沒有開啟的文件",
        source,
      };
      push(rec);
      return { ok: false, op: parsed.command.op, label: parsed.command.op, before: "", after: "", affectedIds: [], error: { code: "no_doc", message: "沒有開啟的文件" } };
    }
    if (parsed.command.op === "publish") {
      const rec: CommandRecord = {
        id: recId,
        at,
        op: "publish",
        label: "發布",
        before: "",
        after: "",
        affectedIds: [],
        ok: false,
        error: "發布請用發布面板",
        source,
      };
      push(rec);
      return applyCommand(doc, parsed.command);
    }
    const result = applyCommand(doc, parsed.command, {
      activeLayerId: get().activeLayerId,
      selectedArtboardId: get().selectedArtboardId,
    });
    const rec: CommandRecord = {
      id: recId,
      at,
      op: result.op,
      label: result.label,
      before: result.before,
      after: result.after,
      affectedIds: result.affectedIds,
      ok: result.ok,
      error: result.error?.message,
      source,
    };
    if (parsed.command.op === "proposeChanges") {
      push(rec);
      if (result.ok) {
        const commands = parsed.command.commands;
        set({
          proposal: {
            id: recId,
            title: parsed.command.title,
            summary: parsed.command.summary ?? "",
            commands,
            affectedIds: result.affectedIds,
            previewAfter: result.after,
            source,
          },
          proposalDoc: result.doc ?? null,
          proposalPreview: true,
        });
      }
      return result;
    }
    if (!result.ok || !result.doc) {
      push(rec);
      return result;
    }
    get().mutate(result.label, () => result.doc!);
    const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : undefined;
    const layerId = typeof result.result?.layerId === "string" ? result.result.layerId : undefined;
    set((s) => ({
      commandLog: [...s.commandLog, rec].slice(-40),
      lastCommand: rec,
      selectedIds: result.selectIds ?? s.selectedIds,
      selectedArtboardId: artboardId ?? s.selectedArtboardId,
      activeLayerId: layerId ?? s.activeLayerId,
    }));
    return result;
  },

  addObject: (obj, layerId) => {
    get().dispatch(
      {
        op: "addObject",
        object: obj,
        layerId,
        artboardId: obj.artboardId ?? get().selectedArtboardId ?? undefined,
      },
      "canvas",
    );
  },

  updateObjects: (label, fn) => {
    get().mutate(label, (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: l.objects.map(fn) } : l)),
    }));
  },

  deleteSelection: () => {
    const ids = get().selectedIds;
    if (ids.length) {
      get().dispatch({ op: "deleteObjects", ids }, "canvas");
      return;
    }
    const abId = get().selectedArtboardId;
    if (abId) get().deleteArtboard(abId);
  },

  duplicateSelection: (dx = 16, dy = 16) => {
    const doc = get().doc;
    if (!doc) return;
    const ids = get().selectedIds;
    if (!ids.length && get().selectedArtboardId) {
      get().duplicateArtboard(get().selectedArtboardId!);
      return;
    }
    const copies: string[] = [];
    get().mutate("複製", (d) => ({
      ...d,
      layers: d.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const extra: VecObj[] = [];
        for (const o of l.objects) {
          if (!ids.includes(o.id)) continue;
          const c = cloneTree(o, dx, dy);
          c.name = `${o.name} 副本`;
          extra.push(c);
          copies.push(c.id);
        }
        return extra.length ? { ...l, objects: [...l.objects, ...extra] } : l;
      }),
    }));
    if (copies.length) set({ selectedIds: copies });
  },

  copySelection: () => {
    const doc = get().doc;
    if (!doc) return;
    const items = selectedObjects(doc, get().selectedIds).map((o) => structuredClone(o) as VecObj);
    if (items.length) set({ clipboard: items });
  },

  pasteClipboard: () => {
    const items = get().clipboard;
    if (!items.length) return;
    const copies: string[] = [];
    get().mutate("貼上", (doc) => {
      const layers = doc.layers.map((l) => ({ ...l, objects: [...l.objects] }));
      const layer =
        layers.find((l) => l.id === get().activeLayerId && l.kind === "vector" && !l.locked) ??
        [...layers].reverse().find((l) => l.kind === "vector" && !l.locked);
      if (!layer) return doc;
      const extra = items.map((o) => {
        const c = rehomeObject(cloneTree(o, 24, 24), doc);
        c.artboardId = get().selectedArtboardId ?? c.artboardId;
        copies.push(c.id);
        return c;
      });
      layer.objects = [...layer.objects, ...extra];
      return { ...doc, layers };
    });
    if (copies.length) set({ selectedIds: copies });
  },

  cutSelection: () => {
    get().copySelection();
    get().deleteSelection();
  },

  groupSelection: () => {
    const ids = get().selectedIds;
    if (ids.length < 2) return;
    get().dispatch({ op: "groupObjects", ids }, "shortcut");
  },

  ungroupSelection: () => {
    const ids = get().selectedIds;
    if (!ids.length) return;
    get().dispatch({ op: "ungroupObjects", ids }, "shortcut");
  },

  convertSelection: () => {
    const ids = new Set(get().selectedIds);
    if (!ids.size) return;
    get().updateObjects("轉曲", (o) => (ids.has(o.id) ? toCurves(o) : o));
  },

  bringToFront: () => {
    const ids = new Set(get().selectedIds);
    if (!ids.size) return;
    get().mutate("置前", (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const rest = l.objects.filter((o) => !ids.has(o.id));
        const front = l.objects.filter((o) => ids.has(o.id));
        return front.length ? { ...l, objects: [...rest, ...front] } : l;
      }),
    }));
  },

  sendToBack: () => {
    const ids = new Set(get().selectedIds);
    if (!ids.size) return;
    get().mutate("置後", (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const rest = l.objects.filter((o) => !ids.has(o.id));
        const back = l.objects.filter((o) => ids.has(o.id));
        return back.length ? { ...l, objects: [...back, ...rest] } : l;
      }),
    }));
  },

  alignSelection: (edge) => {
    const doc = get().doc;
    if (!doc) return;
    const ids = get().selectedIds;
    const objs = selectedObjects(doc, ids);
    if (!objs.length) return;
    const ab = doc.artboards?.find((a) => a.id === get().selectedArtboardId);
    const frame = ab
      ? { x: ab.x, y: ab.y, width: ab.width, height: ab.height }
      : objs.length === 1
        ? { x: 0, y: 0, width: doc.width, height: doc.height }
        : undefined;
    const deltas = alignDeltas(objs, edge, frame);
    get().updateObjects("對齊", (o) => {
      const d = deltas.get(o.id);
      return d ? translateObj(o, d.x, d.y) : o;
    });
  },

  distributeSelection: (axis) => {
    const doc = get().doc;
    if (!doc) return;
    const objs = selectedObjects(doc, get().selectedIds);
    const deltas = distributeDeltas(objs, axis);
    if (!deltas.size) return;
    get().updateObjects("分布", (o) => {
      const d = deltas.get(o.id);
      return d ? translateObj(o, d.x, d.y) : o;
    });
  },

  nudgeSelection: (dx, dy) => {
    const doc = get().doc;
    if (!doc || (!dx && !dy)) return;
    const ids = selectedObjects(doc, get().selectedIds)
      .filter((o) => !o.locked)
      .map((o) => o.id);
    if (!ids.length) return;
    const last = get().lastCommand;
    if (shouldMergeNudge(last, ids, Date.now())) {
      const idSet = new Set(ids);
      get().patchLive((o) => (idSet.has(o.id) ? translateObj(o, dx, dy) : o));
      get().markDirty();
      if (last) set({ lastCommand: { ...last, at: Date.now() } });
      return;
    }
    get().dispatch({ op: "moveObjects", ids, dx, dy }, "shortcut");
  },

  selectAll: () => {
    const doc = get().doc;
    if (!doc) return;
    set({ selectedIds: selectableOnArtboard(doc, get().selectedArtboardId) });
  },

  toggleSelectionLock: () => {
    const doc = get().doc;
    const ids = new Set(get().selectedIds);
    if (!doc || !ids.size) return;
    const objs = selectedObjects(doc, [...ids]);
    const next = !objs.every((o) => o.locked);
    get().updateObjects("鎖定", (o) => (ids.has(o.id) ? { ...o, locked: next } : o));
  },

  toggleSelectionVisible: () => {
    const doc = get().doc;
    const ids = new Set(get().selectedIds);
    if (!doc || !ids.size) return;
    const objs = selectedObjects(doc, [...ids]);
    const next = !objs.every((o) => o.visible);
    get().updateObjects("隱藏", (o) => (ids.has(o.id) ? { ...o, visible: next } : o));
    if (!next) set({ selectedIds: [] });
  },

  toggleModLock: (id) =>
    set((s) => ({ lockedMods: s.lockedMods.includes(id) ? s.lockedMods.filter((m) => m !== id) : [...s.lockedMods, id] })),
  setHeldMods: (ids) => set({ heldMods: ids }),
  setKeys: (keys) => set((s) => ({ keys: { ...s.keys, ...keys } })),
  toggleSnap: () => {
    const snapOn = !get().snapOn;
    set({ snapOn });
    saveWorkspacePrefs({ snapOn });
  },
  toggleGuides: () => {
    const showGuides = !get().showGuides;
    set({ showGuides });
    saveWorkspacePrefs({ showGuides });
  },
  toggleGrid: () => {
    const showGrid = !get().showGrid;
    set({ showGrid });
    saveWorkspacePrefs({ showGrid });
  },
  setSnapGuides: (guides) => set({ snapGuides: guides }),
  setPenMode: (m) => set({ penMode: m }),
  setPencil: (p) => set(p),

  addLayer: (kind) => {
    get().mutate("新增圖層", (doc) => {
      const names = doc.layers.map((l) => l.name);
      const layer = makeLayer(kind, nextName(names, kind === "pixel" ? "像素" : "圖層"));
      return { ...doc, layers: [...doc.layers, layer] };
    });
    const layers = get().doc?.layers;
    if (layers?.length) set({ activeLayerId: layers[layers.length - 1]!.id });
  },
  updateLayer: (id, patch) => {
    get().mutate("圖層", (doc) => ({ ...doc, layers: doc.layers.map((l) => (l.id === id ? { ...l, ...patch } : l)) }));
  },
  removeLayer: (id) => {
    const doc = get().doc;
    if (!doc || doc.layers.length <= 1) return;
    get().mutate("刪除圖層", (d) => ({ ...d, layers: d.layers.filter((l) => l.id !== id) }));
    if (get().activeLayerId === id) set({ activeLayerId: get().doc?.layers[0]?.id ?? null });
  },
  moveLayer: (id, dir) => {
    get().dispatch({ op: "reorderLayer", layerId: id, dir }, "canvas");
  },
  renameDoc: (name) => {
    const doc = get().doc;
    if (!doc) return;
    set({ doc: { ...doc, name, updatedAt: Date.now() } });
    scheduleSave();
  },
  setBackground: (bg) => {
    const abId = get().selectedArtboardId;
    get().mutate("背景", (doc) => {
      if (abId && hasArtboards(doc)) {
        return { ...doc, artboards: (doc.artboards ?? []).map((a) => (a.id === abId ? { ...a, background: bg } : a)) };
      }
      return { ...doc, background: bg };
    });
  },
  addArtboard: (preset, name) => {
    const doc = get().doc;
    if (!doc) return;
    const px = presetToPixels(preset);
    const names = (doc.artboards ?? []).map((a) => a.name);
    const result = get().dispatch(
      {
        op: "createArtboard",
        name: name ?? nextName(names, preset.label),
        width: px.width,
        height: px.height,
        background: "#f3f1ec",
      },
      "canvas",
    );
    if (result.ok) set({ selectedIds: [], addBoardOpen: false });
  },
  moveArtboard: (id, dx, dy) => {
    get().mutate("移動畫板", (doc) => moveArtboardContents(doc, id, dx, dy));
  },
  patchArtboardLive: (id, dx, dy) => {
    const doc = get().doc;
    if (!doc || (!dx && !dy)) return;
    set({ doc: moveArtboardContents(doc, id, dx, dy) });
  },
  patchArtboardFrame: (id, patch) => {
    const doc = get().doc;
    if (!doc) return;
    set({
      doc: { ...doc, artboards: (doc.artboards ?? []).map((a) => (a.id === id ? { ...a, ...patch } : a)) },
    });
  },
  updateArtboard: (id, patch) => {
    get().mutate("畫板", (doc) => {
      const src = doc.artboards?.find((a) => a.id === id);
      if (!src) return doc;
      const dx = (patch.x ?? src.x) - src.x;
      const dy = (patch.y ?? src.y) - src.y;
      const moved = dx || dy ? moveArtboardContents(doc, id, dx, dy) : doc;
      const rest = { ...patch };
      delete rest.x;
      delete rest.y;
      const frames = (moved.artboards ?? []).map((a) => (a.id === id ? { ...a, ...rest } : a));
      const nextBoard = frames.find((a) => a.id === id);
      const withFrames = { ...moved, artboards: frames };
      if (!nextBoard) return withFrames;
      return applyConstraints(withFrames, src, nextBoard);
    });
  },
  duplicateArtboard: (id) => {
    let newId = "";
    get().mutate("複製畫板", (doc) => {
      const src = doc.artboards?.find((a) => a.id === id);
      if (!src) return doc;
      const gap = Math.max(80, Math.round(src.width * 0.08));
      const copy: Artboard = {
        ...src,
        id: uid(),
        name: nextName((doc.artboards ?? []).map((a) => a.name), src.name),
        x: src.x + src.width + gap,
      };
      newId = copy.id;
      const layers = doc.layers.map((l) => {
        const objects = [
          ...l.objects,
          ...l.objects
            .filter((o) => o.artboardId === id)
            .map((o) => {
              const c = structuredClone(o) as VecObj;
              c.id = uid();
              c.artboardId = copy.id;
              return translateObj(c, copy.x - src.x, copy.y - src.y);
            }),
        ];
        if (l.kind !== "pixel") return { ...l, objects };
        copyPixelCanvas(pixelKey(l.id, id), pixelKey(l.id, copy.id));
        const srcPx = l.pixelsByBoard?.[id];
        const pixelsByBoard = srcPx ? { ...l.pixelsByBoard, [copy.id]: srcPx } : l.pixelsByBoard;
        return { ...l, objects, pixelsByBoard };
      });
      return { ...doc, artboards: [...(doc.artboards ?? []), copy], layers };
    });
    if (newId) set({ selectedArtboardId: newId, selectedIds: [] });
  },
  deleteArtboard: (id) => {
    const doc = get().doc;
    if (!doc?.artboards || doc.artboards.length <= 1) return;
    get().mutate("刪除畫板", (d) => ({
      ...d,
      artboards: (d.artboards ?? []).filter((a) => a.id !== id),
      layers: d.layers.map((l) => ({
        ...l,
        objects: l.objects.map((o) => (o.artboardId === id ? { ...o, artboardId: null } : o)),
      })),
    }));
    if (get().selectedArtboardId === id) set({ selectedArtboardId: get().doc?.artboards?.[0]?.id ?? null });
  },
  renameArtboard: (id, name) => {
    get().mutate("重新命名畫板", (doc) => ({
      ...doc,
      artboards: (doc.artboards ?? []).map((a) => (a.id === id ? { ...a, name } : a)),
    }));
  },
  rehomeSelection: () => {
    const ids = new Set(get().selectedIds);
    if (!ids.size) return;
    get().mutate("歸屬畫板", (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => ({
        ...l,
        objects: l.objects.map((o) => (ids.has(o.id) ? rehomeObject(o, doc) : o)),
      })),
    }));
  },
  setAddBoardOpen: (v) => set({ addBoardOpen: v }),
  setPublishOpen: (v) => set({ publishOpen: v }),

  importWebsite: async (urlOrInput) => {
    const doc = get().doc;
    if (!doc) {
      return { ok: false, op: "importSite", label: "匯入網站", before: "", after: "", affectedIds: [], error: { code: "no_doc", message: "沒有開啟的文件" } };
    }
    const input: ImportWebsiteInput = typeof urlOrInput === "string" ? { url: urlOrInput } : urlOrInput;
    const url = input.url?.trim() ?? "";
    const mode = input.mode;
    const fail = (message: string): CommandResult => {
      const rec: CommandRecord = {
        id: uid(),
        at: Date.now(),
        op: "importSite",
        label: "匯入網站",
        before: "",
        after: "",
        affectedIds: [],
        ok: false,
        error: message,
        source: "canvas",
      };
      set((s) => ({ commandLog: [...s.commandLog, rec].slice(-40), lastCommand: rec }));
      return { ok: false, op: "importSite", label: "匯入網站", before: "", after: "", affectedIds: [], error: { code: "io", message } };
    };
    try {
      const allowOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
      const cmd: ImportSiteCommand = {
        op: "importSite",
        url,
        mode,
        name: input.name,
        title: input.title,
        viewport: input.viewport,
        width: input.width,
        height: input.height,
        background: input.background,
        zoom: input.zoom,
        interactive: input.interactive,
        notes: input.notes,
        snapshotImage: input.snapshotImage,
        reconstruct: input.reconstruct,
      };
      if (url && (mode === "live" || mode === "cooperative")) {
        const probe = await fetchWebsiteProbe({ data: { url, allowOrigin } });
        cmd.url = probe.sanitizedUrl;
        cmd.title = input.title || input.name || probe.title;
        cmd.description = probe.description;
        cmd.themeColor = probe.themeColor;
        cmd.headings = probe.headings;
        cmd.colors = probe.colors;
        cmd.frameStatus = probe.frame;
      } else if (url && !input.snapshotImage && !mode) {
        const meta = await fetchWebsiteMeta({ data: { url, allowOrigin } });
        cmd.url = meta.url;
        cmd.title = meta.title;
        cmd.description = meta.description;
        cmd.themeColor = meta.themeColor;
        cmd.headings = meta.headings;
        cmd.colors = meta.colors;
      } else if (url && mode === "snapshot" && !input.snapshotImage) {
        return fail("Snapshot 模式需要上傳截圖或設計稿，不會去截跨來源 iframe。");
      }
      const result = get().dispatch(cmd, "canvas");
      const live = get().doc;
      const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : undefined;
      if (result.ok && input.snapshotImage && artboardId && live) {
        const layer = live.layers.find((l) => l.kind === "pixel" && l.pixelsByBoard?.[artboardId]);
        if (layer) {
          const board = live.artboards?.find((a) => a.id === artboardId);
          try {
            await hydrateFromUrl(pixelKey(layer.id, artboardId), input.snapshotImage, board?.width ?? 390, board?.height ?? 640);
          } catch {
            /* image still stored on the layer */
          }
          requestCanvasPaint();
        }
      }
      if (result.ok && artboardId) {
        const host = typeof document !== "undefined" ? document.querySelector("[data-canvas-host]") : null;
        const r = host?.getBoundingClientRect();
        if (r) get().focusArtboard(artboardId, r.width, r.height);
      }
      return result;
    } catch (e) {
      return fail(e instanceof Error ? e.message : "無法抓取網站");
    }
  },

  updateWebsite: (sourceId, patch) => {
    const result = get().dispatch({ op: "updateSite", sourceId, patch }, "canvas");
    if (result.ok && typeof patch.snapshotImage === "string") {
      const live = get().doc;
      const board = live?.artboards?.find((a) => a.sourceId === sourceId);
      const layer = live?.layers.find((l) => l.kind === "pixel" && board && l.pixelsByBoard?.[board.id]);
      if (layer && board) {
        void hydrateFromUrl(pixelKey(layer.id, board.id), patch.snapshotImage, board.width, board.height).then(() =>
          requestCanvasPaint(),
        );
      }
    }
    return result;
  },

  patchSourceLive: (sourceId, patch) => {
    const doc = get().doc;
    if (!doc) return;
    set({
      doc: {
        ...doc,
        sources: (doc.sources ?? []).map((s) => (s.id === sourceId ? { ...s, ...patch, id: s.id, kind: "website", updatedAt: Date.now() } : s)),
      },
    });
  },

  publishNow: async (name) => {
    const doc = get().doc;
    if (!doc) {
      return { ok: false, op: "publish", label: "發布", before: "", after: "", affectedIds: [], error: { code: "no_doc", message: "沒有開啟的文件" } };
    }
    const result = await runCommand(doc, { op: "publish", name }, {}, {
      publish: (n, d) => publishDocument({ data: { name: n, doc: d } }),
    });
    const rec: CommandRecord = {
      id: uid(),
      at: Date.now(),
      op: "publish",
      label: result.label,
      before: result.before,
      after: result.after,
      affectedIds: result.affectedIds,
      ok: result.ok,
      error: result.error?.message,
      source: "canvas",
    };
    set((s) => ({ commandLog: [...s.commandLog, rec].slice(-40), lastCommand: rec }));
    return result;
  },

  undo: () => {
    const { past, doc, future } = get();
    if (!doc || !past.length) return;
    const prev = past[past.length - 1]!;
    const cur = snapshot(doc, !!prev.pixels);
    cur.label = "重做";
    set({ doc: restoreHist(doc, prev), past: past.slice(0, -1), future: [...future, cur], selectedIds: [], tick: get().tick + 1 });
    scheduleSave();
  },
  redo: () => {
    const { future, doc, past } = get();
    if (!doc || !future.length) return;
    const nxt = future[future.length - 1]!;
    const cur = snapshot(doc, !!nxt.pixels);
    cur.label = "復原";
    set({ doc: restoreHist(doc, nxt), future: future.slice(0, -1), past: [...past, cur], selectedIds: [], tick: get().tick + 1 });
    scheduleSave();
  },
  setEditingText: (id) => set({ editingTextId: id }),
  flush: () => persistNow(),
  checkpoint: (label, withPixels = true) => {
    const doc = get().doc;
    if (!doc) return;
    const snap = snapshot(doc, withPixels);
    snap.label = label;
    set({ past: [...get().past, snap].slice(-40), future: [] });
  },
  markDirty: () => {
    const doc = get().doc;
    if (!doc) return;
    const next = syncExtent({ ...doc, updatedAt: Date.now() });
    set({ doc: next, tick: get().tick + 1 });
    scheduleSave();
  },
  ensurePixelLayer: () => {
    const { doc, activeLayerId } = get();
    if (!doc) return "";
    const cur = doc.layers.find((l) => l.id === activeLayerId);
    if (cur?.kind === "pixel" && !cur.locked) return cur.id;
    const any = [...doc.layers].reverse().find((l) => l.kind === "pixel" && !l.locked);
    if (any) {
      set({ activeLayerId: any.id });
      return any.id;
    }
    get().addLayer("pixel");
    return get().activeLayerId ?? "";
  },
  nudgeTick: () => {
    requestCanvasPaint();
    set({ tick: get().tick + 1 });
  },
  patchLive: (fn) => {
    const doc = get().doc;
    if (!doc) return;
    set({
      doc: {
        ...doc,
        layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: l.objects.map(fn) } : l)),
      },
    });
  },
  applyProposal: () => {
    const p = get().proposal;
    if (!p) return null;
    const doc = get().doc;
    for (const src of doc?.sources ?? []) {
      const host = getBridgeHost(src.id);
      if (!host) continue;
      for (const ch of host.changes()) {
        if (ch.source === "site" && ch.phase === "preview") host.confirm(ch.id);
      }
    }
    set({ proposal: null, proposalDoc: null, proposalPreview: false });
    return get().dispatch({ op: "batch", commands: p.commands, label: p.title }, p.source);
  },
  rejectProposal: () => {
    const doc = get().doc;
    for (const src of doc?.sources ?? []) {
      const host = getBridgeHost(src.id);
      if (!host) continue;
      for (const ch of host.changes()) {
        if (ch.source === "site" && ch.phase === "preview") host.reject(ch.id, "編輯器拒絕");
      }
    }
    set({ proposal: null, proposalDoc: null, proposalPreview: false });
  },
  setProposalPreview: (v) => set({ proposalPreview: v }),
}));

export function liveMods() {
  const s = useEditor.getState();
  return effectiveMods(s.lockedMods, s.heldMods, s.keys);
}

export function activeExportFrame() {
  const { doc, selectedArtboardId } = useEditor.getState();
  if (!doc) return null;
  return exportFrame(doc, selectedArtboardId);
}

export async function createAndSaveFromPreset(preset: SizePreset, name?: string) {
  const doc = createFromPreset(preset, name);
  await saveDocument(doc);
  return doc.id;
}

export async function createAndSaveCustom(opts: {
  name: string;
  width: number;
  height: number;
  dpi: number;
  unit: SizePreset["unit"];
}) {
  const doc = createDoc({
    name: opts.name,
    width: roundPx(unitToPx(opts.width, opts.unit, opts.dpi)),
    height: roundPx(unitToPx(opts.height, opts.unit, opts.dpi)),
    dpi: opts.dpi,
    unit: opts.unit,
  });
  await saveDocument(doc);
  return doc.id;
}

export async function createAndSaveFromSample(key: string) {
  const t = SAMPLE_TEMPLATES.find((s) => s.key === key);
  if (!t) return null;
  const doc = t.build();
  await saveDocument(doc);
  return doc.id;
}

export async function duplicateAndSave(id: string) {
  const doc = await loadDocument(id);
  if (!doc) return null;
  const copy = cloneDoc(doc);
  await saveDocument(copy);
  return copy.id;
}

export async function removeDoc(id: string) {
  await deleteDocument(id);
}

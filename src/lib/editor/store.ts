import { create } from "zustand";
import type {
  Artboard,
  ComponentDef,
  DesignToken,
  ExternalSource,
  Fill,
  FolioAsset,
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
import {
  clearDraft,
  deleteDocument,
  deleteVersion,
  listVersions,
  loadDocument,
  loadDraft,
  loadVersion,
  packDoc,
  saveDocument,
  saveDraft,
  saveVersion,
  type VersionMeta,
} from "@/lib/documents/storage";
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
import { findObject, mapObjectTree, summarizeDoc } from "@/lib/commands/walk";
import type { CommandRecord, CommandResult, CommandSource, FolioCommand, ImportSiteCommand } from "@/lib/commands/types";
import { adaptSyncProposal } from "@/lib/design/adapt";
import { auditLayoutProposal } from "@/lib/design/audit";
import { componentSyncProposal } from "@/lib/design/components";
import { cutoutFlatBackground, findAsset, iconToAsset, ICON_CATALOG, sourceLabel, stripAssetFromObjects } from "@/lib/design/assets";
import { applyConstraints } from "@/lib/design/constraints";
import { toolsInPersona } from "@/lib/editor/catalog";
import { thumbnailDataUrl } from "@/lib/editor/draw";
import { translateObj, flipMany, objWorldBounds, unionBounds } from "@/lib/editor/geometry";
import { disposeAllImages, disposeAssetImages, fileToImageSource, imageDataToPng, rasterAssetPixels } from "@/lib/editor/image-bank";
import { toCurves, cloneTree } from "@/lib/editor/convert";
import {
  gestureOpFromLabel,
  shouldMergeAgentBurst,
  shouldMergeCanvasGesture,
  shouldMergeNudge,
  shouldMergeRepeat,
  shouldMergeText,
} from "@/lib/editor/history-merge";
import { diffDocs, type DocDiff } from "@/lib/editor/history-diff";
import { reorderInTree } from "@/lib/editor/layer-tree";
import { requestCanvasPaint } from "@/lib/editor/paint-bus";
import { selectableOnArtboard } from "@/lib/editor/select";
import { alignDeltas, distributeDeltas, matchSizeObjects, selectedObjects, type AlignEdge, type MatchSizeAxis } from "@/lib/editor/arrange";
import { effectiveMods, type KeyMods, type ModId } from "@/lib/editor/mods";
import { loadWorkspacePrefs, saveWorkspacePrefs } from "@/lib/editor/prefs";
import type { SnapGuide } from "@/lib/editor/snap";
import { zoomAt, clampView } from "@/lib/editor/coords";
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

export type HistorySnap = {
  label: string;
  at: number;
  op?: string;
  source?: CommandSource;
  affectedIds?: string[];
  layers: Layer[];
  background: string;
  artboards: Artboard[];
  tokens: DesignToken[];
  styles: TextStyle[];
  components: ComponentDef[];
  sources: ExternalSource[];
  assets: FolioAsset[];
  pixels?: Record<string, ImageData>;
};

type Hist = HistorySnap;

export type PendingRecovery = {
  updatedAt: number;
  summary: string;
};

export type HistoryCompare = {
  title: string;
  diff: DocDiff;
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
    at: Date.now(),
    layers,
    background: doc.background,
    artboards: structuredClone(doc.artboards ?? []),
    tokens: structuredClone(doc.tokens ?? []),
    styles: structuredClone(doc.styles ?? []),
    components: structuredClone(doc.components ?? []),
    sources: structuredClone(doc.sources ?? []),
    assets: structuredClone(doc.assets ?? []),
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
    assets: structuredClone(h.assets ?? []),
  };
}

function histToDoc(doc: FolioDoc, h: Hist): FolioDoc {
  return {
    ...doc,
    layers: structuredClone(h.layers) as Layer[],
    background: h.background,
    artboards: h.artboards.length ? structuredClone(h.artboards) : undefined,
    tokens: structuredClone(h.tokens),
    styles: structuredClone(h.styles ?? []),
    components: structuredClone(h.components ?? []),
    sources: structuredClone(h.sources ?? []),
    assets: structuredClone(h.assets ?? []),
  };
}

function stripHistAsset(h: Hist, assetId: string): Hist {
  return {
    ...h,
    assets: (h.assets ?? []).filter((a) => a.id !== assetId),
    layers: h.layers.map((l) => ({ ...l, objects: stripAssetFromObjects(l.objects, assetId) })),
    components: h.components.map((c) => ({
      ...c,
      variants: c.variants.map((v) => ({ ...v, objects: stripAssetFromObjects(v.objects, assetId) })),
    })),
  };
}

function commandIds(cmd: FolioCommand): string[] {
  if ("ids" in cmd && Array.isArray(cmd.ids) && cmd.ids.length) return cmd.ids;
  if ("id" in cmd && typeof cmd.id === "string") return [cmd.id];
  return [];
}

async function hydrateDocPixels(doc: FolioDoc) {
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
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;
let draftTimer: ReturnType<typeof setTimeout> | null = null;
let versionTimer: ReturnType<typeof setTimeout> | null = null;
let pendingVersionName = "";
let pendingVersionDocId = "";
let pendingVersionEpoch = 0;
let editorEpoch = 0;
let persistTail: Promise<void> = Promise.resolve();
const MAX_HISTORY = 40;

const SESSION_CLEAR = {
  selectedIds: [] as string[],
  selectedArtboardId: null as string | null,
  past: [] as Hist[],
  future: [] as Hist[],
  commandLog: [] as CommandRecord[],
  lastCommand: null as CommandRecord | null,
  proposal: null as DesignProposal | null,
  proposalDoc: null as FolioDoc | null,
  proposalPreview: false,
  editingTextId: null as string | null,
  pendingRenameId: null as string | null,
  historyCompare: null as HistoryCompare | null,
  pendingRecovery: null as PendingRecovery | null,
  versions: [] as VersionMeta[],
};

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
  pendingRenameId: string | null;
  addBoardOpen: boolean;
  adaptOpen: boolean;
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
  ignoredAuditIds: string[];
  versions: VersionMeta[];
  pendingRecovery: PendingRecovery | null;
  historyCompare: HistoryCompare | null;
  helpOpen: boolean;
  paletteOpen: boolean;

  load: (id: string) => Promise<void>;
  close: () => Promise<void>;
  setPersona: (p: Persona) => void;
  setTool: (t: ToolId) => void;
  select: (ids: string[], additive?: boolean) => void;
  renameObject: (id: string, name: string) => void;
  beginRename: (id: string | null) => void;
  reorderNode: (fromId: string, toId: string, place: "before" | "after") => void;
  selectArtboard: (id: string | null) => void;
  setActiveLayer: (id: string | null) => void;
  setView: (v: Partial<Pick<EditorState, "zoom" | "panX" | "panY">>) => void;
  fit: (cssW: number, cssH: number, compact?: boolean) => void;
  fitSelection: (cssW: number, cssH: number) => void;
  zoomBy: (factor: number, cssW: number, cssH: number) => void;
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
  importImages: (files: File[] | FileList, at?: { x: number; y: number }, source?: FolioAsset["source"]) => Promise<{ ok: boolean; count: number; error?: string }>;
  placeIcon: (iconId: string, at?: { x: number; y: number }) => CommandResult | null;
  replaceSelectedImage: (file: File) => Promise<{ ok: boolean; error?: string }>;
  cutoutSelection: () => Promise<{ ok: boolean; error?: string }>;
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
  nudgeZ: (dir: -1 | 1) => void;
  flipSelection: (axis: "h" | "v") => void;
  alignSelection: (edge: AlignEdge) => void;
  distributeSelection: (axis: "h" | "v") => void;
  matchSizeSelection: (axis: MatchSizeAxis) => void;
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
  setAdaptOpen: (v: boolean) => void;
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
  ignoreAudit: (id: string) => void;
  restoreIgnoredAudits: () => void;
  abortPending: () => void;
  resetSession: () => void;
  nameVersion: (name?: string, source?: string) => Promise<VersionMeta | null>;
  restoreVersion: (id: string) => Promise<boolean>;
  removeVersion: (id: string) => Promise<void>;
  refreshVersions: () => Promise<void>;
  restorePast: (index: number) => void;
  comparePast: (index: number) => void;
  compareVersion: (id: string) => Promise<void>;
  clearCompare: () => void;
  restoreDraft: () => Promise<boolean>;
  discardDraft: () => Promise<void>;
  flushDraft: () => Promise<void>;
  setHelpOpen: (v: boolean) => void;
  setPaletteOpen: (v: boolean) => void;
};

const prefs = typeof window !== "undefined" ? loadWorkspacePrefs() : {};

async function persistNow(expectEpoch = editorEpoch, expectId?: string) {
  const run = persistTail.then(() => persistLatest(expectEpoch, expectId), () => persistLatest(expectEpoch, expectId));
  persistTail = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

async function persistLatest(expectEpoch: number, expectId?: string) {
  const st = useEditor.getState();
  if (!st.doc) return;
  if (expectEpoch !== editorEpoch) return;
  if (expectId && st.doc.id !== expectId) return;
  const packed = { ...st.doc, updatedAt: Date.now() };
  const docId = packed.id;
  const epoch = editorEpoch;
  const recovering = !!st.pendingRecovery;
  useEditor.setState({ saveState: "saving" });
  try {
    let thumb: string | null = null;
    try {
      thumb = thumbnailDataUrl(packed);
    } catch {
      thumb = null;
    }
    if (editorEpoch !== epoch || useEditor.getState().doc?.id !== docId) return;
    await saveDocument(packed, thumb);
    if (editorEpoch !== epoch || useEditor.getState().doc?.id !== docId) return;
    if (!useEditor.getState().pendingRecovery) await clearDraft(docId);
    if (editorEpoch !== epoch) return;
    useEditor.setState((s) =>
      s.doc?.id === packed.id ? { saveState: recovering || s.pendingRecovery ? s.saveState : "saved", doc: { ...s.doc, updatedAt: packed.updatedAt } } : {},
    );
  } catch {
    if (editorEpoch !== epoch) return;
    useEditor.setState((s) => (s.doc?.id === docId ? { saveState: "error" } : {}));
  }
}

function drainPersist() {
  return persistTail;
}

function scheduleSave() {
  const st = useEditor.getState();
  if (!st.doc) return;
  const docId = st.doc.id;
  const epoch = editorEpoch;
  useEditor.setState({ saveState: "unsaved" });
  if (saveTimer) clearTimeout(saveTimer);
  if (draftTimer) clearTimeout(draftTimer);
  draftTimer = setTimeout(() => {
    const live = useEditor.getState();
    if (!live.doc || live.doc.id !== docId || editorEpoch !== epoch) return;
    if (live.pendingRecovery) return;
    void saveDraft(live.doc);
  }, 160);
  saveTimer = setTimeout(() => {
    void persistNow(epoch, docId);
  }, 700);
}

function queueAutoVersion(name: string) {
  const docId = useEditor.getState().doc?.id ?? "";
  const epoch = editorEpoch;
  if (!versionTimer) {
    pendingVersionName = name;
    pendingVersionDocId = docId;
    pendingVersionEpoch = epoch;
  }
  if (versionTimer) clearTimeout(versionTimer);
  versionTimer = setTimeout(() => {
    versionTimer = null;
    if (editorEpoch !== pendingVersionEpoch) return;
    if (useEditor.getState().doc?.id !== pendingVersionDocId) return;
    void useEditor.getState().nameVersion(pendingVersionName, "agent");
  }, 400);
}

function clearTimers() {
  if (saveTimer) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  if (draftTimer) {
    clearTimeout(draftTimer);
    draftTimer = null;
  }
  if (versionTimer) {
    clearTimeout(versionTimer);
    versionTimer = null;
  }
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
  pinnedStudio: null,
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
  pendingRenameId: null,
  addBoardOpen: false,
  adaptOpen: false,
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
  ignoredAuditIds: [],
  versions: [],
  pendingRecovery: null,
  historyCompare: null,
  helpOpen: false,
  paletteOpen: false,

  load: async (id) => {
    const prev = get().doc;
    clearTimers();
    if (prev && prev.id !== id) {
      await persistNow(editorEpoch, prev.id);
    }
    await drainPersist();
    const epoch = ++editorEpoch;
    disposeAllImages();
    set({
      status: "loading",
      preview: false,
      heldMods: [],
      helpOpen: false,
      paletteOpen: false,
      ignoredAuditIds: [],
      ...SESSION_CLEAR,
    });
    const saved = await loadDocument(id);
    const draft = await loadDraft(id);
    if (epoch !== editorEpoch) return;
    let doc = saved;
    let recovery: PendingRecovery | null = null;
    if (!doc && draft) {
      doc = draft.packed;
    } else if (doc && draft && draft.updatedAt > doc.updatedAt + 250) {
      recovery = { updatedAt: draft.updatedAt, summary: summarizeDoc(draft.packed) };
    }
    if (!doc) {
      set({ status: "missing", doc: null });
      return;
    }
    doc.openedAt = Date.now();
    await hydrateDocPixels(doc);
    if (epoch !== editorEpoch) return;
    const live = [...doc.layers].reverse().find((l) => l.kind === "vector") ?? doc.layers[0];
    const ignored = loadWorkspacePrefs().ignoredAudit?.[doc.id] ?? [];
    const versions = await listVersions(doc.id);
    if (epoch !== editorEpoch) return;
    set({
      doc,
      status: "ready",
      activeLayerId: live?.id ?? null,
      selectedArtboardId: doc.artboards?.[0]?.id ?? null,
      persona: "vector",
      tool: "move",
      selectedIds: [],
      saveState: recovery ? "unsaved" : "saved",
      persistHint: typeof indexedDB !== "undefined",
      ignoredAuditIds: ignored,
      versions,
      pendingRecovery: recovery,
      past: [],
      future: [],
      commandLog: [],
      lastCommand: null,
      proposal: null,
      proposalDoc: null,
      proposalPreview: false,
      editingTextId: null,
      historyCompare: null,
    });
    if (!recovery) void saveDocument(doc);
  },

  close: async () => {
    const current = get().doc;
    const epoch = ++editorEpoch;
    clearTimers();
    if (current) await persistNow(epoch, current.id);
    await drainPersist();
    if (epoch !== editorEpoch) return;
    const ids = new Set(current?.layers.filter((l) => l.kind === "pixel").map((l) => l.id) ?? []);
    disposeMissing(ids);
    disposeAllImages();
    set({
      doc: null,
      status: "idle",
      heldMods: [],
      helpOpen: false,
      paletteOpen: false,
      ignoredAuditIds: [],
      ...SESSION_CLEAR,
    });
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
    const nextIds = get().selectedIds;
    const pending = get().pendingRenameId;
    if (pending && !nextIds.includes(pending)) set({ pendingRenameId: null });
    const doc = get().doc;
    if (doc && ids[0]) {
      const hit = findObject(doc, ids[0]);
      if (hit) {
        set({
          activeLayerId: hit.layer.id,
          fill: hit.obj.fill,
          stroke: hit.obj.stroke,
          selectedArtboardId: hit.obj.artboardId ?? get().selectedArtboardId,
        });
        if (hit.obj.type === "text") set({ fontSize: hit.obj.fontSize, fontWeight: hit.obj.fontWeight, fontFamily: hit.obj.fontFamily });
        if (hit.obj.type === "rect" || hit.obj.type === "image") set({ rectCorner: hit.obj.corner });
        if (hit.obj.type === "polygon") set({ polygonSides: hit.obj.sides });
      }
    }
  },
  renameObject: (id, name) => {
    get().updateObjects("重新命名", (o) => (o.id === id ? { ...o, name } : o));
  },
  beginRename: (id) => set({ pendingRenameId: id }),
  reorderNode: (fromId, toId, place) => {
    get().mutate("排序", (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const next = reorderInTree(l.objects, fromId, toId, place);
        return next ? { ...l, objects: next } : l;
      }),
    }));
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
  fitSelection: (cssW, cssH) => {
    const doc = get().doc;
    if (!doc) return;
    const ids = get().selectedIds;
    const objs = ids.length ? selectedObjects(doc, ids) : [];
    if (!objs.length) {
      get().fit(cssW, cssH, cssW < 720);
      return;
    }
    const u = unionBounds(objs.map(objWorldBounds));
    const pad = Math.max(24, Math.min(u.width, u.height) * 0.08);
    set(fitRect(u.x, u.y, Math.max(8, u.width), Math.max(8, u.height), cssW, cssH, pad));
  },
  zoomBy: (factor, cssW, cssH) => {
    const st = get();
    const next = zoomAt({ x: cssW / 2, y: cssH / 2 }, st, st.zoom * factor);
    const doc = st.doc;
    if (!doc) {
      set(next);
      return;
    }
    set(clampView(next, unionFrames(doc), cssW, cssH));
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
      get().updateObjects("圓角", (o) =>
        (o.type === "rect" || o.type === "image") && selectedIds.includes(o.id) ? { ...o, corner: p.rectCorner! } : o,
      );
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
    set({
      doc: { ...next, updatedAt: Date.now() },
      past: [...get().past, snap].slice(-MAX_HISTORY),
      future: [],
      lastCommand: {
        id: uid(),
        at: Date.now(),
        op: label,
        label,
        before: "",
        after: "",
        affectedIds: [],
        ok: true,
        source: "canvas",
      },
    });
    scheduleSave();
  },

  dispatch: (raw, source = "canvas") => {
    const recId = uid();
    const at = Date.now();
    const push = (rec: CommandRecord) =>
      set((s) => ({ commandLog: [...s.commandLog, rec].slice(-MAX_HISTORY), lastCommand: rec }));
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
    const gated =
      componentSyncProposal(doc, parsed.command, source) ??
      adaptSyncProposal(doc, parsed.command, source) ??
      auditLayoutProposal(doc, parsed.command, source);
    if (gated) return get().dispatch(gated, source);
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
    const ids = result.affectedIds.length ? result.affectedIds : commandIds(parsed.command);
    const last = get().lastCommand;
    const merge =
      (parsed.command.op === "updateText" && shouldMergeText(last, ids, at, undefined, source)) ||
      shouldMergeAgentBurst(last, source, at);
    if (merge) {
      const next = syncExtent(result.doc);
      const pixelSet = new Set(next.layers.filter((l) => l.kind === "pixel").map((l) => l.id));
      disposeMissing(pixelSet);
      set((s) => {
        const log = s.commandLog.slice();
        if (log.length) log[log.length - 1] = rec;
        else log.push(rec);
        return {
          doc: { ...next, updatedAt: Date.now() },
          lastCommand: rec,
          commandLog: log.slice(-MAX_HISTORY),
          selectedIds: result.selectIds ?? s.selectedIds,
        };
      });
      scheduleSave();
      if (source === "agent" || source === "mcp") queueAutoVersion(`AI · ${result.label}`);
      return result;
    }
    get().mutate(result.label, () => result.doc!);
    if (parsed.command.op === "deleteAsset") {
      const assetId = parsed.command.id;
      disposeAssetImages(assetId);
      set((s) => ({
        past: s.past.map((h) => stripHistAsset(h, assetId)),
        future: s.future.map((h) => stripHistAsset(h, assetId)),
        clipboard: stripAssetFromObjects(s.clipboard, assetId),
      }));
    }
    if (parsed.command.op === "updateAsset") {
      disposeAssetImages(parsed.command.id);
    }
    const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : undefined;
    const layerId = typeof result.result?.layerId === "string" ? result.result.layerId : undefined;
    set((s) => ({
      commandLog: [...s.commandLog, rec].slice(-MAX_HISTORY),
      lastCommand: rec,
      selectedIds: result.selectIds ?? s.selectedIds,
      selectedArtboardId: artboardId ?? s.selectedArtboardId,
      activeLayerId: layerId ?? s.activeLayerId,
    }));
    if (source === "agent" || source === "mcp") queueAutoVersion(`AI · ${result.label}`);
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

  importImages: async (files, at, source = "upload") => {
    const list = [...files].filter((f) => f.type.startsWith("image/") || /\.svg$/i.test(f.name));
    if (!list.length) return { ok: false, count: 0, error: "沒有可匯入的圖片" };
    const cmds: FolioCommand[] = [];
    let i = 0;
    for (const file of list) {
      try {
        const parts = await fileToImageSource(file);
        if (!parts.preview) continue;
        const asset: FolioAsset = {
          id: uid(),
          name: (file.name.replace(/\.[^.]+$/, "") || "圖片").slice(0, 80),
          kind: parts.kind === "svg" ? "svg" : "raster",
          mime: parts.mime,
          width: parts.width,
          height: parts.height,
          preview: parts.preview,
          original: parts.original,
          source,
          sourceLabel: sourceLabel(source),
          createdAt: Date.now(),
        };
        cmds.push({
          op: "addImage",
          asset,
          x: at ? at.x + i * 24 : undefined,
          y: at ? at.y + i * 24 : undefined,
        });
        i += 1;
      } catch {
        /* skip unreadables */
      }
    }
    if (!cmds.length) return { ok: false, count: 0, error: "無法讀取圖片" };
    if (cmds.length === 1) get().dispatch(cmds[0], "canvas");
    else get().dispatch({ op: "batch", commands: cmds, label: "匯入圖片" }, "canvas");
    return { ok: true, count: cmds.length };
  },

  placeIcon: (iconId, at) => {
    const icon = ICON_CATALOG.find((c) => c.id === iconId);
    if (!icon) return null;
    const doc = get().doc;
    const existing = (doc?.assets ?? []).find((a) => a.source === "icon" && a.name === icon.name);
    const asset = existing ?? iconToAsset(icon);
    return get().dispatch({ op: "addImage", asset, x: at?.x, y: at?.y, name: icon.name }, "canvas");
  },

  replaceSelectedImage: async (file) => {
    const id = get().selectedIds[0];
    const doc = get().doc;
    if (!id || !doc) return { ok: false, error: "請選一張圖片" };
    const hit = findObject(doc, id);
    if (!hit || hit.obj.type !== "image") return { ok: false, error: "請選一張圖片" };
    try {
      const parts = await fileToImageSource(file);
      if (!parts.preview) return { ok: false, error: "無法讀取圖片" };
      const src: FolioAsset["source"] = "upload";
      const asset: FolioAsset = {
        id: uid(),
        name: (file.name.replace(/\.[^.]+$/, "") || "圖片").slice(0, 80),
        kind: parts.kind === "svg" ? "svg" : "raster",
        mime: parts.mime,
        width: parts.width,
        height: parts.height,
        preview: parts.preview,
        original: parts.original,
        source: src,
        sourceLabel: sourceLabel(src),
        createdAt: Date.now(),
      };
      const result = get().dispatch({ op: "replaceImage", id, asset }, "canvas");
      return result.ok ? { ok: true } : { ok: false, error: result.error?.message };
    } catch {
      return { ok: false, error: "無法讀取圖片" };
    }
  },

  cutoutSelection: async () => {
    const id = get().selectedIds[0];
    const doc = get().doc;
    if (!id || !doc) return { ok: false, error: "請選一張圖片" };
    const hit = findObject(doc, id);
    if (!hit || hit.obj.type !== "image") return { ok: false, error: "請選一張圖片" };
    const asset = findAsset(doc, hit.obj.assetId);
    if (!asset || asset.kind !== "raster") return { ok: false, error: "去背只適用點陣圖。SVG 請改顏色。" };
    const pixels = await rasterAssetPixels(asset);
    if (!pixels) return { ok: false, error: "無法讀取圖片像素" };
    const cut = cutoutFlatBackground(pixels.data, pixels.width, pixels.height);
    if (!cut.applied) return { ok: false, error: "四角顏色不一致，去背只處理單色背景，不是 AI 去背。" };
    const preview = await imageDataToPng(cut.pixels, pixels.width, pixels.height);
    if (!preview) return { ok: false, error: "無法輸出去背結果" };
    const result = get().dispatch({ op: "updateAsset", id: asset.id, patch: { preview, original: null } }, "canvas");
    return result.ok ? { ok: true } : { ok: false, error: result.error?.message };
  },

  updateObjects: (label, fn) => {
    get().mutate(label, (doc) => ({
      ...doc,
      layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: mapObjectTree(l.objects, fn) } : l)),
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

  nudgeZ: (dir) => {
    const ids = [...get().selectedIds];
    if (!ids.length) return;
    const idSet = new Set(ids);
    const apply = (doc: FolioDoc): FolioDoc => ({
      ...doc,
      layers: doc.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const objs = [...l.objects];
        if (dir > 0) {
          for (let i = objs.length - 2; i >= 0; i--) {
            if (idSet.has(objs[i]!.id) && !idSet.has(objs[i + 1]!.id)) {
              const tmp = objs[i]!;
              objs[i] = objs[i + 1]!;
              objs[i + 1] = tmp;
            }
          }
        } else {
          for (let i = 1; i < objs.length; i++) {
            if (idSet.has(objs[i]!.id) && !idSet.has(objs[i - 1]!.id)) {
              const tmp = objs[i]!;
              objs[i] = objs[i - 1]!;
              objs[i - 1] = tmp;
            }
          }
        }
        return { ...l, objects: objs };
      }),
    });
    const op = dir > 0 ? "nudgeZ" : "nudgeZDown";
    const last = get().lastCommand;
    const now = Date.now();
    if (shouldMergeRepeat(last, ids, op, now)) {
      const doc = get().doc;
      if (!doc) return;
      set({
        doc: { ...syncExtent(apply(doc)), updatedAt: now },
        lastCommand: last ? { ...last, at: now } : last,
      });
      get().markDirty();
      return;
    }
    get().mutate(dir > 0 ? "上移一層" : "下移一層", apply);
    set({
      lastCommand: {
        id: uid(),
        at: now,
        op,
        label: dir > 0 ? "上移一層" : "下移一層",
        before: "",
        after: "",
        affectedIds: ids,
        ok: true,
        source: "shortcut",
      },
    });
  },

  flipSelection: (axis) => {
    const doc = get().doc;
    if (!doc) return;
    const ids = get().selectedIds;
    const objs = selectedObjects(doc, ids).filter((o) => !o.locked);
    if (!objs.length) return;
    const next = new Map(flipMany(objs, axis).map((o) => [o.id, o]));
    get().updateObjects(axis === "h" ? "水平翻轉" : "垂直翻轉", (o) => next.get(o.id) ?? o);
  },

  alignSelection: (edge) => {
    const doc = get().doc;
    if (!doc) return;
    const ids = get().selectedIds;
    const objs = selectedObjects(doc, ids).filter((o) => !o.locked);
    if (!objs.length) return;
    const frame =
      objs.length === 1
        ? (() => {
            const ab = doc.artboards?.find((a) => a.id === get().selectedArtboardId) ?? doc.artboards?.[0];
            return ab
              ? { x: ab.x, y: ab.y, width: ab.width, height: ab.height }
              : { x: 0, y: 0, width: doc.width, height: doc.height };
          })()
        : undefined;
    const deltas = alignDeltas(objs, edge, frame);
    if (![...deltas.values()].some((d) => d.x || d.y)) return;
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
    if (![...deltas.values()].some((d) => d.x || d.y)) return;
    get().updateObjects("分布", (o) => {
      const d = deltas.get(o.id);
      return d ? translateObj(o, d.x, d.y) : o;
    });
  },

  matchSizeSelection: (axis) => {
    const doc = get().doc;
    if (!doc) return;
    const next = matchSizeObjects(selectedObjects(doc, get().selectedIds), axis);
    if (!next.length) return;
    const byId = new Map(next.map((o) => [o.id, o]));
    get().updateObjects(axis === "w" ? "等寬" : axis === "h" ? "等高" : "等尺寸", (o) => byId.get(o.id) ?? o);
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
        kind: preset.kind,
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
              const c = cloneTree(o, copy.x - src.x, copy.y - src.y);
              c.artboardId = copy.id;
              return c;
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
        objects: mapObjectTree(l.objects, (o) => (ids.has(o.id) ? rehomeObject(o, doc) : o)),
      })),
    }));
  },
  setAddBoardOpen: (v) => set({ addBoardOpen: v }),
  setAdaptOpen: (v) => set({ adaptOpen: v }),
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
      set((s) => ({ commandLog: [...s.commandLog, rec].slice(-MAX_HISTORY), lastCommand: rec }));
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
    set((s) => ({ commandLog: [...s.commandLog, rec].slice(-MAX_HISTORY), lastCommand: rec }));
    return result;
  },

  undo: () => {
    const { past, doc, future } = get();
    if (!doc || !past.length) return;
    const prev = past[past.length - 1]!;
    const cur = snapshot(doc, !!prev.pixels);
    cur.label = "重做";
    set({
      doc: restoreHist(doc, prev),
      past: past.slice(0, -1),
      future: [...future, cur],
      selectedIds: [],
      lastCommand: null,
      historyCompare: null,
      tick: get().tick + 1,
    });
    scheduleSave();
  },
  redo: () => {
    const { future, doc, past } = get();
    if (!doc || !future.length) return;
    const nxt = future[future.length - 1]!;
    const cur = snapshot(doc, !!nxt.pixels);
    cur.label = "復原";
    set({
      doc: restoreHist(doc, nxt),
      future: future.slice(0, -1),
      past: [...past, cur],
      selectedIds: [],
      lastCommand: null,
      historyCompare: null,
      tick: get().tick + 1,
    });
    scheduleSave();
  },
  setEditingText: (id) => set({ editingTextId: id }),
  flush: () => persistNow(editorEpoch, get().doc?.id),
  checkpoint: (label, withPixels = true) => {
    const doc = get().doc;
    if (!doc) return;
    const now = Date.now();
    const op = gestureOpFromLabel(label);
    const boardId = get().selectedArtboardId;
    const ids = get().selectedIds.length ? get().selectedIds : boardId ? [boardId] : [];
    const last = get().lastCommand;
    if (op && shouldMergeCanvasGesture(last, ids, op, now)) {
      if (last) set({ lastCommand: { ...last, at: now, label } });
      return;
    }
    const snap = snapshot(doc, withPixels);
    snap.label = label;
    snap.op = op ?? label;
    snap.source = "canvas";
    snap.affectedIds = ids;
    set({
      past: [...get().past, snap].slice(-MAX_HISTORY),
      future: [],
      lastCommand: {
        id: uid(),
        at: now,
        op: op ?? label,
        label,
        before: "",
        after: "",
        affectedIds: ids,
        ok: true,
        source: "canvas",
      },
    });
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
        layers: doc.layers.map((l) => (l.kind === "vector" ? { ...l, objects: mapObjectTree(l.objects, fn) } : l)),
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
    const result = get().dispatch({ op: "batch", commands: p.commands, label: p.title }, "canvas");
    if (result.ok) void get().nameVersion(`AI · ${p.title}`, p.source);
    return result;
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
  ignoreAudit: (id) => {
    const next = [...new Set([...get().ignoredAuditIds, id])];
    set({ ignoredAuditIds: next });
    const docId = get().doc?.id;
    if (!docId) return;
    const cur = loadWorkspacePrefs();
    saveWorkspacePrefs({ ignoredAudit: { ...cur.ignoredAudit, [docId]: next } });
  },
  restoreIgnoredAudits: () => {
    set({ ignoredAuditIds: [] });
    const docId = get().doc?.id;
    if (!docId) return;
    const cur = loadWorkspacePrefs();
    const map = { ...(cur.ignoredAudit ?? {}) };
    delete map[docId];
    saveWorkspacePrefs({ ignoredAudit: map });
  },
  abortPending: () => {
    get().rejectProposal();
    set({ historyCompare: null, lastCommand: null });
  },
  resetSession: () => {
    clearTimers();
    set({
      ...SESSION_CLEAR,
      heldMods: [],
      helpOpen: false,
      paletteOpen: false,
    });
  },
  nameVersion: async (name, source = "manual") => {
    const doc = get().doc;
    if (!doc) return null;
    const label = (name?.trim() || `版本 ${get().versions.length + 1}`).slice(0, 80);
    const meta = await saveVersion({
      docId: doc.id,
      name: label,
      source,
      summary: summarizeDoc(doc),
      packed: packDoc(doc),
    });
    const versions = await listVersions(doc.id);
    if (get().doc?.id !== doc.id) return meta;
    set({ versions });
    return meta;
  },
  restoreVersion: async (id) => {
    const rec = await loadVersion(id);
    const doc = get().doc;
    if (!rec || !doc || rec.docId !== doc.id) return false;
    get().mutate(`還原「${rec.name}」`, () => rec.packed);
    const live = get().doc;
    if (live) await hydrateDocPixels(live);
    requestCanvasPaint();
    return true;
  },
  removeVersion: async (id) => {
    await deleteVersion(id);
    const docId = get().doc?.id;
    if (!docId) return;
    const versions = await listVersions(docId);
    set({ versions });
  },
  refreshVersions: async () => {
    const docId = get().doc?.id;
    if (!docId) return;
    const versions = await listVersions(docId);
    set({ versions });
  },
  restorePast: (index) => {
    const n = get().past.length - index;
    for (let i = 0; i < n; i++) get().undo();
  },
  comparePast: (index) => {
    const { past, doc } = get();
    const snap = past[index];
    if (!doc || !snap) return;
    const before = histToDoc(doc, snap);
    const after = index >= past.length - 1 ? doc : histToDoc(doc, past[index + 1]!);
    set({ historyCompare: { title: snap.label || "步驟", diff: diffDocs(before, after) } });
  },
  compareVersion: async (id) => {
    const rec = await loadVersion(id);
    const doc = get().doc;
    if (!rec || !doc || rec.docId !== doc.id) return;
    set({ historyCompare: { title: rec.name, diff: diffDocs(rec.packed, doc) } });
  },
  clearCompare: () => set({ historyCompare: null }),
  restoreDraft: async () => {
    const id = get().doc?.id;
    if (!id) return false;
    const draft = await loadDraft(id);
    if (!draft) return false;
    get().mutate("恢復草稿", () => draft.packed);
    const live = get().doc;
    if (live) await hydrateDocPixels(live);
    set({ pendingRecovery: null, saveState: "unsaved" });
    requestCanvasPaint();
    return true;
  },
  discardDraft: async () => {
    const id = get().doc?.id;
    if (id) await clearDraft(id);
    set({ pendingRecovery: null });
  },
  flushDraft: async () => {
    const st = get();
    if (!st.doc || st.pendingRecovery) return;
    await saveDraft(st.doc);
  },
  setHelpOpen: (v) => set({ helpOpen: v, paletteOpen: v ? false : get().paletteOpen }),
  setPaletteOpen: (v) => set({ paletteOpen: v, helpOpen: v ? false : get().helpOpen }),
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

import { coerceVecObj } from "@/lib/commands/coerce";
import {
  COMMAND_LABEL,
  type ApplyContext,
  type CommandApplyResult,
  type CommandErrorCode,
  type CommandOp,
  type FolioCommand,
  type ObjectPatch,
} from "@/lib/commands/types";
import { applyDesignCommand, applyObjectPatchExtras, applyUpdateToken } from "@/lib/commands/design-ops";
import { applyAssetCommand, applyImagePatch } from "@/lib/commands/asset-ops";
import { MAX_SNAPSHOT_CHARS } from "@/lib/commands/parse";
import { deleteByIds, findObject, mapByIds, replaceObject, summarizeDoc, walkObjects } from "@/lib/commands/walk";
import { applyAdaptSpec } from "@/lib/design/adapt";
import { makeArtboard, migrateLegacyToArtboards, nextArtboardOrigin, rehomeObject, syncExtent } from "@/lib/documents/artboards";
import { makeGroup, makeLayer, makeRect, makeText, nextName, noneFill, solid } from "@/lib/documents/factory";
import type { ExternalSource, FolioDoc, GroupObj, Layer, Stroke, VecObj } from "@/lib/documents/types";
import { objWorldBounds, scaleObj, translateObj, unionBounds } from "@/lib/editor/geometry";
import { makeExternalSource, patchSource, uniquePalette, viewportSize } from "@/lib/site/source";
import { hostnameOf, sanitizeSiteUrl, storedHref } from "@/lib/site/url";

function fail(op: string, code: CommandErrorCode, message: string, before = ""): CommandApplyResult {
  return {
    ok: false,
    op,
    label: COMMAND_LABEL[op as CommandOp] ?? op,
    before,
    after: before,
    affectedIds: [],
    error: { code, message },
  };
}

function ok(
  op: CommandOp,
  doc: FolioDoc,
  before: string,
  affectedIds: string[],
  extra?: { selectIds?: string[]; result?: Record<string, unknown>; label?: string },
): CommandApplyResult {
  const next = syncExtent({ ...doc, updatedAt: Date.now() });
  return {
    ok: true,
    op,
    label: extra?.label ?? COMMAND_LABEL[op],
    before,
    after: summarizeDoc(next),
    affectedIds,
    doc: next,
    selectIds: extra?.selectIds,
    result: extra?.result,
  };
}

function withLayers(doc: FolioDoc, layers: Layer[]): FolioDoc {
  return { ...doc, layers };
}

function mapLayers(doc: FolioDoc, fn: (layer: Layer) => Layer): FolioDoc {
  return withLayers(doc, doc.layers.map(fn));
}

function collectHits(doc: FolioDoc, ids: string[]) {
  const set = new Set(ids);
  const hits: { obj: VecObj; layer: Layer; parent: GroupObj | null }[] = [];
  walkObjects(doc, (h) => {
    if (set.has(h.obj.id)) hits.push(h);
  });
  return hits;
}

function splitLocked(hits: { obj: VecObj }[]) {
  const free = hits.filter((h) => !h.obj.locked);
  const locked = hits.filter((h) => h.obj.locked);
  return { free, locked };
}

function applyPatch(obj: VecObj, patch: ObjectPatch): VecObj {
  const next: VecObj = { ...obj };
  if (patch.name != null) next.name = patch.name;
  if (patch.visible != null) next.visible = patch.visible;
  if (patch.locked != null) next.locked = patch.locked;
  if (patch.opacity != null) next.opacity = patch.opacity;
  if (patch.x != null) next.x = patch.x;
  if (patch.y != null) next.y = patch.y;
  if (patch.rotation != null) next.rotation = patch.rotation;
  if (patch.fill) next.fill = patch.fill;
  if (patch.stroke) next.stroke = { ...obj.stroke, ...patch.stroke } as Stroke;
  if (patch.artboardId !== undefined) next.artboardId = patch.artboardId;
  if (patch.width != null && "width" in next) (next as { width: number }).width = Math.max(1, patch.width);
  if (patch.height != null && "height" in next) (next as { height: number }).height = Math.max(1, patch.height);
  if (patch.corner != null && next.type === "rect") next.corner = Math.max(0, patch.corner);
  if (patch.corner != null && next.type === "image") next.corner = Math.max(0, patch.corner);
  if (next.type === "image") {
    return applyObjectPatchExtras(applyImagePatch(next, patch), patch);
  }
  if (patch.x2 != null && next.type === "line") next.x2 = patch.x2;
  if (patch.y2 != null && next.type === "line") next.y2 = patch.y2;
  if (next.type === "text") {
    if (patch.text != null) next.text = patch.text;
    if (patch.fontSize != null) next.fontSize = Math.max(8, patch.fontSize);
    if (patch.fontWeight != null) next.fontWeight = patch.fontWeight;
    if (patch.fontFamily != null) next.fontFamily = patch.fontFamily;
    if (patch.align != null) next.align = patch.align;
    if (patch.bindKey !== undefined) next.bindKey = patch.bindKey || undefined;
    if (patch.letterSpacing != null) next.letterSpacing = patch.letterSpacing;
    if (patch.lineHeight != null) next.lineHeight = patch.lineHeight;
    if (patch.paragraphSpacing != null) next.paragraphSpacing = Math.max(0, patch.paragraphSpacing);
    if (patch.list === "none" || patch.list === "bullet" || patch.list === "number") next.list = patch.list === "none" ? undefined : patch.list;
    if (patch.autoHeight != null) {
      next.autoHeight = patch.autoHeight;
      if (patch.autoHeight) next.height = undefined;
    }
    if (patch.height != null && patch.autoHeight !== true) {
      next.height = Math.max(1, patch.height);
      next.autoHeight = false;
    }
    if (patch.boxFill !== undefined) next.boxFill = patch.boxFill || undefined;
    if (patch.fontTokenId !== undefined) next.fontTokenId = patch.fontTokenId || undefined;
    if (patch.typeTokenId !== undefined) next.typeTokenId = patch.typeTokenId || undefined;
    if (
      patch.fontSize != null ||
      patch.fontWeight != null ||
      patch.lineHeight != null ||
      patch.letterSpacing != null ||
      patch.fontFamily != null ||
      patch.align != null ||
      patch.list != null ||
      patch.paragraphSpacing != null
    ) {
      if (patch.typeTokenId === undefined) next.typeTokenId = undefined;
      if (patch.styleId === undefined) next.styleId = undefined;
    }
    if (patch.fontFamily != null && patch.fontTokenId === undefined) next.fontTokenId = undefined;
  }
  return applyObjectPatchExtras(next, patch);
}

function pickVectorLayer(doc: FolioDoc, layerId?: string, fallback?: string | null): { layers: Layer[]; layer: Layer } {
  const layers = doc.layers.map((l) => ({ ...l, objects: [...l.objects] }));
  let layer =
    layers.find((l) => l.id === (layerId ?? fallback ?? "") && l.kind === "vector" && !l.locked) ??
    [...layers].reverse().find((l) => l.kind === "vector" && !l.locked && l.visible);
  if (!layer) {
    layer = makeLayer("vector", nextName(layers.map((l) => l.name), "圖層"));
    layers.push(layer);
  }
  return { layers, layer };
}

function ungroupList(objects: VecObj[], ids: Set<string>): { objects: VecObj[]; affected: string[]; children: string[] } {
  const out: VecObj[] = [];
  const affected: string[] = [];
  const children: string[] = [];
  for (const obj of objects) {
    if (ids.has(obj.id) && obj.type === "group" && !obj.locked) {
      affected.push(obj.id);
      for (const child of obj.children) {
        children.push(child.id);
        out.push(child);
      }
    } else if (obj.type === "group") {
      const inner = ungroupList(obj.children, ids);
      affected.push(...inner.affected);
      children.push(...inner.children);
      out.push({ ...obj, children: inner.objects });
    } else {
      out.push(obj);
    }
  }
  return { objects: out, affected, children };
}

function hostnameOfSafe(url: string) {
  try {
    return hostnameOf(url);
  } catch {
    return "網站";
  }
}

function cleanImportedHref(raw: string): { ok: true; href: string; stripped: string[] } | { ok: false; message: string; stripped: string[] } {
  const trimmed = raw.trim();
  const relative = trimmed.startsWith("/") && !trimmed.startsWith("//");
  const sanitized = sanitizeSiteUrl(trimmed);
  if (!sanitized.ok) return sanitized;
  if (relative) {
    const u = sanitized.url;
    return { ok: true, href: `${u.pathname}${u.search}${u.hash}`, stripped: sanitized.stripped };
  }
  return { ok: true, href: storedHref(sanitized.url), stripped: sanitized.stripped };
}

function applyImportSite(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "importSite" }>): CommandApplyResult {
  const before = summarizeDoc(doc);
  const sanitized = cmd.url
    ? cleanImportedHref(cmd.url)
    : cmd.snapshotImage
      ? { ok: true as const, href: "", stripped: [] as string[] }
      : { ok: false as const, message: "網址無效", stripped: [] as string[] };
  if (!sanitized.ok && !cmd.snapshotImage) return fail("importSite", "invalid", sanitized.message, before);
  const cleanUrl = sanitized.ok ? sanitized.href : cmd.url || "";
  if (cmd.mode === "snapshot" && !cmd.snapshotImage && cmd.reconstruct !== true && !(cmd.title || cmd.headings?.length || cmd.colors?.length)) {
    return fail("importSite", "invalid", "Snapshot 模式需要上傳截圖或設計稿，Folio 不會去截跨來源 iframe。", before);
  }
  if (cmd.snapshotImage && cmd.snapshotImage.length > MAX_SNAPSHOT_CHARS) {
    return fail("importSite", "invalid", "截圖太大，請壓縮後再上傳", before);
  }
  const mode = cmd.mode ?? "snapshot";
  const reconstruct = cmd.reconstruct ?? (!cmd.mode && !cmd.snapshotImage);
  const title = (cmd.name || cmd.title || (cleanUrl ? hostnameOfSafe(cleanUrl) : "") || (mode === "snapshot" ? "截圖" : "網站")).slice(0, 80);
  const theme = cmd.themeColor && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cmd.themeColor) ? cmd.themeColor : "#161618";
  const vp = cmd.viewport ?? (mode === "live" || mode === "cooperative" ? "phone" : "phone");
  const size = viewportSize(vp);
  const width = Math.max(8, Math.round(cmd.width ?? (reconstruct ? 390 : size.width)));
  const height = Math.max(8, Math.round(cmd.height ?? (reconstruct ? 640 : size.height)));
  const base = migrateLegacyToArtboards(doc);
  const origin = nextArtboardOrigin(base, width);
  const background = cmd.background ?? "#f3f1ec";
  const source = makeExternalSource({
    mode,
    name: title,
    url: cleanUrl,
    viewport: cmd.viewport ?? vp,
    width,
    height,
    background,
    zoom: cmd.zoom,
    interactive: cmd.interactive,
    notes: cmd.notes,
    snapshotImage: cmd.snapshotImage,
    frameStatus: cmd.frameStatus,
    palette: uniquePalette([theme, ...(cmd.colors ?? [])]),
  });
  const board = {
    ...makeArtboard(nextName((base.artboards ?? []).map((a) => a.name), title), width, height, origin, background),
    sourceUrl: cleanUrl || undefined,
    sourceId: source.id,
  };
  let layers = base.layers.map((l) => ({ ...l, objects: [...l.objects] }));
  const placed: VecObj[] = [];
  if (reconstruct) {
    const x = board.x;
    const y = board.y;
    const ink = solid("#161618");
    const paper = solid("#f3f1ec");
    const objects: VecObj[] = [
      makeRect({
        name: "頂欄",
        x,
        y,
        width,
        height: 72,
        fill: solid(theme),
        stroke: { color: theme, width: 0, opacity: 1, cap: "round", join: "round", dash: [], align: "center" },
      }),
      makeRect({ name: "內容底", x, y: y + 72, width, height: height - 72, fill: paper }),
      makeText({
        name: "站名",
        x: x + 24,
        y: y + 22,
        text: title,
        width: Math.max(80, width - 48),
        fontSize: 20,
        fontWeight: 600,
        fill: paper,
        bindKey: "title",
      }),
      makeText({
        name: "說明",
        x: x + 24,
        y: y + 96,
        text: (cmd.description || "尚未提供說明").slice(0, 180),
        width: Math.max(80, width - 48),
        fontSize: 14,
        fontWeight: 400,
        fill: ink,
        bindKey: "body",
      }),
    ];
    let yy = y + 180;
    for (const heading of (cmd.headings ?? []).slice(0, 4)) {
      objects.push(
        makeText({
          name: heading.slice(0, 24),
          x: x + 24,
          y: yy,
          text: heading,
          width: Math.max(80, width - 48),
          fontSize: 16,
          fontWeight: 600,
          fill: ink,
        }),
      );
      yy += 36;
    }
    const colors = (cmd.colors ?? []).slice(0, 6);
    colors.forEach((c, i) => {
      objects.push(
        makeRect({
          name: c,
          x: x + 24 + i * 56,
          y: y + height - 88,
          width: 48,
          height: 48,
          corner: 8,
          fill: solid(c),
        }),
      );
    });
    objects.push(
      makeText({
        name: "來源",
        x: x + 24,
        y: y + height - 32,
        text: `自 ${hostnameOfSafe(cleanUrl)} 匯入的視覺稿`,
        width: Math.max(80, width - 48),
        fontSize: 11,
        fontWeight: 400,
        fill: solid("#8a909a"),
      }),
    );
    placed.push(...objects.map((o) => ({ ...o, artboardId: board.id, fill: o.fill.kind === "none" ? noneFill() : o.fill })));
    const picked = pickVectorLayer({ ...base, layers });
    layers = picked.layers;
    picked.layer.objects = [...picked.layer.objects, ...placed];
  }
  if (cmd.snapshotImage) {
    const pixel = makeLayer("pixel", `${title} 截圖`);
    pixel.pixelsByBoard = { [board.id]: cmd.snapshotImage };
    layers = [...layers, pixel];
  }
  const palette = uniquePalette([theme, ...(cmd.colors ?? [])]);
  const existingColor = new Set((base.tokens ?? []).filter((t) => t.kind === "color").map((t) => t.value.toLowerCase()));
  const extraTokens = palette
    .filter((c) => !existingColor.has(c.toLowerCase()))
    .map((c, i) => ({
      id: `site-${board.id.slice(0, 8)}-${i}`,
      name: i === 0 ? `${title} 主色` : `${title} ${c}`,
      kind: "color" as const,
      value: c,
    }));
  const next: FolioDoc = {
    ...base,
    artboards: [...(base.artboards ?? []), board],
    layers,
    tokens: [...(base.tokens ?? []), ...extraTokens],
    sources: [...(base.sources ?? []), source],
  };
  const modeLabel = mode === "live" ? "Live" : mode === "cooperative" ? "Cooperative" : "Snapshot";
  return ok("importSite", next, before, [board.id, source.id, ...placed.map((o) => o.id)], {
    selectIds: [],
    result: {
      artboardId: board.id,
      sourceId: source.id,
      url: cleanUrl,
      title,
      themeColor: theme,
      mode,
      stripped: sanitized.ok ? sanitized.stripped : [],
    },
    label: `匯入網站（${modeLabel}）`,
  });
}

function applyUpdateSite(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "updateSite" }>): CommandApplyResult {
  const before = summarizeDoc(doc);
  const src = doc.sources?.find((s) => s.id === cmd.sourceId);
  if (!src) return fail("updateSite", "not_found", "找不到這個網站來源", before);
  const patch = cmd.patch;
  const nextSrc: ExternalSource = { ...src, updatedAt: Date.now() };
  if (patch.mode) {
    nextSrc.mode = patch.mode;
    if (patch.mode === "cooperative" && nextSrc.coopStatus !== "connected") nextSrc.coopStatus = "waiting";
    if (patch.mode !== "cooperative") {
      nextSrc.coopStatus = undefined;
      nextSrc.coopSelectedId = null;
    }
    if (patch.mode !== "snapshot") {
      /* keep snapshot image for fallback */
    }
  }
  if (patch.name != null) nextSrc.name = patch.name.slice(0, 80);
  if (patch.viewport) {
    nextSrc.viewport = patch.viewport;
    if (patch.width == null && patch.height == null && patch.viewport !== "custom") {
      const size = viewportSize(patch.viewport);
      nextSrc.width = size.width;
      nextSrc.height = size.height;
    }
  }
  if (patch.width != null) nextSrc.width = Math.max(8, Math.round(patch.width));
  if (patch.height != null) nextSrc.height = Math.max(8, Math.round(patch.height));
  if (patch.background != null) nextSrc.background = patch.background;
  if (patch.zoom != null) nextSrc.zoom = Math.min(4, Math.max(0.25, patch.zoom));
  if (patch.interactive != null) nextSrc.interactive = patch.interactive;
  if (patch.notes != null) nextSrc.notes = patch.notes.slice(0, 400);
  if (patch.snapshotImage === null) nextSrc.snapshotImage = undefined;
  else if (typeof patch.snapshotImage === "string") {
    if (patch.snapshotImage.length > MAX_SNAPSHOT_CHARS) {
      return fail("updateSite", "invalid", "截圖太大，請壓縮後再上傳", before);
    }
    nextSrc.snapshotImage = patch.snapshotImage;
  }
  if (patch.frameStatus) nextSrc.frameStatus = patch.frameStatus;
  if (patch.coopStatus) nextSrc.coopStatus = patch.coopStatus;
  if (patch.coopSelectedId !== undefined) nextSrc.coopSelectedId = patch.coopSelectedId;
  let next = patchSource(doc, src.id, nextSrc);
  const linked = (next.artboards ?? []).map((a) => {
    if (a.sourceId !== src.id) return a;
    return {
      ...a,
      width: nextSrc.width,
      height: nextSrc.height,
      background: nextSrc.background,
      name: a.name === src.name ? nextSrc.name : a.name,
      sourceUrl: nextSrc.url || a.sourceUrl,
    };
  });
  next = { ...next, artboards: linked };
  if (typeof patch.snapshotImage === "string") {
    const board = linked.find((a) => a.sourceId === src.id);
    if (board) {
      const pixel = next.layers.find((l) => l.kind === "pixel" && l.pixelsByBoard?.[board.id]);
      if (pixel) {
        next = {
          ...next,
          layers: next.layers.map((l) =>
            l.id === pixel.id ? { ...l, pixelsByBoard: { ...l.pixelsByBoard, [board.id]: patch.snapshotImage as string } } : l,
          ),
        };
      } else {
        const layer = makeLayer("pixel", `${nextSrc.name} 截圖`);
        layer.pixelsByBoard = { [board.id]: patch.snapshotImage };
        next = { ...next, layers: [...next.layers, layer] };
      }
    }
  }
  return ok("updateSite", next, before, [src.id, ...linked.filter((a) => a.sourceId === src.id).map((a) => a.id)], {
    result: { sourceId: src.id, mode: nextSrc.mode },
  });
}

const NESTED_BLOCK = new Set(["batch", "proposeChanges", "publish"]);

function applyNested(doc: FolioDoc, commands: FolioCommand[], ctx: ApplyContext, before: string, op: CommandOp): CommandApplyResult {
  let current = doc;
  const affected: string[] = [];
  const steps: { op: string; label: string; affectedIds: string[] }[] = [];
  for (const inner of commands) {
    if (NESTED_BLOCK.has(inner.op)) return fail(op, "invalid", `不可巢狀 ${inner.op}`, before);
    const r = applyCommand(current, inner, ctx);
    if (!r.ok) return { ...r, op, label: COMMAND_LABEL[op] };
    if (r.doc) current = r.doc;
    affected.push(...r.affectedIds);
    steps.push({ op: r.op, label: r.label, affectedIds: r.affectedIds });
  }
  return ok(op, current, before, [...new Set(affected)], { result: { steps, count: commands.length } });
}

export function applyCommand(doc: FolioDoc, cmd: FolioCommand, ctx: ApplyContext = {}): CommandApplyResult {
  const designed = applyDesignCommand(doc, cmd, ctx);
  if (designed) return designed;
  const assets = applyAssetCommand(doc, cmd, ctx);
  if (assets) return assets;
  const before = summarizeDoc(doc);
  switch (cmd.op) {
    case "addObject": {
      const obj = coerceVecObj(cmd.object);
      if (!obj) return fail(cmd.op, "invalid", "無法建立物件", before);
      const { layers, layer } = pickVectorLayer(doc, cmd.layerId, ctx.activeLayerId);
      let placed: VecObj = { ...obj };
      if (cmd.artboardId !== undefined) placed = { ...placed, artboardId: cmd.artboardId };
      else placed = rehomeObject({ ...placed, artboardId: placed.artboardId ?? ctx.selectedArtboardId ?? null }, doc);
      layer.objects = [...layer.objects, placed];
      return ok(cmd.op, withLayers(doc, layers), before, [placed.id], {
        selectIds: [placed.id],
        result: { layerId: layer.id, artboardId: placed.artboardId ?? null },
      });
    }
    case "updateObject": {
      const hit = findObject(doc, cmd.id);
      if (!hit) return fail(cmd.op, "not_found", `找不到物件 ${cmd.id}`, before);
      if (hit.obj.locked && cmd.patch.locked !== false) return fail(cmd.op, "locked", "物件已鎖定", before);
      const nextObj = applyPatch(hit.obj, cmd.patch);
      const layers = doc.layers.map((l) => {
        if (l.id !== hit.layer.id) return l;
        const inner = replaceObject(l.objects, cmd.id, nextObj);
        return { ...l, objects: inner.objects };
      });
      return ok(cmd.op, withLayers(doc, layers), before, [cmd.id], { selectIds: [cmd.id] });
    }
    case "deleteObjects": {
      const hits = collectHits(doc, cmd.ids);
      if (!hits.length) return fail(cmd.op, "not_found", "找不到要刪除的物件", before);
      const { free, locked } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "物件已鎖定", before);
      const ids = new Set(free.map((h) => h.obj.id));
      const next = mapLayers(doc, (l) => (l.kind === "vector" ? { ...l, objects: deleteByIds(l.objects, ids) } : l));
      return ok(cmd.op, next, before, [...ids], {
        selectIds: [],
        result: locked.length ? { skippedLocked: locked.map((h) => h.obj.id) } : undefined,
      });
    }
    case "moveObjects": {
      const hits = collectHits(doc, cmd.ids);
      if (!hits.length) return fail(cmd.op, "not_found", "找不到要移動的物件", before);
      const { free } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "物件已鎖定", before);
      const ids = new Set(free.map((h) => h.obj.id));
      const next = mapLayers(doc, (l) =>
        l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, (o) => translateObj(o, cmd.dx, cmd.dy)) } : l,
      );
      return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
    }
    case "scaleObjects": {
      if (!Number.isFinite(cmd.sx) || cmd.sx === 0) return fail(cmd.op, "invalid", "sx 不可為 0", before);
      const sy = cmd.sy ?? cmd.sx;
      if (!Number.isFinite(sy) || sy === 0) return fail(cmd.op, "invalid", "sy 不可為 0", before);
      const hits = collectHits(doc, cmd.ids);
      if (!hits.length) return fail(cmd.op, "not_found", "找不到要縮放的物件", before);
      const { free } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "物件已鎖定", before);
      const ids = new Set(free.map((h) => h.obj.id));
      const box = unionBounds(free.map((h) => objWorldBounds(h.obj)));
      const origin =
        cmd.origin === "topLeft" ? { x: box.x, y: box.y } : { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const next = mapLayers(doc, (l) =>
        l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, (o) => scaleObj(o, cmd.sx, sy, origin)) } : l,
      );
      return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
    }
    case "rotateObjects": {
      const hits = collectHits(doc, cmd.ids);
      if (!hits.length) return fail(cmd.op, "not_found", "找不到要旋轉的物件", before);
      const { free } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "物件已鎖定", before);
      const ids = new Set(free.map((h) => h.obj.id));
      const next = mapLayers(doc, (l) =>
        l.kind === "vector"
          ? {
              ...l,
              objects: mapByIds(l.objects, ids, (o) => ({
                ...o,
                rotation: cmd.absolute ? cmd.rotation : o.rotation + cmd.rotation,
              })),
            }
          : l,
      );
      return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
    }
    case "groupObjects": {
      const idSet = new Set(cmd.ids);
      if (idSet.size < 2) return fail(cmd.op, "invalid", "群組至少需要兩個物件", before);
      const collected: VecObj[] = [];
      let host = -1;
      const layers = doc.layers.map((l, i) => {
        if (l.kind !== "vector") return l;
        const keep: VecObj[] = [];
        for (const o of l.objects) {
          if (idSet.has(o.id)) {
            if (o.locked) continue;
            collected.push(o);
            host = i;
          } else keep.push(o);
        }
        return { ...l, objects: keep };
      });
      if (collected.length < 2 || host < 0) return fail(cmd.op, "invalid", "群組至少需要兩個未鎖定物件", before);
      const group = makeGroup(collected);
      const layer = layers[host]!;
      layers[host] = { ...layer, objects: [...layer.objects, group] };
      return ok(cmd.op, withLayers(doc, layers), before, [group.id, ...collected.map((o) => o.id)], {
        selectIds: [group.id],
      });
    }
    case "ungroupObjects": {
      const ids = new Set(cmd.ids);
      let affected: string[] = [];
      let children: string[] = [];
      const layers = doc.layers.map((l) => {
        if (l.kind !== "vector") return l;
        const inner = ungroupList(l.objects, ids);
        affected = affected.concat(inner.affected);
        children = children.concat(inner.children);
        return { ...l, objects: inner.objects };
      });
      if (!affected.length) return fail(cmd.op, "not_found", "沒有可解散的群組", before);
      return ok(cmd.op, withLayers(doc, layers), before, affected, { selectIds: children });
    }
    case "reorderLayer": {
      const layers = [...doc.layers];
      const i = layers.findIndex((l) => l.id === cmd.layerId);
      const j = i + cmd.dir;
      if (i < 0) return fail(cmd.op, "not_found", "找不到圖層", before);
      if (j < 0 || j >= layers.length) return fail(cmd.op, "invalid", "圖層已在盡頭", before);
      const tmp = layers[i]!;
      layers[i] = layers[j]!;
      layers[j] = tmp;
      return ok(cmd.op, withLayers(doc, layers), before, [cmd.layerId], { result: { layerId: cmd.layerId, dir: cmd.dir } });
    }
    case "updateText": {
      const ids = cmd.ids ?? (cmd.id ? [cmd.id] : []);
      const hits = collectHits(doc, ids).filter((h) => h.obj.type === "text");
      if (!hits.length) return fail(cmd.op, "not_found", "找不到文字物件", before);
      const { free } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "文字已鎖定", before);
      const idSet = new Set(free.map((h) => h.obj.id));
      const patch: ObjectPatch = {
        text: cmd.text,
        bindKey: cmd.bindKey,
        fontSize: cmd.fontSize,
        fontWeight: cmd.fontWeight,
        fontFamily: cmd.fontFamily,
        align: cmd.align,
        letterSpacing: cmd.letterSpacing,
        lineHeight: cmd.lineHeight,
        autoHeight: cmd.autoHeight,
        height: cmd.height,
        paragraphSpacing: cmd.paragraphSpacing,
        list: cmd.list,
        boxFill: cmd.boxFill,
        fontTokenId: cmd.fontTokenId,
        typeTokenId: cmd.typeTokenId,
      };
      const next = mapLayers(doc, (l) =>
        l.kind === "vector"
          ? { ...l, objects: mapByIds(l.objects, idSet, (o) => (o.type === "text" ? applyPatch(o, patch) : o)) }
          : l,
      );
      return ok(cmd.op, next, before, [...idSet], { selectIds: [...idSet] });
    }
    case "updateColor": {
      const hits = collectHits(doc, cmd.ids);
      if (!hits.length) return fail(cmd.op, "not_found", "找不到物件", before);
      const { free } = splitLocked(hits);
      if (!free.length) return fail(cmd.op, "locked", "物件已鎖定", before);
      const idSet = new Set(free.map((h) => h.obj.id));
      const color = cmd.color;
      const opacity = cmd.opacity;
      const next = mapLayers(doc, (l) =>
        l.kind === "vector"
          ? {
              ...l,
              objects: mapByIds(l.objects, idSet, (o) => {
                if (cmd.target === "stroke") {
                  return {
                    ...o,
                    strokeTokenId: undefined,
                    stroke: { ...o.stroke, color, opacity: opacity ?? o.stroke.opacity, width: o.stroke.width || 1 },
                  };
                }
                if (o.fill.kind === "solid") return { ...o, fillTokenId: undefined, fill: { kind: "solid", color, opacity: opacity ?? o.fill.opacity } };
                if (o.fill.kind === "none") return { ...o, fillTokenId: undefined, fill: { kind: "solid", color, opacity: opacity ?? 1 } };
                return o;
              }),
            }
          : l,
      );
      return ok(cmd.op, next, before, [...idSet], { selectIds: [...idSet] });
    }
    case "updateToken":
      return applyUpdateToken(doc, cmd, before);
    case "batch": {
      if (!cmd.commands.length) return fail(cmd.op, "invalid", "批次是空的", before);
      const result = applyNested(doc, cmd.commands, ctx, before, "batch");
      if (!result.ok) return result;
      return { ...result, label: cmd.label?.trim() || result.label };
    }
    case "proposeChanges": {
      if (!cmd.commands.length) return fail(cmd.op, "invalid", "沒有建議的變更", before);
      const preview = applyNested(doc, cmd.commands, ctx, before, "batch");
      if (!preview.ok) {
        return fail(cmd.op, preview.error?.code ?? "invalid", `無法預覽：${preview.error?.message ?? "指令失敗"}`, before);
      }
      return {
        ok: true,
        op: cmd.op,
        label: cmd.title,
        before,
        after: preview.after,
        affectedIds: preview.affectedIds,
        doc: preview.doc,
        result: {
          title: cmd.title,
          summary: cmd.summary ?? "",
          commands: cmd.commands,
          previewAfter: preview.after,
          steps: preview.result?.steps,
          isProposal: true,
        },
      };
    }
    case "createArtboard": {
      const base = migrateLegacyToArtboards(doc);
      const origin =
        cmd.x != null && cmd.y != null ? { x: cmd.x, y: cmd.y } : nextArtboardOrigin(base, cmd.width);
      const board = makeArtboard(
        nextName((base.artboards ?? []).map((a) => a.name), cmd.name),
        cmd.width,
        cmd.height,
        origin,
        cmd.background ?? "#f3f1ec",
        { kind: cmd.kind, parentId: cmd.parentId },
      );
      const next: FolioDoc = { ...base, artboards: [...(base.artboards ?? []), board] };
      return ok(cmd.op, next, before, [board.id], { selectIds: [], result: { artboardId: board.id } });
    }
    case "resizeArtboard": {
      const applied = applyAdaptSpec(doc, {
        sourceId: cmd.id,
        width: cmd.width,
        height: cmd.height,
        mode: cmd.mode,
        placement: "in-place",
        name: cmd.name,
        kind: cmd.kind,
      });
      if ("error" in applied) return fail(cmd.op, "not_found", applied.error, before);
      return ok(cmd.op, applied.doc, before, [applied.artboardId], {
        selectIds: [],
        result: { artboardId: applied.artboardId, mode: cmd.mode, placement: "in-place" },
      });
    }
    case "adaptArtboard": {
      const applied = applyAdaptSpec(doc, {
        sourceId: cmd.sourceId,
        width: cmd.width,
        height: cmd.height,
        mode: cmd.mode,
        placement: cmd.placement ?? "copy",
        name: cmd.name,
        kind: cmd.kind,
        background: cmd.background,
      });
      if ("error" in applied) return fail(cmd.op, "not_found", applied.error, before);
      return ok(cmd.op, applied.doc, before, [applied.artboardId, cmd.sourceId], {
        selectIds: [],
        result: { artboardId: applied.artboardId, sourceId: cmd.sourceId, mode: cmd.mode },
      });
    }
    case "importSite":
      return applyImportSite(doc, cmd);
    case "updateSite":
      return applyUpdateSite(doc, cmd);
    case "publish":
      return fail(cmd.op, "unsupported", "發布會寫入公開資料庫，需由編輯器或 MCP 執行", before);
    default:
      return fail((cmd as FolioCommand).op, "unsupported", "未處理的指令", before);
  }
}

export function commandToMcpText(result: CommandApplyResult): string {
  if (!result.ok) {
    return `失敗：${result.error?.message ?? "未知錯誤"}（${result.error?.code ?? "failed"}）`;
  }
  const ids = result.affectedIds.length ? result.affectedIds.join(", ") : "無";
  return `${result.label}。${result.before} → ${result.after}。物件：${ids}`;
}

export function mcpCommandPayload(result: CommandApplyResult): Record<string, unknown> {
  const raw = result.result;
  let safe: unknown = raw;
  if (raw && typeof raw === "object" && !Array.isArray(raw) && "writeToken" in raw) {
    const { writeToken: _hidden, ...rest } = raw as Record<string, unknown>;
    safe = rest;
  }
  return {
    ok: result.ok,
    op: result.op,
    label: result.label,
    before: result.before,
    after: result.after,
    affectedIds: result.affectedIds,
    error: result.error,
    result: safe,
  };
}

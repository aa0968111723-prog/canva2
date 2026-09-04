import type { ApplyContext, CommandApplyResult, CommandErrorCode, CommandOp, FolioCommand, ObjectPatch } from "@/lib/commands/types";
import { COMMAND_LABEL } from "@/lib/commands/types";
import { findObject, mapByIds, summarizeDoc, walkObjects } from "@/lib/commands/walk";
import { makeArtboard, nextArtboardOrigin, rehomeObject, syncExtent } from "@/lib/documents/artboards";
import { makeLayer, nextName } from "@/lib/documents/factory";
import type { ComponentDef, FolioDoc, GroupObj, Layer, VecObj } from "@/lib/documents/types";
import { applyTokenToObject, bindPalette, mergeSystemTokens, propagateTokenChange, resolveTokenTarget } from "@/lib/design/tokens";
import { applyTextStyle, mergeSystemStyles, reapplyStyle, styleFromText } from "@/lib/design/styles";
import { makeInstance, syncInstance, toLocalTree, withThumbs, captureInstanceVariant, detachInstance, findInstances, variantThumbSvg } from "@/lib/design/components";
import { buildTemplate, templateOrigin, type TemplateId } from "@/lib/design/templates";
import { objWorldBounds, unionBounds } from "@/lib/editor/geometry";
import { uid } from "@/lib/utils";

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

function collectHits(doc: FolioDoc, ids: string[]) {
  const set = new Set(ids);
  const hits: { obj: VecObj; layer: Layer; parent: GroupObj | null }[] = [];
  walkObjects(doc, (h) => {
    if (set.has(h.obj.id)) hits.push(h);
  });
  return hits;
}

function mapLayers(doc: FolioDoc, fn: (layer: Layer) => Layer): FolioDoc {
  return { ...doc, layers: doc.layers.map(fn) };
}

const DESIGN_OPS = new Set<CommandOp>([
  "applyToken",
  "createStyle",
  "applyStyle",
  "updateStyle",
  "createComponent",
  "instantiateComponent",
  "addVariant",
  "setVariant",
  "updateComponent",
  "detachInstance",
  "insertTemplate",
  "setConstraints",
  "ensureSystem",
]);

export function isDesignOp(op: string): boolean {
  return DESIGN_OPS.has(op as CommandOp);
}

export function applyDesignCommand(doc: FolioDoc, cmd: FolioCommand, ctx: ApplyContext = {}): CommandApplyResult | null {
  if (!isDesignOp(cmd.op)) return null;
  const before = summarizeDoc(doc);
  switch (cmd.op) {
    case "applyToken":
      return applyToken(doc, cmd, before);
    case "createStyle":
      return createStyle(doc, cmd, before);
    case "applyStyle":
      return applyStyle(doc, cmd, before);
    case "updateStyle":
      return updateStyle(doc, cmd, before);
    case "createComponent":
      return createComponent(doc, cmd, before);
    case "instantiateComponent":
      return instantiateComponent(doc, cmd, ctx, before);
    case "addVariant":
      return addVariant(doc, cmd, before);
    case "setVariant":
      return setVariant(doc, cmd, before);
    case "updateComponent":
      return updateComponent(doc, cmd, before);
    case "detachInstance":
      return detachInstances(doc, cmd, before);
    case "insertTemplate":
      return insertTemplate(doc, cmd, ctx, before);
    case "setConstraints":
      return setConstraints(doc, cmd, before);
    case "ensureSystem":
      return ensureSystem(doc, before);
    default:
      return null;
  }
}

function applyToken(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "applyToken" }>, before: string): CommandApplyResult {
  const token = (doc.tokens ?? []).find((t) => t.id === cmd.tokenId);
  if (!token) return fail(cmd.op, "not_found", `找不到 token ${cmd.tokenId}`, before);
  const hits = collectHits(doc, cmd.ids).filter((h) => !h.obj.locked);
  if (!hits.length) return fail(cmd.op, "not_found", "找不到可套用的物件", before);
  const ids = new Set(hits.map((h) => h.obj.id));
  const target = cmd.target ?? "auto";
  const resolved = resolveTokenTarget(token, target);
  if (token.kind === "spacing") return fail(cmd.op, "invalid", "間距 token 不直接套到物件", before);
  const next = mapLayers(doc, (l) =>
    l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, (o) => applyTokenToObject(o, token, resolved)) } : l,
  );
  return ok(cmd.op, next, before, [...ids], { selectIds: [...ids], result: { tokenId: token.id, target: resolved } });
}

function createStyle(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "createStyle" }>, before: string): CommandApplyResult {
  const hit = findObject(doc, cmd.objectId);
  if (!hit || hit.obj.type !== "text") return fail(cmd.op, "not_found", "請選取文字物件", before);
  if (hit.obj.locked) return fail(cmd.op, "locked", "文字已鎖定", before);
  const name = (cmd.name?.trim() || nextName((doc.styles ?? []).map((s) => s.name), hit.obj.name || "樣式"));
  const style = styleFromText(hit.obj, name);
  const styled = applyTextStyle(hit.obj, style, doc);
  const layers = doc.layers.map((l) => {
    if (l.id !== hit.layer.id) return l;
    return { ...l, objects: mapByIds(l.objects, new Set([hit.obj.id]), () => styled) };
  });
  const next: FolioDoc = { ...doc, layers, styles: [...(doc.styles ?? []), style] };
  return ok(cmd.op, next, before, [style.id, hit.obj.id], { selectIds: [hit.obj.id], result: { style } });
}

function applyStyle(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "applyStyle" }>, before: string): CommandApplyResult {
  const style = (doc.styles ?? []).find((s) => s.id === cmd.styleId);
  if (!style) return fail(cmd.op, "not_found", "找不到文字樣式", before);
  const hits = collectHits(doc, cmd.ids).filter((h) => h.obj.type === "text" && !h.obj.locked);
  if (!hits.length) return fail(cmd.op, "not_found", "找不到可套用的文字", before);
  const ids = new Set(hits.map((h) => h.obj.id));
  const next = mapLayers(doc, (l) =>
    l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, (o) => applyTextStyle(o, style, doc)) } : l,
  );
  return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
}

function updateStyle(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "updateStyle" }>, before: string): CommandApplyResult {
  const styles = [...(doc.styles ?? [])];
  const idx = styles.findIndex((s) => s.id === cmd.style.id);
  if (idx < 0) return fail(cmd.op, "not_found", "找不到文字樣式", before);
  const nextStyle = { ...styles[idx]!, ...cmd.style, id: styles[idx]!.id };
  styles[idx] = nextStyle;
  let next: FolioDoc = { ...doc, styles };
  const affected = [nextStyle.id];
  if (cmd.replaceUsage !== false) {
    next = reapplyStyle(next, nextStyle);
    walkObjects(next, (h) => {
      if (h.obj.type === "text" && h.obj.styleId === nextStyle.id) affected.push(h.obj.id);
    });
  }
  return ok(cmd.op, next, before, [...new Set(affected)], { result: { style: nextStyle } });
}

function liftSelection(doc: FolioDoc, ids: string[]): { objects: VecObj[]; layerIndex: number } | null {
  const idSet = new Set(ids);
  const collected: VecObj[] = [];
  let host = -1;
  doc.layers.forEach((l, i) => {
    if (l.kind !== "vector") return;
    for (const o of l.objects) {
      if (idSet.has(o.id) && !o.locked) {
        collected.push(o);
        host = i;
      }
    }
  });
  if (!collected.length || host < 0) return null;
  return { objects: collected, layerIndex: host };
}

function createComponent(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "createComponent" }>, before: string): CommandApplyResult {
  const picked = liftSelection(doc, cmd.ids);
  if (!picked) return fail(cmd.op, "not_found", "找不到可做成元件的物件", before);
  const name = cmd.name?.trim() || nextName((doc.components ?? []).map((c) => c.name), picked.objects[0]?.name || "元件");
  const local = toLocalTree(picked.objects);
  const def: ComponentDef = withThumbs({
    id: `comp-${uid().slice(0, 8)}`,
    name,
    variants: [{ id: "default", name: "預設", objects: local.objects, thumbnail: variantThumbSvg(local.objects) }],
    thumbnail: variantThumbSvg(local.objects),
    updatedAt: Date.now(),
  });
  const idSet = new Set(picked.objects.map((o) => o.id));
  const artboardId = picked.objects[0]?.artboardId ?? null;
  const box = unionBounds(picked.objects.map(objWorldBounds));
  const instance = makeInstance(def, def.variants[0]!, box.x, box.y, artboardId, "main");
  const layers = doc.layers.map((l, i) => {
    if (i !== picked.layerIndex) {
      return { ...l, objects: l.objects.filter((o) => !idSet.has(o.id)) };
    }
    return { ...l, objects: [...l.objects.filter((o) => !idSet.has(o.id)), instance] };
  });
  const next: FolioDoc = { ...doc, layers, components: [...(doc.components ?? []), def] };
  return ok(cmd.op, next, before, [def.id, instance.id], { selectIds: [instance.id], result: { componentId: def.id } });
}

function instantiateComponent(
  doc: FolioDoc,
  cmd: Extract<FolioCommand, { op: "instantiateComponent" }>,
  ctx: ApplyContext,
  before: string,
): CommandApplyResult {
  const def = (doc.components ?? []).find((c) => c.id === cmd.componentId);
  if (!def) return fail(cmd.op, "not_found", "找不到元件", before);
  const variant = def.variants.find((v) => v.id === (cmd.variantId ?? "default")) ?? def.variants[0];
  if (!variant) return fail(cmd.op, "not_found", "找不到變體", before);
  const board = (doc.artboards ?? []).find((a) => a.id === (cmd.artboardId ?? ctx.selectedArtboardId ?? ""));
  const origin = templateOrigin(doc, board ?? null, board?.width ?? 390);
  const x = cmd.x ?? origin.x;
  const y = cmd.y ?? origin.y;
  const instance = makeInstance(def, variant, x, y, cmd.artboardId ?? ctx.selectedArtboardId ?? board?.id ?? null, "instance");
  const placed = rehomeObject(instance, doc);
  const { layers, layer } = pickVectorLayer(doc, undefined, ctx.activeLayerId);
  layer.objects = [...layer.objects, placed];
  return ok(cmd.op, { ...doc, layers }, before, [placed.id], {
    selectIds: [placed.id],
    result: { componentId: def.id, variantId: variant.id },
  });
}

function addVariant(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "addVariant" }>, before: string): CommandApplyResult {
  const def = (doc.components ?? []).find((c) => c.id === cmd.componentId);
  if (!def) return fail(cmd.op, "not_found", "找不到元件", before);
  const picked = liftSelection(doc, cmd.ids);
  if (!picked) return fail(cmd.op, "not_found", "找不到變體來源", before);
  const local = toLocalTree(picked.objects);
  const variant = {
    id: `var-${uid().slice(0, 8)}`,
    name: cmd.name?.trim() || nextName(def.variants.map((v) => v.name), "變體"),
    objects: local.objects,
    thumbnail: variantThumbSvg(local.objects),
  };
  const components = (doc.components ?? []).map((c) =>
    c.id === def.id ? withThumbs({ ...c, variants: [...c.variants, variant], updatedAt: Date.now() }) : c,
  );
  return ok(cmd.op, { ...doc, components }, before, [def.id, variant.id], { result: { variantId: variant.id } });
}

function setVariant(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "setVariant" }>, before: string): CommandApplyResult {
  const hits = collectHits(doc, cmd.ids).filter((h) => h.obj.type === "group" && h.obj.componentId);
  if (!hits.length) return fail(cmd.op, "not_found", "請選取元件實例", before);
  const ids = new Set(hits.map((h) => h.obj.id));
  const next = mapLayers(doc, (l) =>
    l.kind === "vector"
      ? {
          ...l,
          objects: mapByIds(l.objects, ids, (o) => {
            if (o.type !== "group" || !o.componentId) return o;
            const def = (doc.components ?? []).find((c) => c.id === o.componentId);
            if (!def) return o;
            if (!def.variants.some((v) => v.id === cmd.variantId)) return o;
            return syncInstance({ ...o, variantId: cmd.variantId }, def);
          }),
        }
      : l,
  );
  return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
}

function mapComponentInstances(doc: FolioDoc, componentId: string, fn: (g: GroupObj) => VecObj): FolioDoc {
  const walk = (list: VecObj[]): VecObj[] =>
    list.map((o) => {
      if (o.type !== "group") return o;
      const children = walk(o.children);
      const base: GroupObj = children === o.children ? o : { ...o, children };
      if (base.componentId === componentId) return fn(base);
      return base;
    });
  return mapLayers(doc, (l) => (l.kind === "vector" ? { ...l, objects: walk(l.objects) } : l));
}

function updateComponent(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "updateComponent" }>, before: string): CommandApplyResult {
  const components = [...(doc.components ?? [])];
  const idx = components.findIndex((c) => c.id === cmd.componentId);
  if (idx < 0) return fail(cmd.op, "not_found", "找不到元件", before);
  let def = components[idx]!;
  const affected = [def.id];
  if (cmd.name?.trim()) def = { ...def, name: cmd.name.trim() };
  if (cmd.description !== undefined) def = { ...def, description: cmd.description };
  if (cmd.thumbnail) def = { ...def, thumbnail: cmd.thumbnail };
  const variantId = cmd.variantId;
  if (cmd.variantName?.trim()) {
    const variants = def.variants.map((v) =>
      !variantId || v.id === variantId ? { ...v, name: cmd.variantName!.trim() } : v,
    );
    def = { ...def, variants };
  }
  if (cmd.instanceId) {
    const hit = findObject(doc, cmd.instanceId);
    if (!hit || hit.obj.type !== "group") return fail(cmd.op, "not_found", "請選取元件實例", before);
    if (hit.obj.locked) return fail(cmd.op, "locked", "實例已鎖定", before);
    if (hit.obj.componentId !== def.id) return fail(cmd.op, "invalid", "實例不屬於這個元件", before);
    const captured = captureInstanceVariant(hit.obj);
    const vid = hit.obj.variantId ?? def.variants[0]?.id;
    const variants = def.variants.map((v) =>
      v.id === vid
        ? { ...v, objects: captured.objects, thumbnail: variantThumbSvg(captured.objects) }
        : v,
    );
    def = { ...def, variants, thumbnail: variantThumbSvg(captured.objects), updatedAt: Date.now() };
    affected.push(hit.obj.id);
  }
  def = withThumbs({ ...def, updatedAt: Date.now() });
  components[idx] = def;
  let next: FolioDoc = { ...doc, components };
  if (cmd.name?.trim()) {
    next = mapComponentInstances(next, def.id, (g) => (g.componentRole === "main" ? { ...g, name: def.name } : g));
  }
  if (cmd.sync) {
    const beforeSync = findInstances(next, def.id);
    next = mapComponentInstances(next, def.id, (g) => {
      if (g.locked) return g;
      affected.push(g.id);
      return syncInstance(g, def);
    });
    for (const g of beforeSync) affected.push(g.id);
  }
  return ok(cmd.op, next, before, [...new Set(affected)], {
    selectIds: cmd.instanceId ? [cmd.instanceId] : undefined,
    result: { componentId: def.id, synced: cmd.sync === true, instanceCount: findInstances(next, def.id).length },
  });
}

function detachInstances(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "detachInstance" }>, before: string): CommandApplyResult {
  const hits = collectHits(doc, cmd.ids).filter((h) => h.obj.type === "group" && h.obj.componentId);
  if (!hits.length) return fail(cmd.op, "not_found", "請選取元件實例", before);
  const { free } = { free: hits.filter((h) => !h.obj.locked) };
  if (!free.length) return fail(cmd.op, "locked", "實例已鎖定", before);
  const ids = new Set(free.map((h) => h.obj.id));
  const next = mapLayers(doc, (l) =>
    l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, detachInstance) } : l,
  );
  return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
}

function insertTemplate(
  doc: FolioDoc,
  cmd: Extract<FolioCommand, { op: "insertTemplate" }>,
  ctx: ApplyContext,
  before: string,
): CommandApplyResult {
  const board = (doc.artboards ?? []).find((a) => a.id === (cmd.artboardId ?? ctx.selectedArtboardId ?? ""));
  const origin = templateOrigin(doc, cmd.template === "poster" || cmd.template === "social" || cmd.template === "hero" ? null : board ?? null, board?.width ?? 390);
  const built = buildTemplate(cmd.template as TemplateId, origin, board?.width ?? 390);
  const tokens = doc.tokens ?? [];
  let nextDoc: FolioDoc = doc;
  const affected: string[] = [];
  let artboardId = cmd.artboardId ?? ctx.selectedArtboardId ?? board?.id ?? null;
  if (built.artboard) {
    const pos = nextArtboardOrigin(doc, built.artboard.width);
    const ab = makeArtboard(nextName((doc.artboards ?? []).map((a) => a.name), built.artboard.name), built.artboard.width, built.artboard.height, pos, built.artboard.background);
    const rebuilt = buildTemplate(cmd.template as TemplateId, { x: ab.x, y: ab.y }, ab.width);
    artboardId = ab.id;
    const placed = rebuilt.objects.map((o) => bindPalette({ ...o, artboardId: ab.id }, tokens));
    const { layers, layer } = pickVectorLayer(nextDoc, undefined, ctx.activeLayerId);
    layer.objects = [...layer.objects, ...placed];
    nextDoc = { ...nextDoc, artboards: [...(nextDoc.artboards ?? []), ab], layers };
    affected.push(ab.id, ...placed.map((o) => o.id));
    return ok(cmd.op, nextDoc, before, affected, {
      selectIds: [],
      result: { template: cmd.template, artboardId: ab.id },
      label: `插入${built.name}`,
    });
  }
  const components = [...(nextDoc.components ?? []), ...(built.components ?? []).map(withThumbs)];
  if (built.components?.length) {
    const def = built.components[0]!;
    const variant = def.variants[0]!;
    const instance = makeInstance(def, variant, origin.x, origin.y, artboardId);
    const placed = rehomeObject(bindPalette(instance, tokens), nextDoc);
    const { layers, layer } = pickVectorLayer(nextDoc, undefined, ctx.activeLayerId);
    layer.objects = [...layer.objects, placed];
    nextDoc = { ...nextDoc, layers, components, styles: [...(nextDoc.styles ?? []), ...(built.styles ?? [])] };
    return ok(cmd.op, nextDoc, before, [placed.id, def.id], {
      selectIds: [placed.id],
      result: { template: cmd.template, componentId: def.id },
      label: `插入${built.name}`,
    });
  }
  const placed = built.objects.map((o) => bindPalette({ ...o, artboardId }, tokens));
  const { layers, layer } = pickVectorLayer(nextDoc, undefined, ctx.activeLayerId);
  layer.objects = [...layer.objects, ...placed];
  nextDoc = { ...nextDoc, layers, styles: [...(nextDoc.styles ?? []), ...(built.styles ?? [])] };
  return ok(cmd.op, nextDoc, before, placed.map((o) => o.id), {
    selectIds: placed.map((o) => o.id),
    result: { template: cmd.template },
    label: `插入${built.name}`,
  });
}

function setConstraints(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "setConstraints" }>, before: string): CommandApplyResult {
  const hits = collectHits(doc, cmd.ids).filter((h) => !h.obj.locked);
  if (!hits.length) return fail(cmd.op, "not_found", "找不到物件", before);
  const ids = new Set(hits.map((h) => h.obj.id));
  const next = mapLayers(doc, (l) =>
    l.kind === "vector" ? { ...l, objects: mapByIds(l.objects, ids, (o) => ({ ...o, constraints: cmd.constraints })) } : l,
  );
  return ok(cmd.op, next, before, [...ids], { selectIds: [...ids] });
}

function ensureSystem(doc: FolioDoc, before: string): CommandApplyResult {
  const tokens = mergeSystemTokens(doc.tokens);
  const styles = mergeSystemStyles(doc.styles);
  if (!tokens.added.length && !styles.added.length) {
    return ok("ensureSystem", doc, before, [], { result: { added: 0 } });
  }
  const next: FolioDoc = { ...doc, tokens: tokens.tokens, styles: styles.styles };
  return ok("ensureSystem", next, before, [...tokens.added.map((t) => t.id), ...styles.added.map((s) => s.id)], {
    result: { tokensAdded: tokens.added.length, stylesAdded: styles.added.length },
  });
}

export function applyUpdateToken(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "updateToken" }>, before: string): CommandApplyResult {
  const tokens = [...(doc.tokens ?? [])];
  const incoming = cmd.token;
  const idx = tokens.findIndex((t) => t.id === incoming.id || t.name === incoming.name);
  const prev = idx >= 0 ? tokens[idx]! : null;
  if (idx >= 0) tokens[idx] = { ...tokens[idx]!, ...incoming, id: tokens[idx]!.id };
  else tokens.push({ ...incoming, id: incoming.id || incoming.name });
  const token = idx >= 0 ? tokens[idx]! : tokens[tokens.length - 1]!;
  let nextDoc: FolioDoc = { ...doc, tokens };
  const replace = cmd.replaceUsage !== false;
  if (replace && (prev || token.kind === "color")) {
    const prop = propagateTokenChange(nextDoc, token, prev, replace);
    nextDoc = { ...nextDoc, layers: prop.layers, styles: prop.styles };
    return ok("updateToken", nextDoc, before, prop.affected, { result: { token, usages: prop.affected.length } });
  }
  return ok("updateToken", nextDoc, before, [token.id], { result: { token } });
}

export function applyObjectPatchExtras(obj: VecObj, patch: ObjectPatch): VecObj {
  const next: VecObj = { ...obj };
  if (patch.fillTokenId !== undefined) next.fillTokenId = patch.fillTokenId || undefined;
  if (patch.strokeTokenId !== undefined) next.strokeTokenId = patch.strokeTokenId || undefined;
  if (patch.radiusTokenId !== undefined) next.radiusTokenId = patch.radiusTokenId || undefined;
  if (patch.shadowTokenId !== undefined) next.shadowTokenId = patch.shadowTokenId || undefined;
  if (patch.styleId !== undefined) next.styleId = patch.styleId || undefined;
  if (patch.constraints) next.constraints = patch.constraints;
  if (patch.shadow !== undefined) next.shadow = patch.shadow;
  if (next.type === "text") {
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
  }
  return next;
}

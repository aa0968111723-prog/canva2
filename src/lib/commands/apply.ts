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
import { deleteByIds, findObject, mapByIds, replaceObject, summarizeDoc, walkObjects } from "@/lib/commands/walk";
import { makeArtboard, migrateLegacyToArtboards, nextArtboardOrigin, rehomeObject, syncExtent } from "@/lib/documents/artboards";
import { makeGroup, makeLayer, makeRect, makeText, nextName, noneFill, solid } from "@/lib/documents/factory";
import type { Fill, FolioDoc, GroupObj, Layer, Stroke, VecObj } from "@/lib/documents/types";
import { objBounds, scaleObj, translateObj, unionBounds } from "@/lib/editor/geometry";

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
  extra?: { selectIds?: string[]; result?: Record<string, unknown> },
): CommandApplyResult {
  const next = syncExtent({ ...doc, updatedAt: Date.now() });
  return {
    ok: true,
    op,
    label: COMMAND_LABEL[op],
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
  if (patch.x2 != null && next.type === "line") next.x2 = patch.x2;
  if (patch.y2 != null && next.type === "line") next.y2 = patch.y2;
  if (next.type === "text") {
    if (patch.text != null) next.text = patch.text;
    if (patch.fontSize != null) next.fontSize = Math.max(8, patch.fontSize);
    if (patch.fontWeight != null) next.fontWeight = patch.fontWeight;
    if (patch.fontFamily != null) next.fontFamily = patch.fontFamily;
    if (patch.align != null) next.align = patch.align;
    if (patch.bindKey !== undefined) next.bindKey = patch.bindKey || undefined;
  }
  return next;
}

function replaceColor(fill: Fill, from: string, to: string): Fill {
  if (fill.kind === "solid" && fill.color.toLowerCase() === from) return { ...fill, color: to };
  if ((fill.kind === "linear" || fill.kind === "radial") && fill.stops.some((s) => s.color.toLowerCase() === from)) {
    return { ...fill, stops: fill.stops.map((s) => (s.color.toLowerCase() === from ? { ...s, color: to } : s)) };
  }
  return fill;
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

function hostnameOf(url: string) {
  try {
    return new URL(url).hostname || "網站";
  } catch {
    return "網站";
  }
}

function applyImportSite(doc: FolioDoc, cmd: Extract<FolioCommand, { op: "importSite" }>): CommandApplyResult {
  const before = summarizeDoc(doc);
  const base = migrateLegacyToArtboards(doc);
  const title = (cmd.title || hostnameOf(cmd.url)).slice(0, 80);
  const theme = cmd.themeColor && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(cmd.themeColor) ? cmd.themeColor : "#161618";
  const width = 390;
  const height = 640;
  const origin = nextArtboardOrigin(base, width);
  const board = {
    ...makeArtboard(nextName((base.artboards ?? []).map((a) => a.name), title), width, height, origin, "#f3f1ec"),
    sourceUrl: cmd.url,
  };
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
      width: 342,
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
      width: 342,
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
        width: 342,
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
      text: `自 ${hostnameOf(cmd.url)} 匯入的視覺稿`,
      width: 342,
      fontSize: 11,
      fontWeight: 400,
      fill: solid("#8a909a"),
    }),
  );
  const placed = objects.map((o) => ({ ...o, artboardId: board.id, fill: o.fill.kind === "none" ? noneFill() : o.fill }));
  const { layers, layer } = pickVectorLayer(base);
  layer.objects = [...layer.objects, ...placed];
  const token = {
    id: `theme-${board.id.slice(0, 8)}`,
    name: `${title} 主色`,
    kind: "color" as const,
    value: theme,
  };
  const next: FolioDoc = {
    ...base,
    artboards: [...(base.artboards ?? []), board],
    layers,
    tokens: [...(base.tokens ?? []), token],
  };
  return ok("importSite", next, before, [board.id, ...placed.map((o) => o.id)], {
    selectIds: [],
    result: { artboardId: board.id, url: cmd.url, title, themeColor: theme },
  });
}

export function applyCommand(doc: FolioDoc, cmd: FolioCommand, ctx: ApplyContext = {}): CommandApplyResult {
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
      const box = unionBounds(free.map((h) => objBounds(h.obj)));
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
                  return { ...o, stroke: { ...o.stroke, color, opacity: opacity ?? o.stroke.opacity, width: o.stroke.width || 1 } };
                }
                if (o.fill.kind === "solid") return { ...o, fill: { kind: "solid", color, opacity: opacity ?? o.fill.opacity } };
                if (o.fill.kind === "none") return { ...o, fill: { kind: "solid", color, opacity: opacity ?? 1 } };
                return o;
              }),
            }
          : l,
      );
      return ok(cmd.op, next, before, [...idSet], { selectIds: [...idSet] });
    }
    case "updateToken": {
      const tokens = [...(doc.tokens ?? [])];
      const incoming = cmd.token;
      const idx = tokens.findIndex((t) => t.id === incoming.id || t.name === incoming.name);
      const prev = idx >= 0 ? tokens[idx] : null;
      if (idx >= 0) tokens[idx] = { ...tokens[idx]!, ...incoming, id: tokens[idx]!.id };
      else tokens.push(incoming);
      let nextDoc: FolioDoc = { ...doc, tokens };
      const affected = [incoming.id];
      if (cmd.replaceUsage !== false && incoming.kind === "color" && prev && prev.value.toLowerCase() !== incoming.value.toLowerCase()) {
        const from = prev.value.toLowerCase();
        const to = incoming.value;
        nextDoc = mapLayers(nextDoc, (l) => ({
          ...l,
          objects: l.objects.map(function rec(o: VecObj): VecObj {
            const fill = replaceColor(o.fill, from, to);
            const stroke = o.stroke.color.toLowerCase() === from ? { ...o.stroke, color: to } : o.stroke;
            const mapped = { ...o, fill, stroke };
            if (mapped.type === "group") return { ...mapped, children: mapped.children.map(rec) };
            return mapped;
          }),
        }));
        walkObjects(nextDoc, (h) => affected.push(h.obj.id));
      }
      return ok(cmd.op, nextDoc, before, [...new Set(affected)], { result: { token: incoming } });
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
      );
      const next: FolioDoc = { ...base, artboards: [...(base.artboards ?? []), board] };
      return ok(cmd.op, next, before, [board.id], { selectIds: [], result: { artboardId: board.id } });
    }
    case "importSite":
      return applyImportSite(doc, cmd);
    case "publish":
      return fail(cmd.op, "unsupported", "發布會寫入公開資料庫，需由編輯器或 MCP 執行", before);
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
  return {
    ok: result.ok,
    op: result.op,
    label: result.label,
    before: result.before,
    after: result.after,
    affectedIds: result.affectedIds,
    error: result.error,
    result: result.result,
  };
}

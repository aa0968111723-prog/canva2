import { COMMAND_ALIASES, COMMAND_OPS, type CommandError, type FolioCommand, type ImportSiteCommand } from "@/lib/commands/types";
import { TOKEN_KINDS } from "@/lib/design/tokens";
import type { ArtboardAdaptMode, ArtboardKind, TokenKind } from "@/lib/documents/types";

export const MAX_TEXT_CHARS = 20_000;
export const MAX_SNAPSHOT_CHARS = 1_200_000;
export const MAX_HTML_CHARS = 400_000;

function isRecord(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function idsOf(v: unknown): string[] | null {
  if (typeof v === "string" && v) return [v];
  if (!Array.isArray(v) || !v.length) return null;
  const ids = v.filter((x): x is string => typeof x === "string" && !!x);
  return ids.length ? ids : null;
}

function num(v: unknown): number | null {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function resolveOp(raw: string): FolioCommand["op"] | null {
  if ((COMMAND_OPS as readonly string[]).includes(raw)) return raw as FolioCommand["op"];
  return COMMAND_ALIASES[raw] ?? null;
}

export function parseCommand(input: unknown): { ok: true; command: FolioCommand } | { ok: false; error: CommandError } {
  const raw = isRecord(input) && isRecord(input.command) ? input.command : input;
  if (!isRecord(raw) || typeof raw.op !== "string") {
    return { ok: false, error: { code: "invalid", message: "缺少 op" } };
  }
  const op = resolveOp(raw.op);
  if (!op) {
    return { ok: false, error: { code: "invalid", message: `未知指令 ${raw.op}` } };
  }
  try {
    const cmd = build(op, raw);
    return { ok: true, command: cmd };
  } catch (e) {
    return {
      ok: false,
      error: { code: "invalid", message: e instanceof Error ? e.message : "指令格式不正確" },
    };
  }
}

function needIds(raw: Record<string, unknown>, extra?: string) {
  const ids = idsOf(raw.ids) ?? (typeof raw.id === "string" ? [raw.id] : null);
  if (!ids) throw new Error(extra ?? "缺少 ids");
  return ids;
}

function parseNested(raw: unknown): FolioCommand {
  const parsed = parseCommand(raw);
  if (!parsed.ok) throw new Error(parsed.error.message);
  if (parsed.command.op === "batch" || parsed.command.op === "proposeChanges" || parsed.command.op === "publish") {
    throw new Error(`不可巢狀 ${parsed.command.op}`);
  }
  return parsed.command;
}

function parseNestedList(raw: unknown): FolioCommand[] {
  if (!Array.isArray(raw) || !raw.length) throw new Error("缺少 commands");
  return raw.map(parseNested);
}

function tokenKindOf(v: unknown): TokenKind {
  if (typeof v === "string" && (TOKEN_KINDS as string[]).includes(v)) return v as TokenKind;
  throw new Error("token.kind 必須是 color、font、type、spacing、radius 或 shadow");
}

const ARTBOARD_KINDS: ArtboardKind[] = ["phone", "tablet", "desktop", "social", "print", "icon", "custom"];
const ADAPT_MODES: ArtboardAdaptMode[] = ["fixed", "scale", "reflow", "independent"];

function artboardKindOf(v: unknown): ArtboardKind | undefined {
  if (v == null) return undefined;
  if (typeof v === "string" && (ARTBOARD_KINDS as string[]).includes(v)) return v as ArtboardKind;
  throw new Error("kind 必須是 phone、tablet、desktop、social、print、icon 或 custom");
}

function adaptModeOf(v: unknown, allowIndependent: boolean): ArtboardAdaptMode {
  const raw = typeof v === "string" ? v : "reflow";
  const aliased = raw === "pin" ? "fixed" : raw === "proportional" ? "scale" : raw === "layout" ? "reflow" : raw === "copy" ? "independent" : raw;
  if (!(ADAPT_MODES as string[]).includes(aliased)) throw new Error("mode 必須是 fixed、scale、reflow 或 independent");
  if (!allowIndependent && aliased === "independent") throw new Error("就地調整不能用 independent，請用 adaptArtboard");
  return aliased as ArtboardAdaptMode;
}

function build(op: FolioCommand["op"], raw: Record<string, unknown>): FolioCommand {
  switch (op) {
    case "addObject": {
      if (!isRecord(raw.object)) throw new Error("缺少 object");
      return {
        op,
        object: raw.object,
        layerId: typeof raw.layerId === "string" ? raw.layerId : undefined,
        artboardId: raw.artboardId === null || typeof raw.artboardId === "string" ? (raw.artboardId as string | null) : undefined,
      };
    }
    case "updateObject": {
      if (typeof raw.id !== "string" || !raw.id) throw new Error("缺少 id");
      if (!isRecord(raw.patch)) throw new Error("缺少 patch");
      return { op, id: raw.id, patch: raw.patch };
    }
    case "deleteObjects":
      return { op, ids: needIds(raw) };
    case "moveObjects": {
      const dx = num(raw.dx);
      const dy = num(raw.dy);
      if (dx == null || dy == null) throw new Error("dx / dy 必須是數字");
      return { op, ids: needIds(raw), dx, dy };
    }
    case "scaleObjects": {
      const sx = num(raw.sx);
      if (sx == null) throw new Error("缺少 sx");
      let sy: number | undefined;
      if (raw.sy != null) {
        const n = num(raw.sy);
        if (n == null) throw new Error("sy 必須是數字");
        sy = n;
      }
      const origin = raw.origin === "topLeft" || raw.origin === "center" ? raw.origin : undefined;
      return { op, ids: needIds(raw), sx, sy, origin };
    }
    case "rotateObjects": {
      const rotation = num(raw.rotation);
      if (rotation == null) throw new Error("缺少 rotation");
      return { op, ids: needIds(raw), rotation, absolute: raw.absolute === true };
    }
    case "groupObjects":
    case "ungroupObjects":
      return { op, ids: needIds(raw) };
    case "reorderLayer": {
      if (typeof raw.layerId !== "string" || !raw.layerId) throw new Error("缺少 layerId");
      const dir = num(raw.dir);
      if (dir !== 1 && dir !== -1) throw new Error("dir 必須是 1 或 -1");
      return { op, layerId: raw.layerId, dir };
    }
    case "updateText": {
      const ids = idsOf(raw.ids);
      const id = typeof raw.id === "string" ? raw.id : undefined;
      if (!ids && !id) throw new Error("缺少 id");
      if (typeof raw.text === "string" && raw.text.length > MAX_TEXT_CHARS) {
        throw new Error(`文字太長（最多 ${MAX_TEXT_CHARS} 字）`);
      }
      return {
        op,
        id,
        ids: ids ?? undefined,
        text: typeof raw.text === "string" ? raw.text : undefined,
        bindKey: raw.bindKey === null || typeof raw.bindKey === "string" ? (raw.bindKey as string | null) : undefined,
        fontSize: raw.fontSize == null ? undefined : (num(raw.fontSize) ?? undefined),
        fontWeight: raw.fontWeight == null ? undefined : (num(raw.fontWeight) ?? undefined),
        fontFamily: typeof raw.fontFamily === "string" ? raw.fontFamily : undefined,
        align: raw.align === "left" || raw.align === "center" || raw.align === "right" ? raw.align : undefined,
        letterSpacing: raw.letterSpacing == null ? undefined : (num(raw.letterSpacing) ?? undefined),
        lineHeight: raw.lineHeight == null ? undefined : (num(raw.lineHeight) ?? undefined),
        autoHeight: typeof raw.autoHeight === "boolean" ? raw.autoHeight : undefined,
        height: raw.height == null ? undefined : (num(raw.height) ?? undefined),
        paragraphSpacing: raw.paragraphSpacing == null ? undefined : (num(raw.paragraphSpacing) ?? undefined),
        list: raw.list === "none" || raw.list === "bullet" || raw.list === "number" ? raw.list : undefined,
        fontTokenId: raw.fontTokenId === null || typeof raw.fontTokenId === "string" ? (raw.fontTokenId as string | null) : undefined,
        typeTokenId: raw.typeTokenId === null || typeof raw.typeTokenId === "string" ? (raw.typeTokenId as string | null) : undefined,
      };
    }
    case "updateColor": {
      if (raw.target !== "fill" && raw.target !== "stroke") throw new Error("target 必須是 fill 或 stroke");
      if (typeof raw.color !== "string" || !raw.color) throw new Error("缺少 color");
      return {
        op,
        ids: needIds(raw),
        target: raw.target,
        color: raw.color,
        opacity: raw.opacity == null ? undefined : (num(raw.opacity) ?? undefined),
      };
    }
    case "updateToken": {
      if (!isRecord(raw.token)) throw new Error("缺少 token");
      const t = raw.token;
      if (typeof t.name !== "string" || !t.name) throw new Error("token.name 必填");
      const kind = tokenKindOf(t.kind);
      if (typeof t.value !== "string") throw new Error("token.value 必填");
      return {
        op,
        token: {
          id: typeof t.id === "string" && t.id ? t.id : t.name,
          name: t.name,
          kind,
          value: t.value,
        },
        replaceUsage: raw.replaceUsage !== false,
      };
    }
    case "applyToken": {
      if (typeof raw.tokenId !== "string" || !raw.tokenId) throw new Error("缺少 tokenId");
      const target =
        raw.target === "fill" ||
        raw.target === "stroke" ||
        raw.target === "radius" ||
        raw.target === "shadow" ||
        raw.target === "font" ||
        raw.target === "type" ||
        raw.target === "auto"
          ? raw.target
          : undefined;
      return { op, ids: needIds(raw), tokenId: raw.tokenId, target };
    }
    case "createStyle": {
      const objectId = typeof raw.objectId === "string" ? raw.objectId : typeof raw.id === "string" ? raw.id : "";
      if (!objectId) throw new Error("缺少 objectId");
      return { op, objectId, name: typeof raw.name === "string" ? raw.name : undefined };
    }
    case "applyStyle": {
      if (typeof raw.styleId !== "string" || !raw.styleId) throw new Error("缺少 styleId");
      return { op, ids: needIds(raw), styleId: raw.styleId };
    }
    case "updateStyle": {
      if (!isRecord(raw.style)) throw new Error("缺少 style");
      const s = raw.style;
      if (typeof s.id !== "string" || !s.id) throw new Error("style.id 必填");
      if (typeof s.name !== "string" || !s.name) throw new Error("style.name 必填");
      if (typeof s.fontFamily !== "string") throw new Error("style.fontFamily 必填");
      const fontSize = num(s.fontSize);
      const fontWeight = num(s.fontWeight);
      const lineHeight = num(s.lineHeight);
      const letterSpacing = num(s.letterSpacing);
      if (fontSize == null || fontWeight == null || lineHeight == null || letterSpacing == null) {
        throw new Error("style 字級欄位不完整");
      }
      return {
        op,
        style: {
          id: s.id,
          name: s.name,
          fontFamily: s.fontFamily,
          fontSize,
          fontWeight,
          lineHeight,
          letterSpacing,
          align: s.align === "left" || s.align === "center" || s.align === "right" ? s.align : undefined,
          color: typeof s.color === "string" ? s.color : undefined,
          fillTokenId: typeof s.fillTokenId === "string" ? s.fillTokenId : undefined,
        },
        replaceUsage: raw.replaceUsage !== false,
      };
    }
    case "createComponent":
      return { op, ids: needIds(raw), name: typeof raw.name === "string" ? raw.name : undefined };
    case "instantiateComponent": {
      if (typeof raw.componentId !== "string" || !raw.componentId) throw new Error("缺少 componentId");
      return {
        op,
        componentId: raw.componentId,
        variantId: typeof raw.variantId === "string" ? raw.variantId : undefined,
        x: raw.x == null ? undefined : (num(raw.x) ?? undefined),
        y: raw.y == null ? undefined : (num(raw.y) ?? undefined),
        artboardId: raw.artboardId === null || typeof raw.artboardId === "string" ? (raw.artboardId as string | null) : undefined,
      };
    }
    case "addVariant": {
      if (typeof raw.componentId !== "string" || !raw.componentId) throw new Error("缺少 componentId");
      return {
        op,
        componentId: raw.componentId,
        ids: needIds(raw),
        name: typeof raw.name === "string" ? raw.name : undefined,
      };
    }
    case "setVariant": {
      if (typeof raw.variantId !== "string" || !raw.variantId) throw new Error("缺少 variantId");
      return { op, ids: needIds(raw), variantId: raw.variantId };
    }
    case "updateComponent": {
      if (typeof raw.componentId !== "string" || !raw.componentId) throw new Error("缺少 componentId");
      return {
        op,
        componentId: raw.componentId,
        name: typeof raw.name === "string" ? raw.name : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
        thumbnail: typeof raw.thumbnail === "string" ? raw.thumbnail : undefined,
        variantId: typeof raw.variantId === "string" ? raw.variantId : undefined,
        variantName: typeof raw.variantName === "string" ? raw.variantName : undefined,
        instanceId: typeof raw.instanceId === "string" ? raw.instanceId : undefined,
        sync: raw.sync === true ? true : raw.sync === false ? false : undefined,
      };
    }
    case "detachInstance":
      return { op, ids: needIds(raw) };
    case "insertTemplate": {
      const template = raw.template;
      if (
        template !== "poster" &&
        template !== "social" &&
        template !== "hero" &&
        template !== "card" &&
        template !== "button" &&
        template !== "nav" &&
        template !== "info"
      ) {
        throw new Error("template 必須是 poster、social、hero、card、button、nav 或 info");
      }
      return {
        op,
        template,
        artboardId: raw.artboardId === null || typeof raw.artboardId === "string" ? (raw.artboardId as string | null) : undefined,
      };
    }
    case "setConstraints": {
      if (!isRecord(raw.constraints)) throw new Error("缺少 constraints");
      const h = raw.constraints.horizontal;
      const v = raw.constraints.vertical;
      const hOk = h === "left" || h === "right" || h === "left-right" || h === "center" || h === "scale";
      const vOk = v === "top" || v === "bottom" || v === "top-bottom" || v === "center" || v === "scale";
      if (!hOk || !vOk) throw new Error("constraints 值不正確");
      return { op, ids: needIds(raw), constraints: { horizontal: h, vertical: v } };
    }
    case "ensureSystem":
      return { op };
    case "batch":
      return {
        op,
        commands: parseNestedList(raw.commands),
        label: typeof raw.label === "string" ? raw.label : undefined,
      };
    case "proposeChanges": {
      if (typeof raw.title !== "string" || !raw.title.trim()) throw new Error("缺少 title");
      return {
        op,
        title: raw.title.trim(),
        summary: typeof raw.summary === "string" ? raw.summary : undefined,
        commands: parseNestedList(raw.commands),
      };
    }
    case "createArtboard": {
      if (typeof raw.name !== "string" || !raw.name.trim()) throw new Error("缺少 name");
      const width = num(raw.width);
      const height = num(raw.height);
      if (width == null || height == null || width < 8 || height < 8) throw new Error("width / height 太小");
      return {
        op,
        name: raw.name.trim(),
        width,
        height,
        background: typeof raw.background === "string" ? raw.background : undefined,
        x: raw.x == null ? undefined : (num(raw.x) ?? undefined),
        y: raw.y == null ? undefined : (num(raw.y) ?? undefined),
        kind: artboardKindOf(raw.kind),
        parentId: raw.parentId === null ? null : typeof raw.parentId === "string" ? raw.parentId : undefined,
      };
    }
    case "resizeArtboard": {
      if (typeof raw.id !== "string" || !raw.id) throw new Error("缺少 id");
      const width = num(raw.width);
      const height = num(raw.height);
      if (width == null || height == null || width < 8 || height < 8) throw new Error("width / height 太小");
      const mode = adaptModeOf(raw.mode, false);
      return {
        op,
        id: raw.id,
        width,
        height,
        mode: mode as Exclude<ArtboardAdaptMode, "independent">,
        name: typeof raw.name === "string" ? raw.name : undefined,
        kind: artboardKindOf(raw.kind),
      };
    }
    case "adaptArtboard": {
      const sourceId = typeof raw.sourceId === "string" && raw.sourceId ? raw.sourceId : typeof raw.id === "string" ? raw.id : "";
      if (!sourceId) throw new Error("缺少 sourceId");
      const width = num(raw.width);
      const height = num(raw.height);
      if (width == null || height == null || width < 8 || height < 8) throw new Error("width / height 太小");
      const mode = adaptModeOf(raw.mode, true);
      const placement = raw.placement === "in-place" || raw.placement === "copy" ? raw.placement : undefined;
      return {
        op,
        sourceId,
        width,
        height,
        mode,
        placement,
        name: typeof raw.name === "string" ? raw.name : undefined,
        kind: artboardKindOf(raw.kind),
        background: typeof raw.background === "string" ? raw.background : undefined,
      };
    }
    case "addImage": {
      const asset = isRecord(raw.asset) ? raw.asset : isRecord(raw) && typeof raw.preview === "string" ? raw : null;
      if (!asset) throw new Error("缺少 asset");
      return {
        op,
        asset,
        x: raw.x == null ? undefined : (num(raw.x) ?? undefined),
        y: raw.y == null ? undefined : (num(raw.y) ?? undefined),
        width: raw.width == null ? undefined : (num(raw.width) ?? undefined),
        height: raw.height == null ? undefined : (num(raw.height) ?? undefined),
        name: typeof raw.name === "string" ? raw.name : undefined,
        layerId: typeof raw.layerId === "string" ? raw.layerId : undefined,
        artboardId: raw.artboardId === null || typeof raw.artboardId === "string" ? (raw.artboardId as string | null) : undefined,
      };
    }
    case "replaceImage": {
      if (typeof raw.id !== "string" || !raw.id) throw new Error("缺少 id");
      if (!isRecord(raw.asset)) throw new Error("缺少 asset");
      return { op, id: raw.id, asset: raw.asset };
    }
    case "updateAsset": {
      if (typeof raw.id !== "string" || !raw.id) throw new Error("缺少 id");
      const p = isRecord(raw.patch) ? raw.patch : raw;
      return {
        op,
        id: raw.id,
        patch: {
          name: typeof p.name === "string" ? p.name : undefined,
          favorite: typeof p.favorite === "boolean" ? p.favorite : undefined,
          preview: typeof p.preview === "string" ? p.preview : undefined,
          original: p.original === null ? null : typeof p.original === "string" ? p.original : undefined,
          width: p.width == null ? undefined : (num(p.width) ?? undefined),
          height: p.height == null ? undefined : (num(p.height) ?? undefined),
          source:
            p.source === "upload" ||
            p.source === "drop" ||
            p.source === "paste" ||
            p.source === "icon" ||
            p.source === "cutout" ||
            p.source === "library"
              ? p.source
              : undefined,
          sourceLabel: typeof p.sourceLabel === "string" ? p.sourceLabel : undefined,
        },
      };
    }
    case "deleteAsset": {
      const id = typeof raw.id === "string" && raw.id ? raw.id : typeof raw.assetId === "string" ? raw.assetId : "";
      if (!id) throw new Error("缺少 id");
      return { op, id };
    }
    case "importSite": {
      const mode = raw.mode;
      const siteMode = mode === "live" || mode === "snapshot" || mode === "cooperative" ? mode : undefined;
      const viewport = raw.viewport;
      const siteViewport =
        viewport === "desktop" || viewport === "tablet" || viewport === "phone" || viewport === "custom" ? viewport : undefined;
      const url = typeof raw.url === "string" ? raw.url.trim() : "";
      const snapshotImage = typeof raw.snapshotImage === "string" ? raw.snapshotImage : undefined;
      if (!url && !snapshotImage) throw new Error("缺少 url");
      if (snapshotImage && snapshotImage.length > MAX_SNAPSHOT_CHARS) {
        throw new Error("截圖太大，請壓縮後再上傳");
      }
      if (typeof raw.html === "string" && raw.html.length > MAX_HTML_CHARS) {
        throw new Error("HTML 太大");
      }
      return {
        op,
        url,
        html: typeof raw.html === "string" ? raw.html : undefined,
        title: typeof raw.title === "string" ? raw.title : undefined,
        themeColor: typeof raw.themeColor === "string" ? raw.themeColor : undefined,
        headings: Array.isArray(raw.headings) ? raw.headings.filter((x): x is string => typeof x === "string") : undefined,
        colors: Array.isArray(raw.colors) ? raw.colors.filter((x): x is string => typeof x === "string") : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
        mode: siteMode,
        viewport: siteViewport,
        width: num(raw.width) ?? undefined,
        height: num(raw.height) ?? undefined,
        background: typeof raw.background === "string" ? raw.background : undefined,
        zoom: num(raw.zoom) ?? undefined,
        interactive: typeof raw.interactive === "boolean" ? raw.interactive : undefined,
        notes: typeof raw.notes === "string" ? raw.notes : undefined,
        snapshotImage,
        name: typeof raw.name === "string" ? raw.name : undefined,
        reconstruct: typeof raw.reconstruct === "boolean" ? raw.reconstruct : undefined,
        frameStatus: raw.frameStatus && typeof raw.frameStatus === "object" ? (raw.frameStatus as ImportSiteCommand["frameStatus"]) : undefined,
      };
    }
    case "updateSite": {
      if (typeof raw.sourceId !== "string" || !raw.sourceId.trim()) throw new Error("缺少 sourceId");
      const patchRaw = isRecord(raw.patch) ? raw.patch : raw;
      const mode = patchRaw.mode;
      const viewport = patchRaw.viewport;
      return {
        op,
        sourceId: raw.sourceId.trim(),
        patch: {
          mode: mode === "live" || mode === "snapshot" || mode === "cooperative" ? mode : undefined,
          name: typeof patchRaw.name === "string" ? patchRaw.name : undefined,
          viewport: viewport === "desktop" || viewport === "tablet" || viewport === "phone" || viewport === "custom" ? viewport : undefined,
          width: num(patchRaw.width) ?? undefined,
          height: num(patchRaw.height) ?? undefined,
          background: typeof patchRaw.background === "string" ? patchRaw.background : undefined,
          zoom: num(patchRaw.zoom) ?? undefined,
          interactive: typeof patchRaw.interactive === "boolean" ? patchRaw.interactive : undefined,
          notes: typeof patchRaw.notes === "string" ? patchRaw.notes : undefined,
          snapshotImage: patchRaw.snapshotImage === null ? null : typeof patchRaw.snapshotImage === "string" ? patchRaw.snapshotImage : undefined,
          frameStatus: patchRaw.frameStatus && typeof patchRaw.frameStatus === "object" ? (patchRaw.frameStatus as ImportSiteCommand["frameStatus"]) : undefined,
          coopStatus:
            patchRaw.coopStatus === "unknown" ||
            patchRaw.coopStatus === "waiting" ||
            patchRaw.coopStatus === "connected" ||
            patchRaw.coopStatus === "denied" ||
            patchRaw.coopStatus === "offline"
              ? patchRaw.coopStatus
              : undefined,
          coopSelectedId: patchRaw.coopSelectedId === null ? null : typeof patchRaw.coopSelectedId === "string" ? patchRaw.coopSelectedId : undefined,
        },
      };
    }
    case "publish":
      return { op, name: typeof raw.name === "string" ? raw.name : undefined };
  }
}

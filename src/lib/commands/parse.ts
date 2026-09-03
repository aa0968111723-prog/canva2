import { COMMAND_ALIASES, COMMAND_OPS, type CommandError, type FolioCommand } from "@/lib/commands/types";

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
      if (t.kind !== "color" && t.kind !== "font" && t.kind !== "spacing") throw new Error("token.kind 必須是 color、font 或 spacing");
      if (typeof t.value !== "string") throw new Error("token.value 必填");
      return {
        op,
        token: {
          id: typeof t.id === "string" && t.id ? t.id : t.name,
          name: t.name,
          kind: t.kind,
          value: t.value,
        },
        replaceUsage: raw.replaceUsage !== false,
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
      };
    }
    case "importSite": {
      if (typeof raw.url !== "string" || !raw.url.trim()) throw new Error("缺少 url");
      return {
        op,
        url: raw.url.trim(),
        html: typeof raw.html === "string" ? raw.html : undefined,
        title: typeof raw.title === "string" ? raw.title : undefined,
        themeColor: typeof raw.themeColor === "string" ? raw.themeColor : undefined,
        headings: Array.isArray(raw.headings) ? raw.headings.filter((x): x is string => typeof x === "string") : undefined,
        colors: Array.isArray(raw.colors) ? raw.colors.filter((x): x is string => typeof x === "string") : undefined,
        description: typeof raw.description === "string" ? raw.description : undefined,
      };
    }
    case "publish":
      return { op, name: typeof raw.name === "string" ? raw.name : undefined };
  }
}

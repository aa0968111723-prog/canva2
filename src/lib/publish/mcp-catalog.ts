import { applyCommand, commandToMcpText, mcpCommandPayload } from "@/lib/commands/apply";
import { inspectDoc } from "@/lib/commands/inspect";
import { parseCommand } from "@/lib/commands/parse";
import { runCommand, type CommandEffects } from "@/lib/commands/run";
import { COMMAND_CATALOG, type FolioCommand } from "@/lib/commands/types";
import { findObject, walkObjects } from "@/lib/commands/walk";
import { adaptIssues, adaptSummary } from "@/lib/design/adapt";
import { alignDeltas, type AlignEdge } from "@/lib/editor/arrange";
import { exportFrame } from "@/lib/documents/artboards";
import type { FolioDoc } from "@/lib/documents/types";
import { applyBindings, artboardToSvg, collectBindings } from "@/lib/editor/svg";
import type { Publication } from "@/lib/publish/actions";
import {
  JSONRPC_BAD_PARAMS,
  JSONRPC_NO_METHOD,
  MCP_DENIED,
  MCP_RATE_LIMIT,
  MCP_RESOURCE_MISSING,
  MCP_UNAUTHORIZED,
  checkRateLimit,
  jsonRpcError,
  jsonRpcOk,
  sanitizePublicError,
  toolContent,
  type McpSession,
  type Rpc,
  type RpcId,
  type ToolResultBody,
  type VersionCheckpoint,
  verifyWriteToken,
} from "@/lib/publish/mcp-protocol";

export type McpDispatchCtx = {
  pub: Publication;
  origin: string;
  token: string | null;
  session: McpSession | null;
  rateKey: string;
  effects: CommandEffects;
  persistDoc: (doc: FolioDoc) => Promise<{ ok: true } | { ok: false; message: string }>;
  persistCheckpoints: (cps: VersionCheckpoint[]) => Promise<{ ok: true } | { ok: false; message: string }>;
};

type ToolDef = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  annotations: {
    title?: string;
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  access: "read" | "write" | "publish";
  handler: (args: Record<string, unknown>, ctx: McpDispatchCtx, id: RpcId | undefined) => Promise<unknown>;
};

function asRecord(v: unknown): Record<string, unknown> {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
}

function str(v: unknown) {
  return typeof v === "string" ? v : "";
}

function bool(v: unknown, fallback = false) {
  return typeof v === "boolean" ? v : fallback;
}

function num(v: unknown) {
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

function idsOf(v: unknown): string[] {
  if (typeof v === "string" && v) return [v];
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.length > 0);
}

function toolSlug(name: string, i: number) {
  const ascii = name.replace(/[^\w]+/g, "_").replace(/^_|_$/g, "");
  if (ascii && /^[A-Za-z]/.test(ascii)) return `render_${ascii}`.slice(0, 40);
  return `render_board_${i + 1}`;
}

function boardsOf(doc: FolioDoc) {
  return doc.artboards?.length
    ? doc.artboards
    : [{ id: "__page__", name: doc.name, x: 0, y: 0, width: doc.width, height: doc.height, background: doc.background }];
}

function schema(properties: Record<string, unknown>, required: string[] = []) {
  return { type: "object", properties, required, additionalProperties: false };
}

function writeFlags(args: Record<string, unknown>) {
  return { dryRun: bool(args.dryRun, true), confirm: bool(args.confirm, false) };
}

function canWrite(ctx: McpDispatchCtx) {
  return verifyWriteToken(ctx.token, ctx.pub.writeTokenHash);
}

function denyWrite(id: RpcId | undefined, dryRun: boolean) {
  if (dryRun) return null;
  return jsonRpcError(id, MCP_UNAUTHORIZED, "寫入需要 capability token。公開 MCP 預設唯讀。請在 Authorization: Bearer 帶入發布時顯示的 folio_write_ token。");
}

function needConfirm(id: RpcId | undefined, confirm: boolean, what: string) {
  if (confirm) return null;
  return jsonRpcError(id, MCP_DENIED, `破壞性操作「${what}」需要 confirm: true`);
}

async function runAndShape(
  ctx: McpDispatchCtx,
  command: FolioCommand,
  opts: { dryRun: boolean; persist?: boolean; next?: string[] },
) {
  const result = await runCommand(ctx.pub.doc, command, {}, ctx.effects);
  const body: ToolResultBody = {
    summary: commandToMcpText(result),
    affectedIds: result.affectedIds,
    before: result.before,
    after: result.after,
    error: result.error ?? null,
    dryRun: opts.dryRun,
    persisted: false,
    next: opts.next,
    ...mcpCommandPayload(result),
  };
  if (!result.ok) return toolContent(body, true);
  if (opts.persist && result.doc) {
    const saved = await ctx.persistDoc(result.doc);
    if (!saved.ok) {
      body.error = { code: "io", message: sanitizePublicError(saved.message) };
      body.summary = `無法寫入：${saved.message}`;
      return toolContent(body, true);
    }
    ctx.pub.doc = result.doc;
    body.persisted = true;
    body.dryRun = false;
  } else {
    body.next = body.next ?? ["此為預覽。帶入 capability token 並設 dryRun: false 才會寫入。"];
  }
  return toolContent(body, false);
}

function parseFolioCommand(raw: unknown, id: RpcId | undefined) {
  const parsed = parseCommand(raw);
  if (!parsed.ok) return { error: jsonRpcError(id, JSONRPC_BAD_PARAMS, parsed.error.message) as unknown, command: null };
  return { error: null, command: parsed.command };
}

const DRY = { dryRun: { type: "boolean", description: "預設 true。false 時才寫入，且需要 capability token。" } };
const CONFIRM = { confirm: { type: "boolean", description: "破壞性操作必須為 true。" } };
const TOKEN_NOTE = { capabilityToken: { type: "string", description: "可選。也可用 Authorization: Bearer。" } };

const TOOL_OUTPUT_SCHEMA = {
  type: "object",
  properties: {
    summary: { type: "string" },
    affectedIds: { type: "array", items: { type: "string" } },
    before: { type: "string" },
    after: { type: "string" },
    error: { type: ["object", "null"] },
    next: { type: "array", items: { type: "string" } },
    dryRun: { type: "boolean" },
    persisted: { type: "boolean" },
    requestId: {},
  },
  required: ["summary", "affectedIds"],
  additionalProperties: true,
};

export function resourceUri(pubId: string, path: string) {
  return `folio://pub/${pubId}/${path}`;
}

function layerTree(doc: FolioDoc) {
  return doc.layers.map((layer) => ({
    id: layer.id,
    name: layer.name,
    kind: layer.kind,
    visible: layer.visible,
    locked: layer.locked,
    objects: layer.objects.map((o) => ({
      id: o.id,
      type: o.type,
      name: o.name,
      x: Math.round(o.x),
      y: Math.round(o.y),
      visible: o.visible,
      locked: o.locked,
      artboardId: o.artboardId ?? null,
    })),
  }));
}

function staticTools(): ToolDef[] {
  return [
    {
      name: "get_document_summary",
      description: "取得發布文件摘要：名稱、畫板、圖層、token、外部網站與設計檢查概況。唯讀。",
      inputSchema: schema({}),
      annotations: { title: "文件摘要", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      access: "read",
      handler: async (_args, ctx) => {
        const inspect = inspectDoc(ctx.pub.doc);
        const body: ToolResultBody = {
          summary: `「${ctx.pub.name}」${inspect.artboards.length} 張畫板、${inspect.layers.length} 層、${inspect.objects.length} 個物件、${inspect.tokens.length} 個 token。`,
          affectedIds: [ctx.pub.doc.id],
          inspect,
          embed: `${ctx.origin}/embed/${ctx.pub.id}`,
          next: ["用 list_artboards 看畫板，或 resources/read folio://pub/.../document"],
        };
        return toolContent(body);
      },
    },
    {
      name: "list_artboards",
      description: "列出可渲染的畫板與文字參數。唯讀。別名 list_boards。",
      inputSchema: schema({}),
      annotations: { title: "列出畫板", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (_args, ctx) => {
        const boards = boardsOf(ctx.pub.doc);
        const binds = collectBindings(ctx.pub.doc);
        const body: ToolResultBody = {
          summary: `畫板 ${boards.length} 張。內嵌 ${ctx.origin}/embed/${ctx.pub.id}`,
          affectedIds: boards.map((b) => b.id),
          artboards: boards.map((b, i) => ({
            id: b.id,
            name: b.name,
            width: Math.round(b.width),
            height: Math.round(b.height),
            renderTool: toolSlug(b.name, i),
            sourceId: "sourceId" in b ? b.sourceId ?? null : null,
          })),
          bindings: binds,
          next: ["用 get_artboard 取內容，或 render_* 匯出 SVG"],
        };
        return toolContent(body);
      },
    },
    {
      name: "list_boards",
      description: "list_artboards 的相容名稱。",
      inputSchema: schema({}),
      annotations: { title: "列出畫板", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (args, ctx, id) => staticTools().find((t) => t.name === "list_artboards")!.handler(args, ctx, id),
    },
    {
      name: "get_artboard",
      description: "取得單一畫板內容（物件清單；可選 SVG）。唯讀。",
      inputSchema: schema({
        artboardId: { type: "string" },
        includeSvg: { type: "boolean" },
      }),
      annotations: { title: "畫板內容", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (args, ctx, id) => {
        const boards = boardsOf(ctx.pub.doc);
        const artboardId = str(args.artboardId) || str(args.id);
        const board = artboardId ? boards.find((b) => b.id === artboardId || b.name === artboardId) : boards[0];
        if (!board) return jsonRpcError(id, MCP_RESOURCE_MISSING, "找不到畫板", { uri: artboardId });
        const objects: { id: string; type: string; name: string }[] = [];
        walkObjects(ctx.pub.doc, (h) => {
          if ((h.obj.artboardId ?? null) === (board.id === "__page__" ? h.obj.artboardId ?? null : board.id) || board.id === "__page__") {
            objects.push({ id: h.obj.id, type: h.obj.type, name: h.obj.name });
          }
        });
        const filtered =
          board.id === "__page__"
            ? objects
            : objects.filter((o) => {
                const hit = findObject(ctx.pub.doc, o.id);
                return (hit?.obj.artboardId ?? null) === board.id;
              });
        const body: ToolResultBody = {
          summary: `畫板「${board.name}」${Math.round(board.width)}×${Math.round(board.height)}，${filtered.length} 個物件。`,
          affectedIds: [board.id],
          artboard: { id: board.id, name: board.name, width: board.width, height: board.height },
          objects: filtered,
          next: ["用 get_layer_tree 看結構，或 create_object 預覽新增"],
        };
        if (args.includeSvg === true) {
          body.svg = artboardToSvg(ctx.pub.doc, board.id === "__page__" ? null : board.id);
        }
        return toolContent(body);
      },
    },
    {
      name: "get_layer_tree",
      description: "取得圖層樹與物件。唯讀。",
      inputSchema: schema({}),
      annotations: { title: "圖層樹", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (_args, ctx) => {
        const tree = layerTree(ctx.pub.doc);
        const body: ToolResultBody = {
          summary: `${tree.length} 個圖層。`,
          affectedIds: tree.map((l) => l.id),
          layers: tree,
        };
        return toolContent(body);
      },
    },
    {
      name: "get_selection",
      description: "取得目前 MCP session 的選取物件。發布快照沒有編輯器游標，請先 select_objects。唯讀。",
      inputSchema: schema({ ids: { type: "array", items: { type: "string" } } }),
      annotations: { title: "選取物件", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (args, ctx) => {
        const ids = idsOf(args.ids);
        const selected = ids.length ? ids : ctx.session?.selectedIds ?? [];
        const objects = selected
          .map((id) => findObject(ctx.pub.doc, id))
          .filter((h): h is NonNullable<typeof h> => !!h)
          .map((h) => ({ id: h.obj.id, type: h.obj.type, name: h.obj.name, layerId: h.layer.id, artboardId: h.obj.artboardId ?? null }));
        const body: ToolResultBody = {
          summary: objects.length ? `選取 ${objects.length} 個物件。` : "沒有選取。發布稿沒有即時編輯器選取。",
          affectedIds: objects.map((o) => o.id),
          objects,
          next: objects.length ? ["可用 update_object / move_objects 預覽變更"] : ["呼叫 select_objects 設定 session 選取"],
        };
        return toolContent(body);
      },
    },
    {
      name: "select_objects",
      description: "設定此 MCP session 的選取（不寫入文件）。",
      inputSchema: schema({ ids: { type: "array", items: { type: "string" } } }, ["ids"]),
      annotations: { title: "設定選取", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (args, ctx, id) => {
        const ids = idsOf(args.ids);
        if (!ids.length) return jsonRpcError(id, JSONRPC_BAD_PARAMS, "缺少 ids");
        const found = ids.filter((oid) => findObject(ctx.pub.doc, oid));
        if (ctx.session) ctx.session.selectedIds = found;
        const body: ToolResultBody = {
          summary: `session 選取 ${found.length} 個物件。`,
          affectedIds: found,
          next: ["用 get_selection 檢視"],
        };
        return toolContent(body);
      },
    },
    {
      name: "audit_document",
      description: "執行設計檢查：對比、字級、溢出、對齊、間距、安全區、解析度、字體、品牌色、觸控區、元素太小。回傳問題與尚未套用的修正指令。唯讀。",
      inputSchema: schema({}),
      annotations: { title: "設計檢查", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (_args, ctx) => {
        const inspect = inspectDoc(ctx.pub.doc);
        const body: ToolResultBody = {
          summary: `檢查完成：${inspect.audit.error} 個錯誤、${inspect.audit.warn} 個警告。`,
          affectedIds: inspect.audit.issues.flatMap((i) => i.objectIds),
          audit: inspect.audit,
          next: inspect.audit.issues.length ? ["用 preview_changes 預覽修正，確認後 apply_changes"] : ["沒有問題"],
        };
        return toolContent(body);
      },
    },
    {
      name: "list_commands",
      description: "列出與畫布相同的 typed command layer。唯讀。",
      inputSchema: schema({}),
      annotations: { title: "指令目錄", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async () => {
        const lines = COMMAND_CATALOG.map((c) => `- ${c.op} ${c.description}（${c.fields}）`);
        const body: ToolResultBody = {
          summary: `共 ${COMMAND_CATALOG.length} 條指令。寫入仍需 capability token。`,
          affectedIds: [],
          commands: COMMAND_CATALOG,
          catalog: lines.join("\n"),
        };
        return toolContent(body);
      },
    },
    {
      name: "inspect_document",
      description: "完整檢視畫板、圖層、物件、token、外部來源與檢查。唯讀。",
      inputSchema: schema({}),
      annotations: { title: "檢視文件", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (_args, ctx) => {
        const inspect = inspectDoc(ctx.pub.doc);
        const body: ToolResultBody = {
          summary: `「${inspect.name}」物件 ${inspect.objects.length}。`,
          affectedIds: [inspect.id],
          inspect,
        };
        return toolContent(body);
      },
    },
    {
      name: "get_website_status",
      description: "取得文件中外部網站來源的模式、probe、握手狀態。唯讀。不會讀取跨來源 DOM。",
      inputSchema: schema({ sourceId: { type: "string" } }),
      annotations: { title: "外部網站狀態", readOnlyHint: true, idempotentHint: true, openWorldHint: false },
      access: "read",
      handler: async (args, ctx) => {
        const sources = ctx.pub.doc.sources ?? [];
        const sourceId = str(args.sourceId);
        const list = sourceId ? sources.filter((s) => s.id === sourceId) : sources;
        const body: ToolResultBody = {
          summary: list.length ? `${list.length} 個外部來源。` : "這份稿沒有外部網站來源。",
          affectedIds: list.map((s) => s.id),
          sources: list.map((s) => ({
            id: s.id,
            name: s.name,
            mode: s.mode,
            origin: s.origin,
            url: s.url,
            viewport: s.viewport,
            frame: s.frameStatus ? { state: s.frameStatus.state, reason: s.frameStatus.reason } : null,
            coopStatus: s.coopStatus ?? null,
            capabilities: s.coopCapabilities ?? [],
            palette: s.palette ?? [],
          })),
          next: ["Live/Snapshot 可讀；寫入網站需 Cooperative SDK。import_website 為寫入工具。"],
        };
        return toolContent(body);
      },
    },
    {
      name: "export_artboard",
      description: "匯出畫板 SVG 與內嵌網址。唯讀，不改變文件。",
      inputSchema: schema({ artboardId: { type: "string" } }),
      annotations: { title: "匯出畫板", readOnlyHint: true, idempotentHint: true },
      access: "read",
      handler: async (args, ctx, id) => {
        const boards = boardsOf(ctx.pub.doc);
        const artboardId = str(args.artboardId);
        const board = artboardId ? boards.find((b) => b.id === artboardId || b.name === artboardId) : boards[0];
        if (!board) return jsonRpcError(id, MCP_RESOURCE_MISSING, "找不到畫板");
        const svg = artboardToSvg(ctx.pub.doc, board.id === "__page__" ? null : board.id);
        const frame = exportFrame(ctx.pub.doc, board.id === "__page__" ? null : board.id);
        const embed = `${ctx.origin}/embed/${ctx.pub.id}`;
        const body: ToolResultBody = {
          summary: `已匯出「${board.name}」${Math.round(frame.width)}×${Math.round(frame.height)}。內嵌：${embed}`,
          affectedIds: [board.id],
          svg,
          embed,
        };
        return toolContent(body);
      },
    },
    {
      name: "create_object",
      description: "建立物件（rect/ellipse/text 等）。預設 dry-run 預覽；寫入需 capability token 與 dryRun:false。",
      inputSchema: schema({
        type: { type: "string", description: "rect | ellipse | text | ..." },
        name: { type: "string" },
        x: { type: "number" },
        y: { type: "number" },
        width: { type: "number" },
        height: { type: "number" },
        text: { type: "string" },
        color: { type: "string" },
        artboardId: { type: "string" },
        object: { type: "object", description: "完整物件，可與頂層欄位擇一" },
        ...DRY,
        ...TOKEN_NOTE,
      }),
      annotations: { title: "建立物件", readOnlyHint: false, destructiveHint: false, openWorldHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        const denied = denyWrite(id, dryRun);
        if (denied && !canWrite(ctx)) return denied;
        const object = args.object && typeof args.object === "object" ? args.object : {
          type: str(args.type) || "rect",
          name: str(args.name) || undefined,
          x: num(args.x) ?? 40,
          y: num(args.y) ?? 40,
          width: num(args.width) ?? 120,
          height: num(args.height) ?? 80,
          text: str(args.text) || "文字",
          fill: str(args.color) ? { kind: "solid", color: str(args.color), opacity: 1 } : undefined,
        };
        const parsed = parseFolioCommand({ op: "addObject", object, artboardId: str(args.artboardId) || undefined }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "update_object",
      description: "依 ID 更新物件。預設預覽；寫入需 token。",
      inputSchema: schema({
        id: { type: "string" },
        patch: { type: "object" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["id", "patch"]),
      annotations: { title: "更新物件", readOnlyHint: false, destructiveHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "updateObject", id: args.id, patch: args.patch }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "delete_object",
      description: "刪除物件。破壞性：需要 confirm:true、capability token，且 dryRun:false 才會寫入。",
      inputSchema: schema({
        ids: { type: "array", items: { type: "string" } },
        id: { type: "string" },
        ...DRY,
        ...CONFIRM,
        ...TOKEN_NOTE,
      }),
      annotations: { title: "刪除物件", readOnlyHint: false, destructiveHint: true },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun, confirm } = writeFlags(args);
        const blocked = needConfirm(id, confirm, "刪除物件");
        if (blocked) return blocked;
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "deleteObjects", ids: idsOf(args.ids).concat(idsOf(args.id)) }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, {
          dryRun,
          persist: !dryRun && canWrite(ctx),
          next: dryRun ? ["預覽刪除。confirm:true 且 dryRun:false 才會寫入。"] : undefined,
        });
      },
    },
    {
      name: "move_objects",
      description: "移動物件。預設預覽。",
      inputSchema: schema({
        ids: { type: "array", items: { type: "string" } },
        dx: { type: "number" },
        dy: { type: "number" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["ids"]),
      annotations: { title: "移動物件", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "moveObjects", ids: idsOf(args.ids), dx: num(args.dx) ?? 0, dy: num(args.dy) ?? 0 }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "align_objects",
      description: "對齊物件（left/right/top/bottom/hcenter/vcenter）。預設預覽。走同一套 command layer。",
      inputSchema: schema({
        ids: { type: "array", items: { type: "string" } },
        edge: { type: "string" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["ids", "edge"]),
      annotations: { title: "對齊物件", readOnlyHint: false, destructiveHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const edge = str(args.edge) as AlignEdge;
        const allowed: AlignEdge[] = ["left", "right", "top", "bottom", "hcenter", "vcenter"];
        if (!allowed.includes(edge)) return jsonRpcError(id, JSONRPC_BAD_PARAMS, "edge 無效");
        const ids = idsOf(args.ids);
        const objs = ids.map((oid) => findObject(ctx.pub.doc, oid)?.obj).filter((o): o is NonNullable<typeof o> => !!o);
        const deltas = alignDeltas(objs, edge);
        const commands: FolioCommand[] = [];
        for (const [oid, d] of deltas) {
          if (d.x || d.y) commands.push({ op: "moveObjects", ids: [oid], dx: d.x, dy: d.y });
        }
        if (!commands.length) {
          return toolContent({ summary: "物件已對齊，無需移動。", affectedIds: ids, dryRun, persisted: false });
        }
        const parsed = parseFolioCommand({ op: "batch", commands, label: `對齊 ${edge}` }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "upsert_token",
      description: "建立或更新設計 token。預設預覽。",
      inputSchema: schema({
        token: { type: "object", description: "{id,name,kind,value}" },
        replaceUsage: { type: "boolean" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["token"]),
      annotations: { title: "設計 token", readOnlyHint: false, destructiveHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "updateToken", token: args.token, replaceUsage: args.replaceUsage }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "apply_token",
      description: "把 token 套到物件。預設預覽。",
      inputSchema: schema({
        ids: { type: "array", items: { type: "string" } },
        tokenId: { type: "string" },
        target: { type: "string" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["ids", "tokenId"]),
      annotations: { title: "套用 token", readOnlyHint: false, destructiveHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "applyToken", ids: idsOf(args.ids), tokenId: args.tokenId, target: args.target }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "import_website",
      description: "匯入外部自架網站為 external source。預設預覽。寫入需 token。MCP 不會截跨來源畫面。",
      inputSchema: schema({
        url: { type: "string" },
        mode: { type: "string", description: "live | snapshot | cooperative" },
        viewport: { type: "string" },
        notes: { type: "string" },
        ...DRY,
        ...TOKEN_NOTE,
      }, ["url"]),
      annotations: { title: "匯入網站", readOnlyHint: false, destructiveHint: false, openWorldHint: true },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({
          op: "importSite",
          url: args.url,
          mode: args.mode,
          viewport: args.viewport,
          notes: args.notes,
          reconstruct: false,
        }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "create_version",
      description: "建立版本 checkpoint（摘要與差異，不含密鑰）。寫入需 token；dry-run 只預覽會寫入的摘要。",
      inputSchema: schema({
        summary: { type: "string" },
        ...DRY,
        ...TOKEN_NOTE,
      }),
      annotations: { title: "建立版本", readOnlyHint: false, destructiveHint: false, idempotentHint: false },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun } = writeFlags(args);
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const inspect = inspectDoc(ctx.pub.doc);
        const cp: VersionCheckpoint = {
          id: `ver-${Date.now().toString(36)}`,
          at: Date.now(),
          summary: str(args.summary) || `版本 ${inspect.name}`,
          before: ctx.pub.checkpoints?.at(-1)?.after || "初版",
          after: `${inspect.artboards.length} 畫板 / ${inspect.objects.length} 物件`,
          affectedIds: [ctx.pub.doc.id],
        };
        if (!dryRun) {
          const next = [...(ctx.pub.checkpoints ?? []), cp].slice(-40);
          const saved = await ctx.persistCheckpoints(next);
          if (!saved.ok) return jsonRpcError(id, JSONRPC_BAD_PARAMS, sanitizePublicError(saved.message));
          ctx.pub.checkpoints = next;
        }
        const body: ToolResultBody = {
          summary: dryRun ? `預覽版本「${cp.summary}」。` : `已建立版本「${cp.summary}」。`,
          affectedIds: [cp.id],
          before: cp.before,
          after: cp.after,
          dryRun,
          persisted: !dryRun,
          checkpoint: cp,
          next: dryRun ? ["設 dryRun:false 並帶入 token 以寫入 checkpoint"] : [`resources/read ${resourceUri(ctx.pub.id, `versions/${cp.id}`)}`],
        };
        return toolContent(body);
      },
    },
    {
      name: "adapt_artboard",
      description:
        "依現有畫板預覽另一個尺寸（手機／平板／桌面／社群／印刷）。mode：fixed 固定、scale 等比、reflow 依約束重排、independent 獨立版面。此工具只產生預覽，不會寫入；確認後用 apply_changes。代理不可自動重排整份作品。",
      inputSchema: schema({
        sourceId: { type: "string" },
        width: { type: "number" },
        height: { type: "number" },
        mode: { type: "string", description: "fixed | scale | reflow | independent" },
        placement: { type: "string", description: "copy（另開）或 in-place（改這張）。independent 只能 copy。" },
        name: { type: "string" },
        kind: { type: "string" },
      }, ["sourceId", "width", "height", "mode"]),
      annotations: { title: "預覽切換尺寸", readOnlyHint: true, destructiveHint: false },
      access: "read",
      handler: async (args, ctx, id) => {
        const parsed = parseFolioCommand(
          {
            op: "adaptArtboard",
            sourceId: args.sourceId,
            width: args.width,
            height: args.height,
            mode: args.mode,
            placement: args.placement,
            name: args.name,
            kind: args.kind,
          },
          id,
        );
        if (parsed.error) return parsed.error;
        const result = applyCommand(ctx.pub.doc, parsed.command!, {});
        const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : "";
        const issues = result.ok && result.doc && artboardId ? adaptIssues(result.doc, artboardId) : [];
        const body: ToolResultBody = {
          summary: result.ok ? `尚未寫入。${adaptSummary(issues)}` : commandToMcpText(result),
          affectedIds: result.affectedIds,
          before: result.before,
          after: result.after,
          error: result.error ?? null,
          dryRun: true,
          persisted: false,
          commands: [parsed.command!],
          audit: { issues: issues.map((i) => ({ id: i.id, kind: i.kind, severity: i.severity, title: i.title, detail: i.detail, objectIds: i.objectIds })) },
          next: result.ok ? ["用 apply_changes 並帶入 token、confirm:true、dryRun:false 套用"] : ["修正參數後再預覽"],
        };
        return toolContent(body, !result.ok);
      },
    },
    {
      name: "preview_changes",
      description: "預覽一組 command layer 變更，不寫入。等同 proposeChanges。",
      inputSchema: schema({
        title: { type: "string" },
        summary: { type: "string" },
        commands: { type: "array", items: { type: "object" } },
      }, ["title", "commands"]),
      annotations: { title: "預覽變更", readOnlyHint: true, destructiveHint: false },
      access: "read",
      handler: async (args, ctx, id) => {
        const parsed = parseFolioCommand({ op: "proposeChanges", title: args.title, summary: args.summary, commands: args.commands }, id);
        if (parsed.error) return parsed.error;
        const result = await runCommand(ctx.pub.doc, parsed.command!, {}, ctx.effects);
        const body: ToolResultBody = {
          summary: result.ok ? `建議尚未寫入。${result.label}。${result.before} → ${result.after}` : commandToMcpText(result),
          affectedIds: result.affectedIds,
          before: result.before,
          after: result.after,
          error: result.error ?? null,
          dryRun: true,
          persisted: false,
          commands: parsed.command!.op === "proposeChanges" ? parsed.command.commands : [],
          next: result.ok ? ["用 apply_changes 並帶入 token、confirm:true、dryRun:false 套用"] : ["修正指令後再預覽"],
        };
        return toolContent(body, !result.ok);
      },
    },
    {
      name: "apply_changes",
      description: "套用先前預覽的 command 批次。需要 capability token、confirm:true、dryRun:false。",
      inputSchema: schema({
        commands: { type: "array", items: { type: "object" } },
        label: { type: "string" },
        ...DRY,
        ...CONFIRM,
        ...TOKEN_NOTE,
      }, ["commands"]),
      annotations: { title: "套用變更", readOnlyHint: false, destructiveHint: true },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun, confirm } = writeFlags(args);
        const blocked = needConfirm(id, confirm, "套用變更");
        if (blocked) return blocked;
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const parsed = parseFolioCommand({ op: "batch", commands: args.commands, label: args.label }, id);
        if (parsed.error) return parsed.error;
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "apply_command",
      description: "低階：套用一條與編輯器相同的指令。預設 dry-run。寫入需 token。刪除/發布等破壞性指令另需 confirm。",
      inputSchema: schema({
        op: { type: "string" },
        command: { type: "object" },
        ...DRY,
        ...CONFIRM,
        ...TOKEN_NOTE,
      }),
      annotations: { title: "套用指令", readOnlyHint: false, destructiveHint: true },
      access: "write",
      handler: async (args, ctx, id) => {
        const { dryRun, confirm } = writeFlags(args);
        const raw = args.command ?? args;
        const parsed = parseFolioCommand(raw, id);
        if (parsed.error) return parsed.error;
        const op = parsed.command!.op;
        if (op === "publish") {
          return jsonRpcError(
            id,
            MCP_DENIED,
            "發布請用 publish_document。apply_command 不會建立新發布稿，也不會回傳寫入 token。",
          );
        }
        const destructive = op === "deleteObjects";
        if (destructive) {
          const blocked = needConfirm(id, confirm, op);
          if (blocked) return blocked;
        }
        if (parsed.command!.op === "proposeChanges") {
          return runAndShape(ctx, parsed.command!, { dryRun: true, persist: false, next: ["建議不會寫入。用 apply_changes 套用。"] });
        }
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        return runAndShape(ctx, parsed.command!, { dryRun, persist: !dryRun && canWrite(ctx) });
      },
    },
    {
      name: "publish_document",
      description: "把目前發布稿再存一版並建立 checkpoint。破壞性：需要 token、confirm:true、dryRun:false。",
      inputSchema: schema({
        summary: { type: "string" },
        ...DRY,
        ...CONFIRM,
        ...TOKEN_NOTE,
      }),
      annotations: { title: "發布修訂", readOnlyHint: false, destructiveHint: true, openWorldHint: false },
      access: "publish",
      handler: async (args, ctx, id) => {
        const { dryRun, confirm } = writeFlags(args);
        const blocked = needConfirm(id, confirm, "發布修訂");
        if (blocked) return blocked;
        if (!dryRun && !canWrite(ctx)) return denyWrite(id, false);
        const inspect = inspectDoc(ctx.pub.doc);
        const cp: VersionCheckpoint = {
          id: `pub-${Date.now().toString(36)}`,
          at: Date.now(),
          summary: str(args.summary) || `發布 ${inspect.name}`,
          before: ctx.pub.checkpoints?.at(-1)?.after || "初版",
          after: `${inspect.artboards.length} 畫板 / ${inspect.objects.length} 物件`,
          affectedIds: [ctx.pub.id],
        };
        if (!dryRun) {
          const saved = await ctx.persistDoc(ctx.pub.doc);
          if (!saved.ok) return jsonRpcError(id, MCP_DENIED, sanitizePublicError(saved.message));
          const next = [...(ctx.pub.checkpoints ?? []), cp].slice(-40);
          const cps = await ctx.persistCheckpoints(next);
          if (!cps.ok) return jsonRpcError(id, MCP_DENIED, sanitizePublicError(cps.message));
          ctx.pub.checkpoints = next;
        }
        const body: ToolResultBody = {
          summary: dryRun ? "預覽發布修訂，尚未寫入。" : `已寫入發布稿並建立版本 ${cp.id}。`,
          affectedIds: [ctx.pub.id, cp.id],
          before: cp.before,
          after: cp.after,
          dryRun,
          persisted: !dryRun,
          embed: `${ctx.origin}/embed/${ctx.pub.id}`,
          checkpoint: cp,
          next: dryRun ? ["帶入 token、confirm:true、dryRun:false"] : ["公開內嵌頁未改變路徑"],
        };
        return toolContent(body);
      },
    },
  ];
}

function renderTools(pub: Publication, origin: string): ToolDef[] {
  const boards = boardsOf(pub.doc);
  const binds = collectBindings(pub.doc);
  const properties: Record<string, unknown> = {};
  for (const b of binds) properties[b.key] = { type: "string", description: `預設「${b.sample}」` };
  return boards.map((board, i) => ({
    name: toolSlug(board.name, i),
    description: `依參數重繪畫板「${board.name}」（${Math.round(board.width)}×${Math.round(board.height)}）。唯讀，回傳 SVG 與內嵌網址。`,
    inputSchema: { type: "object", properties, additionalProperties: false },
    annotations: { title: `渲染 ${board.name}`, readOnlyHint: true, idempotentHint: true },
    access: "read" as const,
    handler: async (args, ctx) => {
      const vars: Record<string, string> = {};
      for (const b of binds) {
        const v = args[b.key];
        if (typeof v === "string") vars[b.key] = v;
      }
      const live = applyBindings(ctx.pub.doc, vars);
      const svg = artboardToSvg(live, board.id === "__page__" ? null : board.id);
      const q = new URLSearchParams(vars).toString();
      const embed = `${origin}/embed/${pub.id}${q ? `?${q}` : ""}`;
      const frame = exportFrame(live, board.id === "__page__" ? null : board.id);
      const body: ToolResultBody = {
        summary: `已重繪「${board.name}」${Math.round(frame.width)}×${Math.round(frame.height)}。\n內嵌：${embed}`,
        affectedIds: [board.id],
        svg,
        embed,
      };
      return {
        content: [
          { type: "text", text: body.summary },
          { type: "text", text: svg },
        ],
        structuredContent: body,
        isError: false,
      };
    },
  }));
}

export function toolsFor(pub: Publication, origin: string): ToolDef[] {
  return [...staticTools(), ...renderTools(pub, origin)];
}

export function publicToolList(pub: Publication, origin: string) {
  return toolsFor(pub, origin).map((t) => ({
    name: t.name,
    title: t.annotations.title,
    description: t.description,
    inputSchema: t.inputSchema,
    outputSchema: TOOL_OUTPUT_SCHEMA,
    annotations: t.annotations,
  }));
}

export function listResources(pub: Publication) {
  const id = pub.id;
  const resources = [
    { uri: resourceUri(id, "document"), name: "文件", title: "文件", description: "發布稿摘要與檢查", mimeType: "application/json" },
    { uri: resourceUri(id, "artboards"), name: "畫板", title: "畫板", description: "所有畫板", mimeType: "application/json" },
    { uri: resourceUri(id, "layers"), name: "圖層", title: "圖層", description: "圖層樹", mimeType: "application/json" },
    { uri: resourceUri(id, "tokens"), name: "設計 token", title: "設計 token", description: "顏色/字級/間距等 token", mimeType: "application/json" },
    { uri: resourceUri(id, "sources"), name: "外部網站來源", title: "外部網站來源", description: "Live / Snapshot / Cooperative", mimeType: "application/json" },
    { uri: resourceUri(id, "versions"), name: "版本 checkpoint", title: "版本", description: "已建立的版本摘要", mimeType: "application/json" },
  ];
  for (const b of boardsOf(pub.doc)) {
    resources.push({
      uri: resourceUri(id, `artboards/${b.id}`),
      name: b.name,
      title: b.name,
      description: `畫板 ${Math.round(b.width)}×${Math.round(b.height)}`,
      mimeType: "application/json",
    });
  }
  for (const l of pub.doc.layers) {
    resources.push({
      uri: resourceUri(id, `layers/${l.id}`),
      name: l.name,
      title: l.name,
      description: `${l.kind} 圖層`,
      mimeType: "application/json",
    });
  }
  for (const s of pub.doc.sources ?? []) {
    resources.push({
      uri: resourceUri(id, `sources/${s.id}`),
      name: s.name,
      title: s.name,
      description: `${s.mode} ${s.origin || s.url}`,
      mimeType: "application/json",
    });
  }
  for (const v of pub.checkpoints ?? []) {
    resources.push({
      uri: resourceUri(id, `versions/${v.id}`),
      name: v.summary,
      title: v.summary,
      description: v.after,
      mimeType: "application/json",
    });
  }
  return resources;
}

export function resourceTemplates(pub: Publication) {
  const id = pub.id;
  return [
    { uriTemplate: resourceUri(id, "artboards/{artboardId}"), name: "畫板", mimeType: "application/json" },
    { uriTemplate: resourceUri(id, "layers/{layerId}"), name: "圖層", mimeType: "application/json" },
    { uriTemplate: resourceUri(id, "sources/{sourceId}"), name: "外部網站", mimeType: "application/json" },
    { uriTemplate: resourceUri(id, "versions/{versionId}"), name: "版本", mimeType: "application/json" },
  ];
}

export function readResource(pub: Publication, uri: string): { uri: string; mimeType: string; text: string } | null {
  const prefix = `folio://pub/${pub.id}/`;
  if (!uri.startsWith(prefix) && uri !== `folio://pub/${pub.id}`) return null;
  const path = uri.startsWith(prefix) ? uri.slice(prefix.length) : "document";
  const inspect = inspectDoc(pub.doc);
  let payload: unknown = null;
  if (path === "document" || path === "") payload = inspect;
  else if (path === "artboards") payload = inspect.artboards;
  else if (path === "layers") payload = layerTree(pub.doc);
  else if (path === "tokens") payload = inspect.tokens;
  else if (path === "sources") payload = inspect.sources;
  else if (path === "versions") payload = pub.checkpoints ?? [];
  else if (path.startsWith("artboards/")) {
    const bid = path.slice("artboards/".length);
    const board = boardsOf(pub.doc).find((b) => b.id === bid);
    if (!board) return null;
    payload = board;
  } else if (path.startsWith("layers/")) {
    const lid = path.slice("layers/".length);
    const layer = layerTree(pub.doc).find((l) => l.id === lid);
    if (!layer) return null;
    payload = layer;
  } else if (path.startsWith("sources/")) {
    const sid = path.slice("sources/".length);
    const source = inspect.sources.find((s) => s.id === sid);
    if (!source) return null;
    payload = source;
  } else if (path.startsWith("versions/")) {
    const vid = path.slice("versions/".length);
    const cp = (pub.checkpoints ?? []).find((c) => c.id === vid);
    if (!cp) return null;
    payload = cp;
  } else return null;
  return { uri, mimeType: "application/json", text: JSON.stringify(payload, null, 2) };
}

export async function callNamedTool(name: string, args: Record<string, unknown>, ctx: McpDispatchCtx, id: RpcId | undefined) {
  const tool = toolsFor(ctx.pub, ctx.origin).find((t) => t.name === name);
  if (!tool) return jsonRpcError(id, JSONRPC_NO_METHOD, `沒有工具 ${name}`);
  if (tool.access !== "read") {
    const dryRun = bool(args.dryRun, true);
    if (!dryRun && !canWrite(ctx) && tool.name !== "preview_changes") {
      return jsonRpcError(id, MCP_UNAUTHORIZED, "寫入需要 capability token。公開 MCP 預設唯讀。");
    }
    if (!dryRun && canWrite(ctx)) {
      const limited = checkRateLimit(ctx.rateKey || "local", true);
      if (!limited.ok) return jsonRpcError(id, MCP_RATE_LIMIT, "寫入過於頻繁，請稍後再試");
    }
  }
  try {
    const result = await tool.handler(asRecord(args), ctx, id);
    if (result && typeof result === "object" && "jsonrpc" in result) return result;
    if (result && typeof result === "object" && "structuredContent" in result) {
      const sc = (result as { structuredContent: Record<string, unknown> }).structuredContent;
      if (sc && typeof sc === "object") sc.requestId = id ?? null;
    }
    return result;
  } catch (e) {
    return jsonRpcError(id, -32603, sanitizePublicError(e instanceof Error ? e.message : "工具執行失敗"));
  }
}

export async function dispatchMcpMethod(msg: Rpc, ctx: McpDispatchCtx) {
  const method = msg.method ?? "";
  const id = msg.id;
  const params = asRecord(msg.params);
  if (method === "ping") return jsonRpcOk(id, {});
  if (method === "tools/list") return jsonRpcOk(id, { tools: publicToolList(ctx.pub, ctx.origin) });
  if (method === "tools/call") {
    const name = str(params.name);
    const args = asRecord(params.arguments);
    if (str(args.capabilityToken) && !ctx.token) ctx.token = str(args.capabilityToken);
    if (!name) return jsonRpcError(id, JSONRPC_BAD_PARAMS, "缺少 tool name");
    const result = await callNamedTool(name, args, ctx, id);
    if (result && typeof result === "object" && "jsonrpc" in result) return result;
    return jsonRpcOk(id, result);
  }
  if (method === "resources/list") return jsonRpcOk(id, { resources: listResources(ctx.pub) });
  if (method === "resources/templates/list") return jsonRpcOk(id, { resourceTemplates: resourceTemplates(ctx.pub) });
  if (method === "resources/read") {
    const uri = str(params.uri);
    if (!uri) return jsonRpcError(id, JSONRPC_BAD_PARAMS, "缺少 uri");
    const contents = readResource(ctx.pub, uri);
    if (!contents) return jsonRpcError(id, MCP_RESOURCE_MISSING, "找不到資源", { uri });
    return jsonRpcOk(id, { contents: [contents] });
  }
  if (method === "prompts/list") return jsonRpcError(id, JSONRPC_NO_METHOD, "此伺服器未提供 prompts");
  return jsonRpcError(id, JSONRPC_NO_METHOD, `未知方法 ${method}`);
}

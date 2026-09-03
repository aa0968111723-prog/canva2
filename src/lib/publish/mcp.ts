import { commandToMcpText, mcpCommandPayload } from "@/lib/commands/apply";
import { inspectDoc } from "@/lib/commands/inspect";
import { parseCommand } from "@/lib/commands/parse";
import { runCommand } from "@/lib/commands/run";
import { COMMAND_CATALOG } from "@/lib/commands/types";
import { exportFrame } from "@/lib/documents/artboards";
import { applyBindings, artboardToSvg, collectBindings } from "@/lib/editor/svg";
import { insertPublication, savePublicationDoc, type Publication } from "@/lib/publish/actions";
import { loadWebsiteMeta } from "@/lib/publish/website";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, MCP-Session-Id, Last-Event-ID, Authorization",
  "Access-Control-Expose-Headers": "MCP-Session-Id, MCP-Protocol-Version",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "MCP-Protocol-Version": "2025-03-26", ...CORS, ...extra },
  });
}

function sse(body: unknown) {
  return new Response(`event: message\ndata: ${JSON.stringify(body)}\n\n`, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      Connection: "keep-alive",
      "MCP-Protocol-Version": "2025-03-26",
      ...CORS,
    },
  });
}

function toolSlug(name: string, i: number) {
  const ascii = name.replace(/[^\w]+/g, "_").replace(/^_|_$/g, "");
  if (ascii && /^[A-Za-z]/.test(ascii)) return `render_${ascii}`.slice(0, 40);
  return `render_board_${i + 1}`;
}

function commandTools() {
  const catalog = COMMAND_CATALOG.map((c) => `${c.op}: ${c.description} 欄位 ${c.fields}`).join("\n");
  return [
    {
      name: "list_commands",
      description: "列出可對此稿執行的編輯指令（與畫布、快捷鍵同一套）。",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "inspect_document",
      description: "檢視畫板、圖層、物件與文字參數。修改前請先呼叫。",
      inputSchema: { type: "object", properties: {} },
    },
    {
      name: "apply_command",
      description: `對發布稿套用一條編輯指令並寫回。成功才回 ok。指令：\n${catalog}`,
      inputSchema: {
        type: "object",
        properties: {
          op: { type: "string", description: "指令名稱，例如 updateText、moveObjects" },
          command: { type: "object", description: "完整指令物件 {op,...}，可與頂層欄位擇一" },
        },
      },
    },
    {
      name: "import_website",
      description: "抓取公開網址的標題與配色，在新畫板做成視覺稿並寫回。失敗會回真實錯誤。",
      inputSchema: {
        type: "object",
        properties: { url: { type: "string", description: "https 公開網址" } },
        required: ["url"],
      },
    },
  ];
}

function toolsOf(pub: Publication, origin: string) {
  const boards = pub.doc.artboards?.length
    ? pub.doc.artboards
    : [{ id: "__page__", name: pub.doc.name, x: 0, y: 0, width: pub.doc.width, height: pub.doc.height, background: pub.doc.background }];
  const binds = collectBindings(pub.doc);
  const props: Record<string, { type: string; description: string }> = {};
  for (const b of binds) {
    props[b.key] = { type: "string", description: `預設「${b.sample}」` };
  }
  const list = {
    name: "list_boards",
    description: `列出「${pub.name}」可渲染的畫板與文字參數。`,
    inputSchema: { type: "object", properties: {} },
  };
  const renderTools = boards.map((ab, i) => ({
    name: toolSlug(ab.name, i),
    description: `依參數重繪畫板「${ab.name}」（${Math.round(ab.width)}×${Math.round(ab.height)}）。回傳 SVG 與內嵌網址。`,
    inputSchema: { type: "object", properties: props },
  }));
  return { boards, binds, tools: [list, ...renderTools, ...commandTools()], origin };
}

function ok(id: Rpc["id"], result: unknown) {
  return { jsonrpc: "2.0", id: id ?? null, result };
}

function fail(id: Rpc["id"], message: string, code = -32000) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code, message } };
}

function textResult(id: Rpc["id"], text: string, extra?: unknown) {
  const content: { type: string; text: string }[] = [{ type: "text", text }];
  if (extra != null) content.push({ type: "text", text: JSON.stringify(extra) });
  return ok(id, { content });
}

async function persistDoc(pub: Publication, doc: Publication["doc"]) {
  const saved = await savePublicationDoc(pub.id, doc, pub.name);
  if (!saved.ok) return saved;
  pub.doc = doc;
  return saved;
}

async function callTool(pub: Publication, origin: string, name: string, args: Record<string, unknown>, rpcId: Rpc["id"]) {
  const meta = toolsOf(pub, origin);
  const vars: Record<string, string> = {};
  for (const b of meta.binds) {
    const v = args[b.key];
    if (typeof v === "string") vars[b.key] = v;
  }
  if (name === "list_boards") {
    const lines = meta.boards.map((ab, i) => `- ${ab.name} (${Math.round(ab.width)}×${Math.round(ab.height)}) tool=${toolSlug(ab.name, i)}`);
    const params = meta.binds.map((b) => `${b.key}「${b.sample}」`).join("、") || "無";
    return ok(rpcId, {
      content: [
        {
          type: "text",
          text: `畫板：\n${lines.join("\n")}\n參數：${params}\n內嵌：${origin}/embed/${pub.id}`,
        },
      ],
    });
  }
  if (name === "list_commands") {
    const lines = COMMAND_CATALOG.map((c) => `- ${c.op} ${c.description}（${c.fields}）`);
    return textResult(rpcId, `可執行指令（與畫布同一套，成功才會寫回）：\n${lines.join("\n")}`);
  }
  if (name === "inspect_document") {
    return textResult(rpcId, JSON.stringify(inspectDoc(pub.doc), null, 2));
  }
  if (name === "import_website") {
    const url = typeof args.url === "string" ? args.url : "";
    const parsed = parseCommand({ op: "importSite", url });
    if (!parsed.ok) return fail(rpcId, parsed.error.message);
    const applied = await runCommand(pub.doc, parsed.command, {}, { fetchSite: loadWebsiteMeta, publish: insertPublication });
    if (!applied.ok) return fail(rpcId, applied.error?.message ?? "匯入失敗");
    if (!applied.doc) return fail(rpcId, "匯入沒有產生文件");
    const saved = await persistDoc(pub, applied.doc);
    if (!saved.ok) return fail(rpcId, saved.message);
    return textResult(rpcId, commandToMcpText(applied), { ...mcpCommandPayload(applied), inspect: inspectDoc(applied.doc) });
  }
  if (name === "apply_command") {
    const raw = args.command ?? args;
    const parsed = parseCommand(raw);
    if (!parsed.ok) return fail(rpcId, parsed.error.message);
    const applied = await runCommand(pub.doc, parsed.command, {}, { fetchSite: loadWebsiteMeta, publish: insertPublication });
    if (!applied.ok) return fail(rpcId, applied.error?.message ?? "指令失敗");
    if (applied.doc) {
      const saved = await persistDoc(pub, applied.doc);
      if (!saved.ok) return fail(rpcId, saved.message);
    }
    const inspect = applied.doc ? inspectDoc(applied.doc) : inspectDoc(pub.doc);
    return textResult(rpcId, commandToMcpText(applied), { ...mcpCommandPayload(applied), inspect });
  }
  const renderIdx = meta.tools.filter((t) => t.name.startsWith("render_")).findIndex((t) => t.name === name);
  const board = renderIdx >= 0 ? meta.boards[renderIdx] : undefined;
  if (!board) return fail(rpcId, `沒有工具 ${name}`);
  const live = applyBindings(pub.doc, vars);
  const svg = artboardToSvg(live, board.id === "__page__" ? null : board.id);
  const q = new URLSearchParams(vars).toString();
  const embed = `${origin}/embed/${pub.id}${q ? `?${q}` : ""}`;
  const frame = exportFrame(live, board.id === "__page__" ? null : board.id);
  return ok(rpcId, {
    content: [
      { type: "text", text: `已重繪「${board.name}」${Math.round(frame.width)}×${Math.round(frame.height)}。\n內嵌：${embed}` },
      { type: "text", text: svg },
    ],
  });
}

async function dispatch(pub: Publication, origin: string, msg: Rpc): Promise<unknown> {
  const method = msg.method ?? "";
  if (method === "initialize") {
    return ok(msg.id, {
      protocolVersion: "2025-03-26",
      capabilities: { tools: { listChanged: false }, resources: {} },
      serverInfo: { name: `folio-${pub.name}`, version: "1.1.0" },
      instructions: `這是 Folio 發布的圖形 MCP。先 list_boards 或 inspect_document，用 render_* 重繪，或 apply_command 修改稿件（與編輯器同一套指令，失敗會回真實錯誤）。內嵌頁 ${origin}/embed/${pub.id}`,
    });
  }
  if (method === "notifications/initialized" || method === "notifications/cancelled") return null;
  if (method === "ping") return ok(msg.id, {});
  if (method === "tools/list") return ok(msg.id, { tools: toolsOf(pub, origin).tools });
  if (method === "tools/call") {
    const name = String((msg.params as { name?: string })?.name ?? "");
    const args = ((msg.params as { arguments?: Record<string, unknown> })?.arguments ?? {}) as Record<string, unknown>;
    return callTool(pub, origin, name, args, msg.id);
  }
  if (method === "resources/list") return ok(msg.id, { resources: [] });
  if (method === "prompts/list") return ok(msg.id, { prompts: [] });
  return fail(msg.id, `未知方法 ${method}`, -32601);
}

export function mcpCorsPreflight() {
  return new Response(null, { status: 204, headers: CORS });
}

export async function handleMcpRequestAsync(req: Request, pub: Publication): Promise<Response> {
  const origin = new URL(req.url).origin;
  const accept = req.headers.get("accept") ?? "";
  const wantsSse = accept.includes("text/event-stream");

  if (req.method === "GET") {
    if (wantsSse) {
      return new Response(": ok\n\n", {
        headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", ...CORS },
      });
    }
    const meta = toolsOf(pub, origin);
    return json({ ok: true, name: pub.name, tools: meta.tools.map((t) => t.name), embed: `${origin}/embed/${pub.id}` });
  }

  let body: unknown = null;
  try {
    body = await req.json();
  } catch {
    return json({ jsonrpc: "2.0", error: { code: -32700, message: "無效 JSON" }, id: null }, 400);
  }
  const messages: Rpc[] = Array.isArray(body) ? body : [body as Rpc];
  const replies: unknown[] = [];
  for (const m of messages) {
    const r = await dispatch(pub, origin, m);
    if (r != null) replies.push(r);
  }
  const payload = Array.isArray(body) ? replies : replies[0] ?? { jsonrpc: "2.0", id: null, result: {} };
  return wantsSse ? sse(payload) : json(payload);
}

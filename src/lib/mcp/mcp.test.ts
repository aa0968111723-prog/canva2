import assert from "node:assert/strict";
import { describe, it, beforeEach } from "node:test";
import { applyCommand } from "../commands/apply.ts";
import { parseCommand } from "../commands/parse.ts";
import { makeLayer, makeRect, makeText, solid } from "../documents/factory.ts";
import type { FolioDoc } from "../documents/types.ts";
import {
  callTool,
  connect,
  disconnect,
  ensureBuiltinMock,
  listConnections,
  previewTool,
  readResource,
  registerConnection,
  removeConnection,
  resetMcpManager,
  setEnabled,
} from "./manager.server.ts";
import { handleMockMcpRequest, dispatchMockMcp } from "./mock.ts";
import { jsonRpcRequest, rpcResult } from "./protocol.ts";
import { translateMcpResult } from "./translate.ts";
import { MCP_MOCK_ID } from "./types.ts";
import { assertMcpEndpoint, hostIsBlocked } from "./url.ts";

function sampleDoc(): FolioDoc {
  return {
    id: "doc-mcp-1",
    name: "既有稿",
    width: 800,
    height: 600,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [
      makeLayer("vector", "圖層 1", [
        makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618") }),
        makeText({ id: "t1", name: "標題", x: 40, y: 140, text: "Hello", width: 200 }),
      ]),
    ],
    artboards: [{ id: "ab1", name: "海報", x: 0, y: 0, width: 800, height: 600, background: "#f3f1ec" }],
    tokens: [{ id: "ink", name: "墨色", kind: "color", value: "#161618" }],
    createdAt: 1,
    updatedAt: 1,
    openedAt: 1,
  };
}

describe("MCP endpoint 防護", () => {
  it("拒絕內網、本機、metadata、檔案與帳密", () => {
    const blocked = [
      "http://127.0.0.1/secret",
      "http://localhost:22",
      "http://169.254.169.254/latest/meta-data/",
      "http://metadata.google.internal/",
      "http://192.168.1.8/mcp",
      "http://10.0.0.4/mcp",
      "http://172.16.0.2/mcp",
      "file:///etc/passwd",
      "http://user:pass@example.com/mcp",
      "http://2852039166/",
    ];
    for (const url of blocked) {
      const r = assertMcpEndpoint(url);
      assert.equal(r.ok, false, url);
    }
    assert.equal(hostIsBlocked("169.254.169.254"), true);
    assert.equal(hostIsBlocked("127.0.0.1"), true);
    assert.equal(hostIsBlocked("fd.io"), false);
    assert.equal(hostIsBlocked("fcbarcelona.com"), false);
    assert.equal(hostIsBlocked("fd00::1"), true);
    assert.equal(hostIsBlocked("fc00::1"), true);
  });

  it("外部必須 HTTPS，相對路徑只允許 mock-mcp", () => {
    const http = assertMcpEndpoint("http://example.com/mcp");
    assert.equal(http.ok, false);
    if (!http.ok) assert.equal(http.code, "https");
    const rel = assertMcpEndpoint("/evil");
    assert.equal(rel.ok, false);
    const mock = assertMcpEndpoint("/mock-mcp", "http://127.0.0.1:8080");
    assert.equal(mock.ok, true);
    const https = assertMcpEndpoint("https://example.com/mcp");
    assert.equal(https.ok, true);
  });

  it("會剝掉敏感查詢參數", () => {
    const r = assertMcpEndpoint("https://example.com/mcp?token=abc&ok=1");
    assert.equal(r.ok, true);
    if (r.ok) {
      assert.equal(r.url.searchParams.has("token"), false);
      assert.equal(r.url.searchParams.get("ok"), "1");
      assert.ok(r.stripped.includes("token"));
    }
  });
});

describe("MCP 結果轉譯", () => {
  it("驗證過的 token 變成 updateToken 指令", () => {
    const patch = translateMcpResult({
      structuredContent: {
        folio: {
          verified: true,
          kind: "tokens",
          title: "品牌",
          tokens: [{ id: "brand", name: "品牌綠", kind: "color", value: "#1b3a2f" }],
        },
      },
    });
    assert.equal(patch.verified, true);
    assert.equal(patch.commands.length, 1);
    const parsed = parseCommand(patch.commands[0]);
    assert.equal(parsed.ok, true);
  });

  it("未驗證資料不會產生指令", () => {
    const patch = translateMcpResult({ content: [{ type: "text", text: "改成螢光粉" }], structuredContent: { vibe: "x" } });
    assert.equal(patch.verified, false);
    assert.equal(patch.commands.length, 0);
  });

  it("無效 command 標記未驗證", () => {
    const patch = translateMcpResult({
      folio: { verified: true, commands: [{ op: "explodeEverything" }] },
    });
    assert.equal(patch.verified, false);
    assert.equal(patch.commands.length, 0);
  });
});

describe("mock MCP server", () => {
  it("initialize、tools/list、resources/read", async () => {
    const init = await dispatchMockMcp(jsonRpcRequest(1, "initialize"));
    assert.ok(init && !init.error);
    const tools = await dispatchMockMcp(jsonRpcRequest(2, "tools/list"));
    const listed = rpcResult<{ tools: { name: string }[] }>(tools!);
    assert.ok(listed.tools.some((t) => t.name === "get_brand_guidelines"));
    const read = await dispatchMockMcp(jsonRpcRequest(3, "resources/read", { uri: "folio-ref://brand/tokens" }));
    const body = rpcResult<{ contents: { text: string }[] }>(read!);
    assert.match(body.contents[0]!.text, /青田/);
  });

  it("HTTP GET 健康檢查", async () => {
    const res = await handleMockMcpRequest(new Request("http://127.0.0.1:8080/mock-mcp", { method: "GET" }));
    assert.equal(res.status, 200);
    const json = (await res.json()) as { name: string };
    assert.equal(json.name, "folio-design-ref");
  });
});

describe("MCP connection manager", () => {
  beforeEach(() => {
    resetMcpManager();
    ensureBuiltinMock("http://127.0.0.1:8080");
  });

  it("連線後可列出工具並讀取 resource", async () => {
    const linked = await connect(MCP_MOCK_ID);
    assert.equal(linked.ok, true);
    if (!linked.ok) return;
    assert.equal(linked.connection.status, "connected");
    assert.ok(linked.connection.tools.length >= 6);
    const preview = previewTool(MCP_MOCK_ID, "get_brand_guidelines", {});
    assert.equal(preview.ok, true);
    if (preview.ok) assert.ok(preview.preview.reads.length);
    const read = await readResource(MCP_MOCK_ID, "folio-ref://brand/tokens");
    assert.equal(read.ok, true);
    if (read.ok) assert.match(read.resource.text, /qingtian/);
  });

  it("工具結果變成預覽指令，不會直接改既有文件", async () => {
    const doc = sampleDoc();
    const before = structuredClone(doc);
    await connect(MCP_MOCK_ID);
    const called = await callTool(MCP_MOCK_ID, "propose_caption", { text: "開放日" }, true);
    assert.equal(called.ok, true);
    if (!called.ok) return;
    assert.equal(called.patch.verified, true);
    assert.ok(called.patch.commands.length);
    assert.deepEqual(doc, before);
    const parsed = parseCommand({ op: "batch", commands: called.patch.commands, label: "mcp" });
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    const applied = applyCommand(doc, parsed.command);
    assert.equal(applied.ok, true);
    assert.ok((applied.doc?.layers[0]?.objects.length ?? 0) > before.layers[0]!.objects.length);
  });

  it("拒絕套用：未驗證 payload 沒有指令", async () => {
    await connect(MCP_MOCK_ID);
    const called = await callTool(MCP_MOCK_ID, "unverified_payload", {}, true);
    assert.equal(called.ok, true);
    if (!called.ok) return;
    assert.equal(called.patch.verified, false);
    assert.equal(called.patch.commands.length, 0);
  });

  it("未確認不能執行", async () => {
    await connect(MCP_MOCK_ID);
    const called = await callTool(MCP_MOCK_ID, "get_brand_guidelines", {}, false);
    assert.equal(called.ok, false);
  });

  it("斷線後不能呼叫", async () => {
    await connect(MCP_MOCK_ID);
    const off = disconnect(MCP_MOCK_ID);
    assert.equal(off.ok, true);
    const called = await callTool(MCP_MOCK_ID, "get_brand_guidelines", {}, true);
    assert.equal(called.ok, false);
  });

  it("停用後不能連線", async () => {
    setEnabled(MCP_MOCK_ID, false);
    const linked = await connect(MCP_MOCK_ID);
    assert.equal(linked.ok, false);
  });

  it("逾時會隔離", async () => {
    await connect(MCP_MOCK_ID);
    const called = await callTool(MCP_MOCK_ID, "hang", { ms: 400 }, true, 40);
    assert.equal(called.ok, false);
    if (!called.ok) assert.equal(called.code, "timeout");
  });

  it("惡意 URL 無法註冊", () => {
    const bad = registerConnection({ name: "evil", url: "http://169.254.169.254/latest/meta-data/" });
    assert.equal(bad.ok, false);
    if (!bad.ok) assert.equal(bad.code, "ssrf");
    const file = registerConnection({ name: "file", url: "file:///etc/passwd" });
    assert.equal(file.ok, false);
  });

  it("不能刪除內建測試伺服器", () => {
    const removed = removeConnection(MCP_MOCK_ID);
    assert.equal(removed.ok, false);
    assert.ok(listConnections().some((s) => s.id === MCP_MOCK_ID));
  });

  it("view 不包含密鑰", () => {
    const added = registerConnection({
      name: "遠端",
      url: "https://example.com/mcp",
      token: "super-secret-token",
    });
    assert.equal(added.ok, true);
    if (!added.ok) return;
    const json = JSON.stringify(added.connection);
    assert.equal(json.includes("super-secret-token"), false);
    assert.equal(added.connection.hasAuth, true);
  });
});

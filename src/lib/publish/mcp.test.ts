import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeLayer, makeRect, makeText, solid } from "../documents/factory.ts";
import type { FolioDoc } from "../documents/types.ts";
import type { Publication } from "./actions.ts";
import { handleMcpRequestAsync, mcpNotFound } from "./mcp.ts";
import { hashWriteToken, expireSession, MCP_UNAUTHORIZED, MCP_NOT_FOUND, JSONRPC_NO_METHOD } from "./mcp-protocol.ts";

function docOf(): FolioDoc {
  const board = { id: "ab1", name: "海報", x: 0, y: 0, width: 800, height: 600, background: "#f3f1ec" };
  return {
    id: "doc1",
    name: "測試稿",
    width: 800,
    height: 600,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [
      makeLayer("vector", "圖層 1", [
        makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618"), artboardId: "ab1" }),
        makeText({ id: "t1", name: "標題", x: 40, y: 140, text: "Hello", width: 200, artboardId: "ab1" }),
      ]),
    ],
    artboards: [board],
    tokens: [{ id: "brand", name: "品牌", kind: "color", value: "#1b3a2f" }],
    createdAt: 1,
    updatedAt: 1,
    openedAt: 1,
  };
}

const WRITE = "folio_write_testsecret000000000000000000000000";

function publication(): Publication {
  return {
    id: "pubtest1",
    name: "測試發布",
    doc: docOf(),
    createdAt: "2026-01-01",
    writeTokenHash: hashWriteToken(WRITE),
    checkpoints: [],
  };
}

async function rpc(
  pub: Publication | null,
  body: unknown,
  headers: Record<string, string> = {},
  persist?: { docs: FolioDoc[]; checkpoints: unknown[] },
) {
  const req = new Request("http://127.0.0.1:8080/mcp/pubtest1", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...headers },
    body: JSON.stringify(body),
  });
  if (!pub) return mcpNotFound(req);
  const bag = persist ?? { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
  return handleMcpRequestAsync(req, pub, {
    effects: {},
    persistDoc: async (doc) => {
      bag.docs.push(doc);
      pub.doc = doc;
      return { ok: true };
    },
    persistCheckpoints: async (cps) => {
      bag.checkpoints.push(cps);
      pub.checkpoints = cps;
      return { ok: true };
    },
  });
}

async function call(pub: Publication, method: string, params: unknown, extra: Record<string, string> = {}, persist?: { docs: FolioDoc[]; checkpoints: unknown[] }) {
  const res = await rpc(pub, { jsonrpc: "2.0", id: 1, method, params }, extra, persist);
  const json = await res.json();
  return { status: res.status, json, headers: res.headers };
}

describe("MCP JSON-RPC server", () => {
  it("initialize negotiates protocol, tools and resources capabilities, and session", async () => {
    const pub = publication();
    const { status, json, headers } = await call(pub, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "folio-test", version: "1.0.0" },
    });
    assert.equal(status, 200);
    assert.equal(json.jsonrpc, "2.0");
    assert.equal(json.id, 1);
    assert.equal(json.result.protocolVersion, "2025-03-26");
    assert.equal(json.result.capabilities.tools.listChanged, false);
    assert.equal(json.result.capabilities.resources.subscribe, false);
    assert.equal(json.result.serverInfo.name, "folio-design-mcp");
    assert.match(json.result.instructions, /唯讀/);
    assert.ok(headers.get("mcp-session-id") || headers.get("Mcp-Session-Id"));
  });

  it("notifications/initialized returns 202 with no body", async () => {
    const pub = publication();
    const res = await rpc(pub, { jsonrpc: "2.0", method: "notifications/initialized" });
    assert.equal(res.status, 202);
    assert.equal(await res.text(), "");
  });

  it("tools/list includes required design tools and is not a fake list", async () => {
    const pub = publication();
    const { json } = await call(pub, "tools/list", {});
    const names = json.result.tools.map((t: { name: string }) => t.name);
    for (const need of [
      "get_document_summary",
      "list_artboards",
      "get_artboard",
      "get_layer_tree",
      "get_selection",
      "create_object",
      "update_object",
      "delete_object",
      "move_objects",
      "align_objects",
      "upsert_token",
      "apply_token",
      "audit_document",
      "import_website",
      "get_website_status",
      "create_version",
      "preview_changes",
      "adapt_artboard",
      "apply_changes",
      "export_artboard",
      "publish_document",
    ]) {
      assert.ok(names.includes(need), `missing ${need}`);
    }
    assert.ok(names.some((n: string) => n.startsWith("render_")));
    const create = json.result.tools.find((t: { name: string }) => t.name === "create_object");
    assert.equal(create.annotations.readOnlyHint, false);
    const summary = json.result.tools.find((t: { name: string }) => t.name === "get_document_summary");
    assert.equal(summary.annotations.readOnlyHint, true);
  });

  it("resources/read returns document JSON", async () => {
    const pub = publication();
    const { json } = await call(pub, "resources/read", { uri: "folio://pub/pubtest1/document" });
    assert.equal(json.result.contents[0].uri, "folio://pub/pubtest1/document");
    const payload = JSON.parse(json.result.contents[0].text);
    assert.equal(payload.name, "測試稿");
    assert.ok(Array.isArray(payload.artboards));
  });

  it("read tool get_document_summary does not persist", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(pub, "tools/call", { name: "get_document_summary", arguments: {} }, {}, persist);
    assert.equal(json.result.isError, false);
    assert.match(json.result.content[0].text, /測試發布|測試稿|畫板/);
    assert.equal(persist.docs.length, 0);
    assert.ok(json.result.structuredContent.embed.includes("/embed/pubtest1"));
  });

  it("write preview does not persist without dryRun false", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(
      pub,
      "tools/call",
      {
        name: "create_object",
        arguments: { type: "rect", x: 10, y: 10, width: 40, height: 40, name: "預覽塊" },
      },
      {},
      persist,
    );
    assert.equal(json.error, undefined);
    assert.equal(json.result.structuredContent.dryRun, true);
    assert.equal(json.result.structuredContent.persisted, false);
    assert.equal(persist.docs.length, 0);
    assert.match(json.result.content[0].text, /預覽|尚未寫入/);
  });

  it("write confirm without token is unauthorized", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(
      pub,
      "tools/call",
      {
        name: "create_object",
        arguments: { type: "rect", x: 10, y: 10, width: 40, height: 40, dryRun: false },
      },
      {},
      persist,
    );
    assert.equal(json.error.code, MCP_UNAUTHORIZED);
    assert.equal(persist.docs.length, 0);
  });

  it("write confirm with token persists through command layer", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(
      pub,
      "tools/call",
      {
        name: "create_object",
        arguments: { type: "rect", x: 12, y: 12, width: 50, height: 50, name: "實寫", dryRun: false },
      },
      { authorization: `Bearer ${WRITE}` },
      persist,
    );
    assert.equal(json.error, undefined);
    assert.equal(json.result.structuredContent.persisted, true);
    assert.equal(persist.docs.length, 1);
    assert.ok(persist.docs[0]!.layers[0]!.objects.some((o) => o.name === "實寫"));
  });

  it("destructive delete requires confirm", async () => {
    const pub = publication();
    const { json } = await call(pub, "tools/call", {
      name: "delete_object",
      arguments: { ids: ["r1"], dryRun: false, capabilityToken: WRITE },
    });
    assert.equal(json.error.code, -32007);
    assert.match(json.error.message, /confirm/);
  });

  it("invalid method is JSON-RPC method not found", async () => {
    const pub = publication();
    const { json } = await call(pub, "nope/now", {});
    assert.equal(json.error.code, JSONRPC_NO_METHOD);
  });

  it("invalid JSON is parse error", async () => {
    const pub = publication();
    const res = await handleMcpRequestAsync(
      new Request("http://127.0.0.1:8080/mcp/pubtest1", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: "{not-json",
      }),
      pub,
    );
    const json = await res.json();
    assert.equal(res.status, 400);
    assert.equal(json.error.code, -32700);
  });

  it("missing document does not leak internals", async () => {
    const res = await rpc(null, { jsonrpc: "2.0", id: 7, method: "initialize", params: {} });
    const json = await res.json();
    assert.equal(res.status, 404);
    assert.equal(json.error.code, MCP_NOT_FOUND);
    assert.match(json.error.message, /未發布/);
    assert.equal(JSON.stringify(json).includes("DATABASE"), false);
    assert.equal(JSON.stringify(json).includes("/workspace"), false);
  });

  it("apply_changes preview then confirm", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const preview = await call(pub, "tools/call", {
      name: "preview_changes",
      arguments: {
        title: "上移",
        commands: [{ op: "moveObjects", ids: ["r1"], dx: 8, dy: 0 }],
      },
    });
    assert.equal(preview.json.result.structuredContent.dryRun, true);
    const confirm = await call(
      pub,
      "tools/call",
      {
        name: "apply_changes",
        arguments: {
          commands: [{ op: "moveObjects", ids: ["r1"], dx: 8, dy: 0 }],
          confirm: true,
          dryRun: false,
        },
      },
      { authorization: `Bearer ${WRITE}` },
      persist,
    );
    assert.equal(confirm.json.result.structuredContent.persisted, true);
    assert.equal(persist.docs.length, 1);
  });

  it("GET without SSE is 405, not a fake REST catalog", async () => {
    const pub = publication();
    const res = await handleMcpRequestAsync(new Request("http://127.0.0.1:8080/mcp/pubtest1", { method: "GET" }), pub);
    assert.equal(res.status, 405);
  });

  it("invalid origin is rejected", async () => {
    const pub = publication();
    const res = await handleMcpRequestAsync(
      new Request("http://127.0.0.1:8080/mcp/pubtest1", {
        method: "POST",
        headers: { origin: "file://", "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      pub,
    );
    assert.equal(res.status, 403);
  });

  it("ping returns empty JSON-RPC result", async () => {
    const pub = publication();
    const { json } = await call(pub, "ping", {});
    assert.equal(json.error, undefined);
    assert.deepEqual(json.result, {});
  });

  it("resources/list covers document, artboards, layers, tokens, sources, versions", async () => {
    const pub = publication();
    const { json } = await call(pub, "resources/list", {});
    const uris: string[] = json.result.resources.map((r: { uri: string }) => r.uri);
    for (const need of ["document", "artboards", "layers", "tokens", "sources", "versions"]) {
      assert.ok(uris.some((u) => u.endsWith(`/${need}`)), `missing resource ${need}`);
    }
  });

  it("apply_command cannot publish a new document or leak a write token", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(
      pub,
      "tools/call",
      { name: "apply_command", arguments: { op: "publish", name: "偷發", confirm: true, dryRun: true } },
      {},
      persist,
    );
    assert.equal(json.error.code, -32007);
    assert.equal(JSON.stringify(json).includes("writeToken"), false);
    assert.equal(JSON.stringify(json).includes(WRITE), false);
    assert.equal(persist.docs.length, 0);
  });

  it("write confirm accepts capabilityToken in tool arguments", async () => {
    const pub = publication();
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
    const { json } = await call(
      pub,
      "tools/call",
      {
        name: "create_object",
        arguments: {
          type: "rect",
          x: 4,
          y: 4,
          width: 20,
          height: 20,
          name: "token寫入",
          dryRun: false,
          capabilityToken: WRITE,
        },
      },
      {},
      persist,
    );
    assert.equal(json.error, undefined);
    assert.equal(json.result.structuredContent.persisted, true);
    assert.equal(json.result.structuredContent.requestId, 1);
    assert.equal(persist.docs.length, 1);
  });

  it("unknown session is HTTP 404", async () => {
    const pub = publication();
    const res = await rpc(pub, { jsonrpc: "2.0", id: 3, method: "ping" }, { "mcp-session-id": "no-such-session" });
    const json = await res.json();
    assert.equal(res.status, 404);
    assert.equal(json.error.code, MCP_NOT_FOUND);
  });

  it("read responses never leak write token, hash, or internal paths", async () => {
    const pub = publication();
    const init = await call(pub, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "folio-test", version: "1.0.0" },
    });
    const tools = await call(pub, "tools/list", {});
    const resource = await call(pub, "resources/read", { uri: "folio://pub/pubtest1/document" });
    const summary = await call(pub, "tools/call", { name: "get_document_summary", arguments: {} });
    for (const json of [init.json, tools.json, resource.json, summary.json]) {
      const s = JSON.stringify(json);
      assert.equal(s.includes("writeTokenHash"), false);
      assert.equal(s.includes("folio_write_testsecret"), false);
      assert.equal(s.includes("/workspace"), false);
      assert.equal(s.includes("DATABASE"), false);
    }
  });

  it("GET with SSE accept opens an event stream, not a REST catalog", async () => {
    const pub = publication();
    const res = await handleMcpRequestAsync(
      new Request("http://127.0.0.1:8080/mcp/pubtest1", {
        method: "GET",
        headers: { accept: "text/event-stream" },
      }),
      pub,
    );
    assert.equal(res.status, 200);
    assert.match(res.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.match(await res.text(), /connected/);
  });

  it("expired session is 404, not a silent reuse", async () => {
    const pub = publication();
    const init = await call(pub, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "folio-test", version: "1.0.0" },
    });
    const sid = init.headers.get("mcp-session-id") || init.headers.get("Mcp-Session-Id");
    assert.ok(sid);
    assert.equal(expireSession(sid!), true);
    const stale = await rpc(pub, { jsonrpc: "2.0", id: 9, method: "ping" }, { "mcp-session-id": sid! });
    const json = await stale.json();
    assert.equal(stale.status, 404);
    assert.equal(json.error.code, MCP_NOT_FOUND);
  });
});

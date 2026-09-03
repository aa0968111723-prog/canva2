import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "../commands/apply.ts";
import { inspectDoc } from "../commands/inspect.ts";
import { parseCommand } from "../commands/parse.ts";
import { runCommand } from "../commands/run.ts";
import { findObject } from "../commands/walk.ts";
import { createDoc, makeRect, makeText, solid } from "../documents/factory.ts";
import type { FolioDoc, GroupObj, TextObj } from "../documents/types.ts";
import { alignDeltas } from "../editor/arrange.ts";
import { artboardToSvg } from "../editor/svg.ts";
import { useEditor } from "../editor/store.ts";
import { runSelftest } from "../health.ts";
import { handleMcpRequestAsync } from "../publish/mcp.ts";
import { expireSession, hashWriteToken, MCP_DENIED, MCP_NOT_FOUND, MCP_UNAUTHORIZED, withTimeout } from "../publish/mcp-protocol.ts";
import type { Publication } from "../publish/actions.ts";
import { createBridgeGuest } from "../site/bridge/guest.ts";
import { createBridgeHost, type BridgeTransport } from "../site/bridge/host.ts";
import { classifyFrameHeaders } from "../site/frame.ts";
import { demoCapabilityGrant, grantIsFresh, isDemoCapabilityToken, DEMO_CAPABILITY_TOKEN } from "../site/sdk/capability.ts";
import { publicHttpUrl } from "../site/url.ts";
import { hostIsBlocked } from "../mcp/url.ts";

const PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const WRITE = "folio_write_testsecret000000000000000000000000";

function emptyDoc(name = "交付稿"): FolioDoc {
  return createDoc({ name, width: 800, height: 600, dpi: 72, unit: "px" });
}

function pair() {
  const toSite: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const toEditor: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const origin = "http://127.0.0.1:8080";
  const editorTransport: BridgeTransport = {
    post: (data) => {
      for (const h of [...toSite]) h({ data, origin });
    },
    subscribe: (h) => {
      toEditor.push(h);
      return () => {
        const i = toEditor.indexOf(h);
        if (i >= 0) toEditor.splice(i, 1);
      };
    },
  };
  const siteTransport: BridgeTransport = {
    post: (data) => {
      for (const h of [...toEditor]) h({ data, origin });
    },
    subscribe: (h) => {
      toSite.push(h);
      return () => {
        const i = toSite.indexOf(h);
        if (i >= 0) toSite.splice(i, 1);
      };
    },
  };
  return { editorTransport, siteTransport, origin };
}

async function mcp(pub: Publication, method: string, params: unknown, extra: Record<string, string> = {}, persist?: { docs: FolioDoc[]; checkpoints: unknown[] }) {
  const bag = persist ?? { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };
  const req = new Request("http://127.0.0.1:8080/mcp/gold1", {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json", ...extra },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
  const res = await handleMcpRequestAsync(req, pub, {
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
  return { status: res.status, json: await res.json(), headers: res.headers, bag };
}

describe("selftest", () => {
  it("in-process checks all pass", () => {
    const result = runSelftest();
    assert.equal(result.ok, true, result.checks.filter((c) => !c.ok).map((c) => `${c.id}:${c.detail}`).join("; "));
  });
});

describe("Golden Path", () => {
  it("new doc → boards → objects → tokens → undo → site modes → bridge → MCP → publish → export", async () => {
    let doc = emptyDoc();
    assert.equal(inspectDoc(doc).objects.length, 0);

    const poster = applyCommand(doc, { op: "createArtboard", name: "海報", width: 1080, height: 1350 });
    assert.equal(poster.ok, true);
    doc = poster.doc!;
    const card = applyCommand(doc, { op: "createArtboard", name: "名片", width: 390, height: 844 });
    assert.equal(card.ok, true);
    doc = card.doc!;
    assert.ok((doc.artboards?.length ?? 0) >= 3);

    const boardId = doc.artboards!.find((a) => a.name.startsWith("海報"))!.id;
    const text = applyCommand(doc, {
      op: "addObject",
      artboardId: boardId,
      object: makeText({ id: "title", name: "標題", x: 40, y: 40, text: "青田市集", width: 400, fontSize: 48 }),
    });
    const shape = applyCommand(text.doc!, {
      op: "addObject",
      artboardId: boardId,
      object: makeRect({ id: "block", name: "色塊", x: 40, y: 120, width: 120, height: 80, fill: solid("#161618") }),
    });
    const extra = applyCommand(shape.doc!, {
      op: "addObject",
      artboardId: boardId,
      object: makeRect({ id: "chip", name: "標籤", x: 180, y: 120, width: 80, height: 32, fill: solid("#c5ccd6") }),
    });
    doc = extra.doc!;

    const component = applyCommand(doc, { op: "createComponent", ids: ["chip"], name: "標籤元件" });
    assert.equal(component.ok, true);
    doc = component.doc!;
    const inst = doc.layers[0]!.objects.find((o) => o.type === "group") as GroupObj | undefined;
    assert.ok(inst?.componentId);

    const photo = applyCommand(doc, {
      op: "importSite",
      url: "http://127.0.0.1:8080/mock-site",
      mode: "snapshot",
      title: "產品圖",
      snapshotImage: PNG,
      reconstruct: false,
    });
    assert.equal(photo.ok, true);
    doc = photo.doc!;
    assert.ok(doc.layers.some((l) => l.kind === "pixel"), "圖片以 pixel layer / Snapshot 存在，沒有獨立 image 物件型別");

    const aligned = alignDeltas(
      [findObject(doc, "title")!.obj, findObject(doc, "block")!.obj],
      "left",
    );
    for (const [id, d] of aligned) {
      if (d.x || d.y) {
        const moved = applyCommand(doc, { op: "moveObjects", ids: [id], dx: d.x, dy: d.y });
        assert.equal(moved.ok, true);
        doc = moved.doc!;
      }
    }

    const ensured = applyCommand(doc, { op: "ensureSystem" });
    doc = ensured.doc!;
    const ink = doc.tokens?.find((t) => t.kind === "color");
    assert.ok(ink);
    const tokened = applyCommand(doc, { op: "applyToken", ids: ["block"], tokenId: ink!.id, target: "fill" });
    assert.equal(tokened.ok, true);
    doc = tokened.doc!;

    const beforeUndo = findObject(doc, "block")!.obj.x;
    useEditor.setState({
      doc,
      status: "ready",
      selectedIds: ["block"],
      past: [],
      future: [],
      commandLog: [],
      lastCommand: null,
      proposal: null,
      proposalDoc: null,
      proposalPreview: false,
    });
    const nudged = useEditor.getState().dispatch({ op: "moveObjects", ids: ["block"], dx: 24, dy: 0 }, "shortcut");
    assert.equal(nudged.ok, true);
    assert.equal(findObject(useEditor.getState().doc!, "block")!.obj.x, beforeUndo + 24);
    useEditor.getState().undo();
    assert.equal(findObject(useEditor.getState().doc!, "block")!.obj.x, beforeUndo);
    useEditor.getState().redo();
    assert.equal(findObject(useEditor.getState().doc!, "block")!.obj.x, beforeUndo + 24);
    useEditor.getState().undo();
    doc = useEditor.getState().doc!;
    assert.equal(findObject(doc, "block")!.obj.x, beforeUndo);

    const live = applyCommand(doc, {
      op: "importSite",
      url: "http://127.0.0.1:8080/mock-site",
      mode: "live",
      title: "青田 Live",
      reconstruct: false,
      frameStatus: { state: "ok", reason: "可嵌入", probedAt: 1 },
    });
    assert.equal(live.ok, true);
    doc = live.doc!;
    const liveSrc = doc.sources!.find((s) => s.mode === "live")!;
    const snap = applyCommand(doc, {
      op: "updateSite",
      sourceId: liveSrc.id,
      patch: { mode: "snapshot", snapshotImage: PNG, notes: "標註：頂欄對比不足" },
    });
    assert.equal(snap.ok, true);
    doc = snap.doc!;
    assert.equal(doc.sources!.find((s) => s.id === liveSrc.id)?.mode, "snapshot");
    assert.ok(doc.layers.some((l) => l.kind === "pixel"));

    const coop = applyCommand(doc, {
      op: "importSite",
      url: "http://127.0.0.1:8080/mock-site",
      mode: "cooperative",
      title: "青田 Cooperative",
      reconstruct: false,
    });
    assert.equal(coop.ok, true);
    doc = coop.doc!;
    const coopSrc = doc.sources!.find((s) => s.mode === "cooperative")!;
    assert.equal(coopSrc.coopStatus, "waiting");
    const coopBoard = doc.artboards!.find((a) => a.sourceId === coopSrc.id)!;
    const bound = applyCommand(doc, {
      op: "addObject",
      artboardId: coopBoard.id,
      object: makeText({ id: "hero-text", name: "hero", x: coopBoard.x + 24, y: coopBoard.y + 24, text: "青田市集", width: 280, bindKey: "hero" }),
    });
    assert.equal(bound.ok, true);
    doc = bound.doc!;

    const { editorTransport, siteTransport, origin } = pair();
    const guest = createBridgeGuest({
      siteOrigin: origin,
      allowOrigins: [origin],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "青田市集", themeColor: "#1b3a2f" }),
        getNodes: () => [{ id: "hero", name: "頂欄", role: "text" }],
        getTokens: () => [{ name: "brand", value: "#1b3a2f", kind: "color" }],
        onPreview: () => ({ status: "preview" }),
        onConfirm: () => ({ status: "acknowledged" }),
      },
    });
    guest.allow();
    const host = createBridgeHost({
      sourceId: coopSrc.id,
      editorOrigin: origin,
      targetOrigin: origin,
      allowOrigins: [origin],
      transport: editorTransport,
      getDoc: () => ({ doc, source: doc.sources!.find((s) => s.id === coopSrc.id)! }),
      hooks: {
        onCommands: (commands) => {
          for (const c of commands) {
            const r = applyCommand(doc, c);
            if (r.doc) doc = r.doc;
          }
        },
      },
    });
    host.hello();
    assert.equal(host.status(), "ready");
    const preview = host.preview("updateText", { nodeId: "hero", text: "開放日" });
    assert.equal("id" in preview, true);
    if (!("id" in preview)) return;
    host.confirm(preview.id);
    const hero = findObject(doc, "hero-text")!.obj as TextObj;
    assert.equal(hero.text, "開放日");
    const colorPreview = host.preview("updateToken", { name: "brand", value: "#5c3d2e", kind: "color" });
    if ("id" in colorPreview) host.confirm(colorPreview.id);
    assert.ok(doc.tokens?.some((t) => t.value === "#5c3d2e"));
    host.dispose();
    guest.dispose();

    const pub: Publication = {
      id: "gold1",
      name: doc.name,
      doc,
      createdAt: "2026-01-01",
      writeTokenHash: hashWriteToken(WRITE),
      checkpoints: [],
    };
    const persist = { docs: [] as FolioDoc[], checkpoints: [] as unknown[] };

    const summary = await mcp(pub, "tools/call", { name: "get_document_summary", arguments: {} }, {}, persist);
    assert.equal(summary.json.result.isError, false);
    assert.match(summary.json.result.content[0].text, /畫板/);
    assert.equal(persist.docs.length, 0);

    const boards = await mcp(pub, "tools/call", { name: "list_artboards", arguments: {} }, {}, persist);
    assert.ok(boards.json.result.structuredContent.artboards.length >= 3);

    const version = await mcp(
      pub,
      "tools/call",
      { name: "create_version", arguments: { summary: "交付 checkpoint", dryRun: false } },
      { authorization: `Bearer ${WRITE}` },
      persist,
    );
    assert.equal(version.json.result.structuredContent.persisted, true);
    assert.ok((pub.checkpoints?.length ?? 0) >= 1);

    const previewWrite = await mcp(
      pub,
      "tools/call",
      {
        name: "preview_changes",
        arguments: {
          title: "上移色塊",
          commands: [{ op: "moveObjects", ids: ["block"], dx: 0, dy: -8 }],
        },
      },
      {},
      persist,
    );
    assert.equal(previewWrite.json.result.structuredContent.dryRun, true);

    const denied = await mcp(
      pub,
      "tools/call",
      {
        name: "apply_changes",
        arguments: { commands: [{ op: "moveObjects", ids: ["block"], dx: 0, dy: -8 }], confirm: true, dryRun: false },
      },
      {},
      persist,
    );
    assert.equal(denied.json.error.code, MCP_UNAUTHORIZED);

    const confirmedWrite = await mcp(
      pub,
      "tools/call",
      {
        name: "apply_changes",
        arguments: {
          commands: [{ op: "moveObjects", ids: ["block"], dx: 0, dy: -8 }],
          confirm: true,
          dryRun: false,
          capabilityToken: WRITE,
        },
      },
      {},
      persist,
    );
    assert.equal(confirmedWrite.json.result.structuredContent.persisted, true);

    const publishViaApply = await mcp(
      pub,
      "tools/call",
      {
        name: "apply_command",
        arguments: { op: "publish", name: "偷發", confirm: true, dryRun: true },
      },
      {},
      persist,
    );
    assert.equal(publishViaApply.json.error.code, MCP_DENIED);
    assert.equal(JSON.stringify(publishViaApply.json).includes(WRITE), false);
    assert.equal(JSON.stringify(publishViaApply.json).includes("writeToken"), false);

    const published = await runCommand(pub.doc, { op: "publish", name: "交付稿" }, {}, {
      publish: async (name, next) => ({ id: "pub-gold", name, writeToken: WRITE, doc: next }),
    });
    assert.equal(published.ok, true);
    assert.equal(published.result?.id, "pub-gold");
    assert.equal(JSON.stringify(published).includes("writeTokenHash"), false);

    const svg = artboardToSvg(pub.doc, boardId);
    assert.match(svg, /<svg/);
    assert.match(svg, /青田|開放日|標題/);
    assert.match(svg, /xmlns="http:\/\/www.w3.org\/2000\/svg"/);
  });

  it("empty doc, long text, huge image, iframe block, offline, error origin, expired session, expired grant", async () => {
    const empty = emptyDoc("空");
    const inspect = inspectDoc(empty);
    assert.equal(inspect.objects.length, 0);
    const svg = artboardToSvg(empty, empty.artboards![0]!.id);
    assert.match(svg, /<svg/);

    const long = parseCommand({ op: "updateText", id: "missing", text: "字".repeat(20_001) });
    assert.equal(long.ok, false);

    const huge = parseCommand({
      op: "importSite",
      url: "https://example.com",
      mode: "snapshot",
      snapshotImage: `data:image/png;base64,${"A".repeat(1_200_001)}`,
    });
    assert.equal(huge.ok, false);

    const xfo = classifyFrameHeaders({
      xFrameOptions: "DENY",
      embedderOrigin: "http://127.0.0.1:8080",
      targetOrigin: "https://example.com",
    });
    assert.equal(xfo.state, "xfo");
    const offline = classifyFrameHeaders({ offline: true });
    assert.equal(offline.state, "offline");

    assert.equal(publicHttpUrl("http://2852039166/").ok, false);
    assert.equal(publicHttpUrl("http://metadata.google.internal/").ok, false);

    const pub: Publication = {
      id: "gold1",
      name: "空",
      doc: empty,
      createdAt: "2026-01-01",
      writeTokenHash: hashWriteToken(WRITE),
      checkpoints: [],
    };
    const init = await mcp(pub, "initialize", {
      protocolVersion: "2025-03-26",
      capabilities: {},
      clientInfo: { name: "folio-test", version: "1.0.0" },
    });
    const sid = init.headers.get("mcp-session-id") || init.headers.get("Mcp-Session-Id");
    assert.ok(sid);
    assert.equal(expireSession(sid!), true);
    const stale = await mcp(pub, "ping", {}, { "mcp-session-id": sid! });
    assert.equal(stale.status, 404);
    assert.equal(stale.json.error.code, MCP_NOT_FOUND);

    const fileOrigin = await handleMcpRequestAsync(
      new Request("http://127.0.0.1:8080/mcp/gold1", {
        method: "POST",
        headers: { origin: "file://", "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      }),
      pub,
    );
    assert.equal(fileOrigin.status, 403);

    const missing = await import("../publish/mcp.ts").then((m) =>
      m.mcpNotFound(
        new Request("http://127.0.0.1:8080/mcp/missing", {
          method: "POST",
          headers: { "content-type": "application/json" },
        }),
      ),
    );
    const nf = await missing.json();
    assert.equal(missing.status, 404);
    assert.equal(JSON.stringify(nf).includes("/workspace"), false);

    const missingFile = await import("../publish/mcp.ts").then((m) =>
      m.mcpNotFound(
        new Request("http://127.0.0.1:8080/mcp/missing", {
          method: "POST",
          headers: { origin: "file://", "content-type": "application/json" },
        }),
      ),
    );
    assert.equal(missingFile.status, 403);

    const expired = demoCapabilityGrant("demo", -5);
    assert.equal(grantIsFresh(expired), false);
    assert.equal(grantIsFresh(demoCapabilityGrant("demo")), true);
    assert.equal(isDemoCapabilityToken(DEMO_CAPABILITY_TOKEN), true);
    assert.equal(isDemoCapabilityToken("folio_cap_demo_hack"), false);
    assert.equal(hostIsBlocked("fd.io"), false);
    assert.equal(hostIsBlocked("fcbarcelona.com"), false);
    assert.equal(hostIsBlocked("fd00::1"), true);

    await assert.rejects(
      () =>
        withTimeout(
          new Promise((resolve) => {
            setTimeout(resolve, 80);
          }),
          20,
          1,
        ),
      /逾時/,
    );
  });
});

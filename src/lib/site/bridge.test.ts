import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "../commands/apply.ts";
import { makeLayer, makeRect, makeText, solid } from "../documents/factory.ts";
import type { ExternalSource, FolioDoc, VecObj } from "../documents/types.ts";
import {
  DESIGN_BRIDGE_CHANNEL,
  DESIGN_BRIDGE_VERSION,
  GROK_PREVIEW_CHANNEL,
  MAX_ENVELOPE_BYTES,
} from "./bridge/protocol.ts";
import { buildEnvelope, isGrokPreviewMessage, negotiateCapabilities, parseEnvelope } from "./bridge/envelope.ts";
import { originAllowed, parseAllowlist } from "./bridge/origin.ts";
import { translateSiteChange } from "./bridge/translate.ts";
import { createBridgeGuest } from "./bridge/guest.ts";
import { createBridgeHost, type BridgeTransport } from "./bridge/host.ts";
import { nextPhase } from "./bridge/session.ts";

const EDITOR = "http://127.0.0.1:8080";
const SITE = "http://127.0.0.1:8080";
const EVIL = "https://evil.example";

function pair(editorOrigin = EDITOR, siteOrigin = SITE) {
  const toSite: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const toEditor: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const editorTransport: BridgeTransport = {
    post: (data) => {
      for (const h of [...toSite]) h({ data, origin: editorOrigin });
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
      for (const h of [...toEditor]) h({ data, origin: siteOrigin });
    },
    subscribe: (h) => {
      toSite.push(h);
      return () => {
        const i = toSite.indexOf(h);
        if (i >= 0) toSite.splice(i, 1);
      };
    },
  };
  return { editorTransport, siteTransport };
}

function sourceOf(): ExternalSource {
  return {
    id: "src1",
    kind: "website",
    mode: "cooperative",
    name: "青田",
    origin: SITE,
    url: "/mock-site",
    viewport: "phone",
    width: 390,
    height: 844,
    background: "#f3f1ec",
    zoom: 1,
    interactive: true,
    notes: "",
    coopStatus: "waiting",
    createdAt: 1,
    updatedAt: 1,
  };
}

function docOf(objects: VecObj[] = []): FolioDoc {
  const board = { id: "ab1", name: "海報", x: 0, y: 0, width: 390, height: 844, background: "#f3f1ec", sourceId: "src1" };
  const placed = objects.map((o) => ({ ...o, artboardId: o.artboardId ?? "ab1" }));
  return {
    id: "doc1",
    name: "測試稿",
    width: 390,
    height: 844,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [makeLayer("vector", "圖層 1", placed.length ? placed : [makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618") })])],
    artboards: [board],
    sources: [sourceOf()],
    createdAt: 1,
    updatedAt: 1,
    openedAt: 1,
  };
}

function envelope(over: Record<string, unknown> = {}) {
  return {
    channel: DESIGN_BRIDGE_CHANNEL,
    version: DESIGN_BRIDGE_VERSION,
    requestId: "req-1",
    source: "site",
    origin: SITE,
    timestamp: 1,
    type: "helloAck",
    payload: {
      granted: ["metadata", "nodes"],
      metadata: { title: "青田市集" },
    },
    ...over,
  };
}

describe("Design Embed Bridge envelope", () => {
  const ctx = { allowOrigins: [SITE], handshakeComplete: true, granted: ["metadata", "nodes", "preview", "updateText"] };

  it("parses a valid helloAck", () => {
    const r = parseEnvelope(envelope(), { ...ctx, handshakeComplete: false });
    assert.equal(r.ok, true);
  });

  it("ignores the Grok preview bridge channel", () => {
    const grok = { channel: GROK_PREVIEW_CHANNEL, version: 1, type: "hello" };
    assert.equal(isGrokPreviewMessage(grok), true);
    const r = parseEnvelope(grok, ctx);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "wrong_channel");
  });

  it("rejects unknown origin", () => {
    const r = parseEnvelope(envelope({ origin: EVIL }), ctx);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "unknown_origin");
  });

  it("rejects wrong version", () => {
    const r = parseEnvelope(envelope({ version: 99 }), { ...ctx, handshakeComplete: false });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "wrong_version");
  });

  it("rejects unknown type", () => {
    const r = parseEnvelope(envelope({ type: "explode" }), ctx);
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "unknown_type");
  });

  it("rejects oversized payload", () => {
    const huge = envelope({ payload: { granted: ["metadata"], metadata: { title: "x".repeat(MAX_ENVELOPE_BYTES) } } });
    const r = parseEnvelope(huge, { ...ctx, handshakeComplete: false });
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "oversized");
  });

  it("rejects invalid patch schema", () => {
    const r = parseEnvelope(
      envelope({
        type: "preview",
        capability: "preview",
        payload: { changeId: "c1", capability: "updateText", phase: "preview", patch: { nodeId: "hero" } },
      }),
      { ...ctx, granted: ["preview", "updateText"] },
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "invalid_patch");
  });

  it("rejects operations before handshake", () => {
    const r = parseEnvelope(
      envelope({
        type: "request",
        capability: "metadata",
        payload: {},
      }),
      { allowOrigins: [SITE], handshakeComplete: false, granted: [] },
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "no_handshake");
  });

  it("rejects capabilities that were not granted", () => {
    const r = parseEnvelope(
      envelope({ type: "request", capability: "updateText", payload: { nodeId: "hero", text: "x" } }),
      { allowOrigins: [SITE], handshakeComplete: true, granted: ["metadata"] },
    );
    assert.equal(r.ok, false);
    if (!r.ok) assert.equal(r.code, "capability_denied");
  });
});

describe("origin allowlist", () => {
  it("never allows wildcard or null", () => {
    assert.equal(originAllowed("*", ["*"]), false);
    assert.equal(originAllowed("null", [SITE]), false);
    assert.deepEqual(parseAllowlist(["*", "null", SITE, SITE]), [SITE]);
  });
});

describe("capability negotiation", () => {
  it("intersects requested and offered", () => {
    assert.deepEqual(negotiateCapabilities(["metadata", "updateText", "hack"], ["metadata", "nodes"]), ["metadata"]);
  });
});

describe("change phases", () => {
  it("preview → confirm → acknowledged, and rejected from preview", () => {
    assert.equal(nextPhase("preview", "confirm").ok && nextPhase("preview", "confirm").ok ? (nextPhase("preview", "confirm") as { phase: string }).phase : "", "confirm");
    const ack = nextPhase("confirm", "acknowledged");
    assert.equal(ack.ok, true);
    if (ack.ok) assert.equal(ack.phase, "acknowledged");
    const rej = nextPhase("preview", "rejected");
    assert.equal(rej.ok, true);
    if (rej.ok) assert.equal(rej.phase, "rejected");
    const bad = nextPhase("acknowledged", "confirm");
    assert.equal(bad.ok, false);
  });
});

describe("translateSiteChange", () => {
  it("maps text/color/token/size/spacing to command layer ops", () => {
    const text = makeText({ id: "t1", name: "hero", text: "青田", bindKey: "hero", x: 24, y: 24, width: 200 });
    const doc = docOf([text]);
    const src = doc.sources![0]!;
    const textCmd = translateSiteChange(doc, src, "updateText", { nodeId: "hero", text: "新標題" });
    assert.equal(textCmd[0]?.op, "updateText");
    const colorCmd = translateSiteChange(doc, src, "updateColor", { token: "brand", color: "#112233" });
    assert.equal(colorCmd[0]?.op, "updateToken");
    const tokenCmd = translateSiteChange(doc, src, "updateToken", { name: "brand", value: "#445566", kind: "color" });
    assert.equal(tokenCmd[0]?.op, "updateToken");
    const sizeCmd = translateSiteChange(doc, src, "updateSize", { width: 1280, height: 800 });
    assert.equal(sizeCmd[0]?.op, "updateSite");
    const spaceCmd = translateSiteChange(doc, src, "updateSpacing", { nodeId: "hero", padding: 24 });
    assert.equal(spaceCmd[0]?.op, "updateToken");
    if (spaceCmd[0]?.op === "updateToken") assert.equal(spaceCmd[0].token.kind, "spacing");
  });

  it("does not mutate the document until applyCommand", () => {
    const doc = docOf();
    const cmds = translateSiteChange(doc, doc.sources![0]!, "updateToken", { name: "brand", value: "#000000", kind: "color" });
    assert.equal(doc.tokens, undefined);
    const applied = applyCommand(doc, cmds[0]!);
    assert.equal(applied.ok, true);
    assert.ok(applied.doc?.tokens?.some((t) => t.value === "#000000"));
  });
});

describe("host ↔ guest handshake", () => {
  it("handshakes, selects, previews, confirms, acknowledges", () => {
    const { editorTransport, siteTransport } = pair();
    let doc = docOf([makeText({ id: "t1", name: "hero", text: "青田", bindKey: "hero", x: 8, y: 8, width: 200 })]);
    const events: string[] = [];
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "青田市集", themeColor: "#1b3a2f" }),
        getNodes: () => [{ id: "hero", name: "頂欄", role: "header" }],
        getTokens: () => [{ name: "brand", value: "#1b3a2f", kind: "color" }],
        onPreview: () => ({ status: "preview" }),
        onConfirm: () => ({ status: "acknowledged" }),
      },
    });
    guest.allow();
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc, source: doc.sources![0]! }),
      hooks: {
        onStatus: (s) => events.push(s),
        onReady: (info) => events.push(`ready:${info.granted.includes("updateText")}`),
        onCommands: (commands, change) => {
          events.push(`ack:${change.phase}`);
          for (const c of commands) {
            const r = applyCommand(doc, c);
            if (r.doc) doc = r.doc;
          }
        },
      },
    });
    host.hello();
    assert.equal(host.status(), "ready");
    assert.ok(host.granted().includes("updateText"));
    guest.select({ id: "hero", name: "頂欄" });
    const preview = host.preview("updateText", { nodeId: "hero", text: "新標題" });
    assert.equal("id" in preview, true);
    if (!("id" in preview)) return;
    assert.equal(preview.phase, "preview");
    host.confirm(preview.id);
    assert.equal(doc.layers[0]!.objects.find((o) => o.id === "t1") && (doc.layers[0]!.objects.find((o) => o.id === "t1") as { text?: string }).text, "新標題");
    events.push("done");
    host.dispose();
    guest.dispose();
  });

  it("rejects a handshake from an origin that is not allowlisted", () => {
    const { editorTransport, siteTransport } = pair(EVIL, SITE);
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "x" }),
        getNodes: () => [],
        getTokens: () => [],
      },
    });
    guest.allow();
    let denied = "";
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EVIL,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc: docOf(), source: sourceOf() }),
      hooks: { onDenied: (r) => (denied = r), onStatus: () => {} },
    });
    host.hello();
    assert.equal(host.status() === "ready", false);
    assert.equal(denied === "" || host.status() !== "ready", true);
    host.dispose();
    guest.dispose();
  });

  it("guest can deny and report errors", () => {
    const { editorTransport, siteTransport } = pair();
    const errors: string[] = [];
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "x" }),
        getNodes: () => [],
        getTokens: () => [],
      },
    });
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc: docOf(), source: sourceOf() }),
      hooks: {
        onDenied: (r) => errors.push(r),
        onError: (_c, m) => errors.push(m),
      },
    });
    guest.deny("拒絕協作");
    host.hello();
    assert.ok(errors.some((e) => e.includes("拒絕")));
    guest.allow();
    host.hello();
    guest.reportError("site_error", "場次資料暫時無法讀取");
    assert.ok(errors.some((e) => e.includes("場次")));
    host.dispose();
    guest.dispose();
  });

  it("disconnect then hello reconnects", () => {
    const { editorTransport, siteTransport } = pair();
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "青田" }),
        getNodes: () => [{ id: "hero", name: "頂欄" }],
        getTokens: () => [],
      },
    });
    guest.allow();
    const statuses: string[] = [];
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc: docOf(), source: sourceOf() }),
      hooks: { onStatus: (s) => statuses.push(s) },
    });
    host.hello();
    assert.equal(host.status(), "ready");
    host.disconnect("test");
    assert.equal(host.status(), "disconnected");
    guest.allow();
    host.hello();
    assert.equal(host.status(), "ready");
    host.dispose();
    guest.dispose();
  });

  it("preview can be rejected and is not applied", () => {
    const { editorTransport, siteTransport } = pair();
    const doc = docOf([makeText({ id: "t1", name: "hero", text: "青田", bindKey: "hero", x: 8, y: 8, width: 200 })]);
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "青田" }),
        getNodes: () => [{ id: "hero", name: "頂欄" }],
        getTokens: () => [],
        onPreview: () => ({ status: "rejected", reason: "節點鎖定" }),
      },
    });
    guest.allow();
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc, source: doc.sources![0]! }),
    });
    host.hello();
    const preview = host.preview("updateText", { nodeId: "hero", text: "不該寫入" });
    assert.equal("id" in preview, true);
    const text = doc.layers[0]!.objects.find((o) => o.id === "t1") as { text: string };
    assert.equal(text.text, "青田");
    host.dispose();
    guest.dispose();
  });

  it("site-initiated token preview translates to updateToken", () => {
    const { editorTransport, siteTransport } = pair();
    const doc = docOf();
    const received: string[] = [];
    const guest = createBridgeGuest({
      siteOrigin: SITE,
      allowOrigins: [EDITOR],
      transport: siteTransport,
      hooks: {
        getMetadata: () => ({ title: "青田" }),
        getNodes: () => [],
        getTokens: () => [{ name: "brand", value: "#1b3a2f", kind: "color" }],
      },
    });
    guest.allow();
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: editorTransport,
      getDoc: () => ({ doc, source: doc.sources![0]! }),
      hooks: {
        onChange: (c) => received.push(`${c.source}:${c.capability}:${c.phase}`),
      },
    });
    host.hello();
    guest.previewChange("updateToken", { name: "brand", value: "#5c3d2e", kind: "color" });
    assert.ok(received.some((r) => r.startsWith("site:updateToken:preview")));
    host.dispose();
    guest.dispose();
  });
});

describe("existing documents stay intact", () => {
  it("docs without sources still accept ordinary commands", () => {
    const doc: FolioDoc = {
      id: "legacy",
      name: "舊稿",
      width: 800,
      height: 600,
      dpi: 72,
      unit: "px",
      background: "#fff",
      layers: [makeLayer("vector", "圖層 1", [makeRect({ id: "r1", name: "塊", x: 10, y: 10, width: 40, height: 40, fill: solid("#111") })])],
      createdAt: 1,
      updatedAt: 1,
      openedAt: 1,
    };
    const moved = applyCommand(doc, { op: "moveObjects", ids: ["r1"], dx: 5, dy: 0 });
    assert.equal(moved.ok, true);
    assert.equal(moved.doc?.sources, undefined);
  });
});

describe("buildEnvelope", () => {
  it("stamps channel and version", () => {
    const env = buildEnvelope({ requestId: "a", source: "editor", origin: EDITOR, type: "hello", payload: { sourceId: "s", requested: [], editorOrigin: EDITOR } });
    assert.equal(env.channel, DESIGN_BRIDGE_CHANNEL);
    assert.equal(env.version, DESIGN_BRIDGE_VERSION);
    assert.notEqual(env.channel, GROK_PREVIEW_CHANNEL);
  });
});

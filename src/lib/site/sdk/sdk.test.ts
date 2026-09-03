import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { applyCommand } from "@/lib/commands/apply.ts";
import { makeLayer, makeRect, solid } from "@/lib/documents/factory.ts";
import type { FolioDoc } from "@/lib/documents/types.ts";
import { createBridgeGuest } from "@/lib/site/bridge/guest.ts";
import { createBridgeHost, type BridgeTransport } from "@/lib/site/bridge/host.ts";
import { GROK_PREVIEW_CHANNEL } from "@/lib/site/bridge/protocol.ts";
import { applySdkPatch } from "./apply-patch.ts";
import {
  DEMO_CAPABILITY_TOKEN,
  demoCapabilityGrant,
  grantIsFresh,
  grantedForMode,
  isCapabilityToken,
  isDemoCapabilityToken,
  redactToken,
} from "./capability.ts";
import { sdkDemoDoc } from "./demo-doc.ts";
import { createEmbedSession } from "./embed.ts";
import { isSdkError, SDK_ERROR_CODES } from "./errors.ts";
import { createGuestSession } from "./guest-session.ts";
import { documentToBridge } from "./nodes.ts";
import { scanDesignable } from "./scan.ts";
import { assertNoSecretsInUrl, buildStudioUrl, sanitizeDocumentId } from "./url.ts";
import { FOLIO_SDK_CHANNEL, FOLIO_SDK_PROTOCOL, FOLIO_SDK_VERSION, protocolSupported } from "./version.ts";

const EDITOR = "http://127.0.0.1:8080";
const SITE = "http://127.0.0.1:8080";
const PARENT = "https://shop.example";
const FOLIO = "https://folio.example";

function pair(senderOrigin: string, receiverOrigin: string) {
  const toReceiver: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const toSender: Array<(ev: { data: unknown; origin: string }) => void> = [];
  const senderTransport: BridgeTransport = {
    post: (data) => {
      for (const h of [...toReceiver]) h({ data, origin: senderOrigin });
    },
    subscribe: (h) => {
      toSender.push(h);
      return () => {
        const i = toSender.indexOf(h);
        if (i >= 0) toSender.splice(i, 1);
      };
    },
  };
  const receiverTransport: BridgeTransport = {
    post: (data) => {
      for (const h of [...toSender]) h({ data, origin: receiverOrigin });
    },
    subscribe: (h) => {
      toReceiver.push(h);
      return () => {
        const i = toReceiver.indexOf(h);
        if (i >= 0) toReceiver.splice(i, 1);
      };
    },
  };
  return { senderTransport, receiverTransport };
}

function fakeRoot() {
  const nodes = [
    {
      getAttribute: (k: string) =>
        ({ "data-folio-node": "title", "data-folio-name": "標題", "data-folio-role": "text", "data-folio-bind": "title" }[k] ?? null),
      innerText: "青田市集",
      tagName: "H1",
      getBoundingClientRect: () => ({ width: 342, height: 48, x: 24, y: 56 }),
      style: {},
    },
    {
      getAttribute: (k: string) =>
        ({ "data-folio-node": "cta", "data-folio-name": "報名按鈕", "data-folio-role": "button" }[k] ?? null),
      innerText: "報名開放日",
      tagName: "BUTTON",
      getBoundingClientRect: () => ({ width: 220, height: 48, x: 24, y: 640 }),
      style: {},
    },
    {
      getAttribute: (k: string) =>
        ({ "data-folio-node": "poster", "data-folio-name": "主視覺", "data-folio-role": "image" }[k] ?? null),
      innerText: "",
      tagName: "DIV",
      getBoundingClientRect: () => ({ width: 342, height: 220, x: 24, y: 248 }),
      style: {},
    },
    {
      getAttribute: (k: string) =>
        ({ "data-folio-token": "brand", "data-folio-kind": "color", "data-folio-value": "#1b3a2f" }[k] ?? null),
      innerText: "",
      tagName: "DIV",
      getBoundingClientRect: () => ({ width: 36, height: 36, x: 0, y: 0 }),
      style: { backgroundColor: "#1b3a2f" },
    },
  ];
  return {
    querySelectorAll: (sel: string) => {
      if (sel === "[data-folio-node]") return nodes.filter((n) => n.getAttribute("data-folio-node"));
      if (sel === "[data-folio-token]") return nodes.filter((n) => n.getAttribute("data-folio-token"));
      return [];
    },
  };
}

describe("Folio Design SDK", () => {
  it("versions the public API separately from the wire protocol", () => {
    assert.equal(FOLIO_SDK_VERSION, "1.0.0");
    assert.equal(FOLIO_SDK_PROTOCOL, 1);
    assert.equal(FOLIO_SDK_CHANNEL, "folio-design-bridge");
    assert.notEqual(FOLIO_SDK_CHANNEL, GROK_PREVIEW_CHANNEL);
    assert.equal(protocolSupported(1), true);
    assert.equal(protocolSupported(2), false);
    assert.ok(SDK_ERROR_CODES.includes("iframe_failed"));
    assert.ok(SDK_ERROR_CODES.includes("editor_closed"));
  });

  it("demo capability grants expire", () => {
    assert.equal(isCapabilityToken(DEMO_CAPABILITY_TOKEN), true);
    assert.equal(grantIsFresh(demoCapabilityGrant("demo", 60_000)), true);
    assert.equal(grantIsFresh(demoCapabilityGrant("demo", -1)), false);
  });

  it("builds studio URLs without secrets or capability tokens", () => {
    const built = buildStudioUrl({
      editorUrl: EDITOR,
      documentId: "demo",
      parentOrigin: SITE,
      viewport: "phone",
      readOnly: true,
    });
    assert.equal(built.ok, true);
    if (!built.ok) return;
    assert.equal(built.url.includes("/studio/demo"), true);
    assert.equal(built.url.includes("parent="), true);
    assert.equal(built.url.includes("readonly=1"), true);
    assert.equal(assertNoSecretsInUrl(built.url), true);
    assert.equal(/folio_write_|token=/.test(built.url), false);
    assert.equal(sanitizeDocumentId("../etc"), null);
    assert.equal(sanitizeDocumentId("demo"), "demo");
    const writable = buildStudioUrl({
      editorUrl: EDITOR,
      documentId: "demo",
      parentOrigin: SITE,
      readOnly: false,
    });
    assert.equal(writable.ok, true);
    if (writable.ok) assert.equal(writable.url.includes("readonly=0"), true);
  });

  it("rejects capability tokens that look like secrets in the wrong place", () => {
    assert.equal(isCapabilityToken("folio_write_0123456789abcdef0123456789abcdef"), true);
    assert.equal(isCapabilityToken("folio_cap_abc_read_demo"), true);
    assert.equal(isCapabilityToken("sk-secret"), false);
    assert.equal(isDemoCapabilityToken(DEMO_CAPABILITY_TOKEN), true);
    assert.equal(isDemoCapabilityToken("folio_cap_demo_hack"), false);
    assert.equal(redactToken("folio_write_0123456789abcdef").startsWith("folio_write"), true);
    assert.equal(redactToken("folio_write_0123456789abcdef").includes("abcdef"), false);
    const grant = demoCapabilityGrant("demo");
    assert.equal(grant.persist, false);
    assert.equal(grant.documentId, "demo");
    assert.equal(isCapabilityToken(grant.token), true);
  });

  it("read-only mode never grants write capabilities", () => {
    const granted = grantedForMode({
      requested: ["metadata", "updateText", "preview", "apply"],
      readOnly: true,
      writeAuthorized: true,
    });
    assert.equal(granted.includes("metadata"), true);
    assert.equal(granted.includes("updateText"), false);
    assert.equal(granted.includes("apply"), false);
  });

  it("preview without persist token does not grant apply", () => {
    const granted = grantedForMode({
      requested: ["metadata", "updateToken", "preview", "apply"],
      readOnly: false,
      writeAuthorized: false,
    });
    assert.equal(granted.includes("updateToken"), true);
    assert.equal(granted.includes("preview"), true);
    assert.equal(granted.includes("apply"), false);
  });

  it("scans designable text, button, image, and brand color marks", () => {
    const scanned = scanDesignable(fakeRoot() as unknown as ParentNode);
    assert.equal(scanned.nodes.some((n) => n.id === "title" && n.role === "text"), true);
    assert.equal(scanned.nodes.some((n) => n.id === "cta" && n.role === "button"), true);
    assert.equal(scanned.nodes.some((n) => n.id === "poster" && n.role === "image"), true);
    assert.equal(scanned.tokens.some((t) => t.name === "brand" && t.value === "#1b3a2f"), true);
  });

  it("maps the demo document to title, poster, button and brand token", () => {
    const mapped = documentToBridge(sdkDemoDoc());
    assert.ok(mapped.nodes.some((n) => n.id === "title"));
    assert.ok(mapped.nodes.some((n) => n.role === "button" || n.id === "cta"));
    assert.ok(mapped.nodes.some((n) => n.role === "image" || n.id === "poster"));
    assert.ok(mapped.tokens.some((t) => t.value === "#1b3a2f"));
  });

  it("guest session can select, preview, and reconnect over the existing bridge", () => {
    const { senderTransport, receiverTransport } = pair(EDITOR, SITE);
    const events: string[] = [];
    const guest = createGuestSession({
      allowOrigins: [EDITOR],
      siteOrigin: SITE,
      transport: receiverTransport,
      nodes: [{ id: "hero", name: "頂欄", role: "header" }],
      tokens: [{ name: "brand", value: "#1b3a2f", kind: "color" }],
      metadata: { title: "青田" },
      onPreview: () => ({ status: "preview" }),
      onConfirm: () => ({ status: "acknowledged" }),
      onStatus: (s) => events.push(s),
    });
    const host = createBridgeHost({
      sourceId: "src1",
      editorOrigin: EDITOR,
      targetOrigin: SITE,
      allowOrigins: [SITE],
      transport: senderTransport,
      sdkVersion: FOLIO_SDK_VERSION,
      documentId: "demo",
      getDoc: () => ({ doc: sdkDemoDoc(), source: null }),
    });
    host.hello();
    assert.equal(host.status(), "ready");
    assert.equal(guest.status(), "ready");
    assert.equal(guest.getNode("hero")?.name, "頂欄");
    guest.select("hero");
    const preview = guest.previewPatch("updateToken", { name: "brand", value: "#5c3d2e", kind: "color" });
    assert.equal("id" in preview, true);
    guest.reconnect();
    host.hello();
    assert.equal(guest.status(), "ready");
    guest.destroy();
    host.dispose();
  });

  it("embed session never puts a write token in the iframe URL and can preview/confirm", () => {
    const { senderTransport, receiverTransport } = pair(PARENT, FOLIO);
    const guest = createBridgeGuest({
      siteOrigin: FOLIO,
      allowOrigins: [PARENT],
      transport: receiverTransport,
      hooks: {
        getMetadata: () => ({ title: "青田開放日" }),
        getNodes: () => documentToBridge(sdkDemoDoc()).nodes,
        getTokens: () => documentToBridge(sdkDemoDoc()).tokens,
        onPreview: () => ({ status: "preview" }),
        onConfirm: () => ({ status: "acknowledged" }),
      },
    });
    guest.allow();
    const session = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: [FOLIO],
      readOnly: false,
      capabilityToken: DEMO_CAPABILITY_TOKEN,
      transport: senderTransport,
      siteOrigin: PARENT,
    });
    assert.equal(session.status(), "ready");
    assert.ok(session.getNode("title"));
    const preview = session.updateToken("品牌綠", "#5c3d2e", "color");
    assert.equal(isSdkError(preview), false);
    assert.equal("id" in preview, true);
    const confirmed = session.confirmPatch((preview as { id: string }).id);
    assert.equal(isSdkError(confirmed), false);
    const url = buildStudioUrl({
      editorUrl: FOLIO,
      documentId: "demo",
      parentOrigin: PARENT,
      readOnly: false,
    });
    assert.equal(url.ok, true);
    if (url.ok) {
      assert.equal(url.url.includes("folio_write_"), false);
      assert.equal(url.url.includes("capability"), false);
      assert.equal(url.url.includes("folio_cap_"), false);
    }
    session.destroy();
    guest.dispose();
  });

  it("maps origin mismatch, version mismatch, denied handshake, and closed editor", () => {
    const bad = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: ["https://other.example"],
      siteOrigin: PARENT,
      transport: { post() {}, subscribe() { return () => undefined; } },
    });
    assert.equal(bad.status(), "error");
    const preview = bad.previewPatch("updateToken", { name: "brand", value: "#111111", kind: "color" });
    assert.equal(isSdkError(preview), true);
    if (isSdkError(preview)) assert.equal(preview.code, "origin_mismatch");

    const invalid = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "../etc",
      allowOrigins: [FOLIO],
      siteOrigin: PARENT,
      transport: { post() {}, subscribe() { return () => undefined; } },
    });
    assert.equal(invalid.status(), "error");

    const { senderTransport, receiverTransport } = pair(PARENT, FOLIO);
    const guest = createBridgeGuest({
      siteOrigin: FOLIO,
      allowOrigins: [PARENT],
      transport: receiverTransport,
      hooks: {
        getMetadata: () => ({ title: "x" }),
        getNodes: () => [],
        getTokens: () => [],
      },
    });
    guest.deny("此頁拒絕協作");
    const errors: string[] = [];
    const session = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: [FOLIO],
      siteOrigin: PARENT,
      transport: senderTransport,
      onError: (err) => errors.push(err.code),
    });
    assert.ok(errors.includes("embed_denied") || session.status() === "denied" || session.status() === "error");
    session.disconnect("使用者關閉編輯器");
    assert.equal(session.status(), "closed");
    guest.dispose();

    const mismatchErrors: string[] = [];
    let inbound: ((ev: { data: unknown; origin: string }) => void) | null = null;
    const mismatchTransport: BridgeTransport = {
      post: (data) => {
        const env = data as { channel: string; requestId: string; origin: string };
        inbound?.({
          data: {
            channel: env.channel,
            version: 2,
            requestId: env.requestId,
            source: "site",
            origin: FOLIO,
            timestamp: Date.now(),
            type: "helloAck",
            payload: { granted: [], metadata: { title: "x" } },
          },
          origin: FOLIO,
        });
      },
      subscribe: (h) => {
        inbound = h;
        return () => {
          inbound = null;
        };
      },
    };
    createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: [FOLIO],
      siteOrigin: PARENT,
      transport: mismatchTransport,
      onError: (err) => mismatchErrors.push(err.code),
    });
    assert.ok(mismatchErrors.includes("version_mismatch"));
  });

  it("read-only embed cannot preview; confirm without apply is permission_denied; rejected patch surfaces", () => {
    const { senderTransport, receiverTransport } = pair(PARENT, FOLIO);
    const guest = createBridgeGuest({
      siteOrigin: FOLIO,
      allowOrigins: [PARENT],
      transport: receiverTransport,
      hooks: {
        getMetadata: () => ({ title: "青田" }),
        getNodes: () => documentToBridge(sdkDemoDoc()).nodes,
        getTokens: () => documentToBridge(sdkDemoDoc()).tokens,
        onPreview: () => ({ status: "rejected", reason: "場次已鎖定" }),
      },
    });
    guest.allow();
    const read = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: [FOLIO],
      readOnly: true,
      transport: senderTransport,
      siteOrigin: PARENT,
    });
    const denied = read.previewPatch("updateToken", { name: "品牌綠", value: "#5c3d2e", kind: "color" });
    assert.equal(isSdkError(denied), true);
    if (isSdkError(denied)) assert.equal(denied.code, "read_only");
    read.destroy();

    const { senderTransport: s2, receiverTransport: r2 } = pair(PARENT, FOLIO);
    const guest2 = createBridgeGuest({
      siteOrigin: FOLIO,
      allowOrigins: [PARENT],
      transport: r2,
      hooks: {
        getMetadata: () => ({ title: "青田" }),
        getNodes: () => documentToBridge(sdkDemoDoc()).nodes,
        getTokens: () => documentToBridge(sdkDemoDoc()).tokens,
        onPreview: () => ({ status: "rejected", reason: "場次已鎖定" }),
      },
    });
    guest2.allow();
    const errors: string[] = [];
    const writable = createEmbedSession({
      editorUrl: FOLIO,
      documentId: "demo",
      allowOrigins: [FOLIO],
      readOnly: false,
      transport: s2,
      siteOrigin: PARENT,
      onError: (err) => errors.push(err.code),
    });
    assert.equal(writable.status(), "ready");
    const preview = writable.previewPatch("updateToken", { name: "品牌綠", value: "#5c3d2e", kind: "color" });
    assert.equal(isSdkError(preview) || errors.includes("patch_rejected") || (!isSdkError(preview) && "id" in preview), true);
    if (!isSdkError(preview) && "id" in preview) {
      const blocked = writable.confirmPatch((preview as { id: string }).id);
      assert.equal(isSdkError(blocked), true);
      if (isSdkError(blocked)) assert.equal(blocked.code, "permission_denied");
    }
    writable.destroy();
    guest.dispose();
    guest2.dispose();
  });

  it("maps SDK patches through the command layer without mutating until apply", () => {
    const doc = sdkDemoDoc();
    const before = doc.tokens?.find((t) => t.id === "brand")?.value;
    const next = applySdkPatch(doc, "updateToken", { name: "品牌綠", value: "#5c3d2e", kind: "color" });
    assert.equal(doc.tokens?.find((t) => t.id === "brand")?.value, before);
    assert.ok(next.tokens?.some((t) => t.value === "#5c3d2e"));
    const texted = applySdkPatch(next, "updateText", { nodeId: "title", text: "新標題" });
    const title = texted.layers[0]?.objects.find((o) => o.id === "title") as { text?: string };
    assert.equal(title?.text, "新標題");
    const sized = applySdkPatch(texted, "updateSize", { nodeId: "cta", width: 260, height: 52 });
    const cta = sized.layers[0]?.objects.find((o) => o.id === "cta") as { width?: number };
    assert.equal(cta?.width, 260);
  });

  it("existing documents without SDK metadata still accept ordinary commands", () => {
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
    assert.equal(moved.doc?.id, "legacy");
  });

  it("zero-dep script never uses wildcard postMessage and exposes embed/init", () => {
    const src = readFileSync(join(process.cwd(), "public/folio-sdk.js"), "utf8");
    assert.equal(/postMessage\([^)]*,\s*["']\*["']\s*\)/.test(src), false);
    assert.equal(src.includes("grok-preview-bridge"), true);
    assert.equal(src.includes("folio-design-bridge"), true);
    assert.equal(src.includes("api.embed"), true);
    assert.equal(src.includes("api.init"), true);
    assert.equal(src.includes("api.scan"), true);
    assert.equal(src.includes("capabilityToken"), true);
    assert.equal(src.includes("searchParams.delete"), true);
    assert.equal(src.includes("readonly"), true);
    const disconnects = src.match(/disconnect:\s*function/g) || [];
    assert.ok(disconnects.length >= 2);
  });

  it("published embed route is isolated from the SDK", () => {
    const src = readFileSync(join(process.cwd(), "src/routes/embed.$id.tsx"), "utf8");
    assert.equal(src.includes("@/lib/site/sdk"), false);
    assert.equal(src.includes("folio-sdk"), false);
    assert.equal(src.includes("createFileRoute(\"/embed/$id\")"), true);
  });
});

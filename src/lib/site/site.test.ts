import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "../commands/apply.ts";
import { parseCommand } from "../commands/parse.ts";
import { classifyFrameHeaders, frameFlagsFromSiteUrl, parseFrameAncestors } from "./frame.ts";
import { makeExternalSource, sourceOfArtboard, uniquePalette } from "./source.ts";
import { isSensitiveQueryKey, publicHttpUrl, sanitizeSiteUrl } from "./url.ts";
import { sampleRgba } from "../editor/pixel-bank.ts";
import { makeLayer, makeRect, solid } from "../documents/factory.ts";
import type { FolioDoc, VecObj } from "../documents/types.ts";

function docOf(objects: VecObj[] = [makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618") })]): FolioDoc {
  const board = { id: "ab1", name: "海報", x: 0, y: 0, width: 800, height: 600, background: "#f3f1ec" };
  const placed = objects.map((o) => ({ ...o, artboardId: o.artboardId ?? "ab1" }));
  return {
    id: "doc1",
    name: "測試稿",
    width: 800,
    height: 600,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [makeLayer("vector", "圖層 1", placed)],
    artboards: [board],
    createdAt: 1,
    updatedAt: 1,
    openedAt: 1,
  };
}

describe("sanitizeSiteUrl", () => {
  it("strips passwords by rejecting userinfo", () => {
    const r = sanitizeSiteUrl("https://user:secret@example.com/app");
    assert.equal(r.ok, false);
  });
  it("strips token query params", () => {
    const r = sanitizeSiteUrl("https://example.com/app?ok=1&access_token=abc&ref=home");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.url.searchParams.has("access_token"), false);
    assert.equal(r.url.searchParams.get("ok"), "1");
    assert.ok(r.stripped.includes("access_token"));
  });
  it("strips hash tokens", () => {
    const r = sanitizeSiteUrl("https://example.com/app#access_token=abc");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.url.hash, "");
    assert.ok(r.stripped.includes("hash"));
  });
  it("keeps relative mock-site and strips secrets", () => {
    const r = sanitizeSiteUrl("/mock-site?ok=1&cookie=abc");
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.url.pathname, "/mock-site");
    assert.equal(r.url.searchParams.get("ok"), "1");
    assert.equal(r.url.searchParams.has("cookie"), false);
  });
  it("flags sensitive keys", () => {
    assert.equal(isSensitiveQueryKey("API_KEY"), true);
    assert.equal(isSensitiveQueryKey("utm_source"), false);
  });
});

describe("publicHttpUrl", () => {
  it("still blocks generic loopback", () => {
    assert.equal(publicHttpUrl("http://127.0.0.1/").ok, false);
    assert.equal(publicHttpUrl("http://192.168.0.5/").ok, false);
  });
  it("blocks decimal IPv4, metadata hosts and IPv6 ULA", () => {
    assert.equal(publicHttpUrl("http://2852039166/").ok, false);
    assert.equal(publicHttpUrl("http://metadata.google.internal/").ok, false);
    assert.equal(publicHttpUrl("http://[fd00::1]/").ok, false);
    assert.equal(publicHttpUrl("http://[fe80::1]/").ok, false);
  });
  it("allows the local preview mock site", () => {
    const r = publicHttpUrl("http://127.0.0.1:8080/mock-site");
    assert.equal(r.ok, true);
  });
  it("allows same-origin relative urls", () => {
    const r = publicHttpUrl("/mock-site", { allowOrigin: "http://127.0.0.1:8080" });
    assert.equal(r.ok, true);
    if (!r.ok) return;
    assert.equal(r.url.pathname, "/mock-site");
  });
});

describe("classifyFrameHeaders", () => {
  it("reports X-Frame-Options DENY", () => {
    const s = classifyFrameHeaders({
      xFrameOptions: "DENY",
      embedderOrigin: "http://127.0.0.1:8080",
      targetOrigin: "https://example.com",
    });
    assert.equal(s.state, "xfo");
    assert.match(s.reason, /DENY/);
  });
  it("reports CSP frame-ancestors none", () => {
    const s = classifyFrameHeaders({
      csp: "default-src 'self'; frame-ancestors 'none'",
      embedderOrigin: "http://127.0.0.1:8080",
      targetOrigin: "https://example.com",
    });
    assert.equal(s.state, "csp");
  });
  it("reports mixed content", () => {
    const s = classifyFrameHeaders({ mixed: true });
    assert.equal(s.state, "mixed");
  });
  it("allows missing ancestors", () => {
    const s = classifyFrameHeaders({
      embedderOrigin: "http://127.0.0.1:8080",
      targetOrigin: "https://example.com",
      httpStatus: 200,
    });
    assert.equal(s.state, "ok");
  });
  it("maps 503 to offline", () => {
    const s = classifyFrameHeaders({ httpStatus: 503 });
    assert.equal(s.state, "offline");
  });
  it("parses ancestors", () => {
    assert.deepEqual(parseFrameAncestors("frame-ancestors 'self' https://folio.example"), ["'self'", "https://folio.example"]);
  });
  it("maps mock-site query flags", () => {
    const deny = frameFlagsFromSiteUrl(new URL("http://127.0.0.1:8080/mock-site?embed=deny"));
    assert.equal(deny.xFrameOptions, "DENY");
    const csp = frameFlagsFromSiteUrl(new URL("http://127.0.0.1:8080/mock-site?csp=none"));
    assert.equal(csp.csp, "frame-ancestors 'none'");
    const off = frameFlagsFromSiteUrl(new URL("http://127.0.0.1:8080/mock-site?offline=1"));
    assert.equal(off.offline, true);
    assert.equal(off.httpStatus, 503);
    const wait = frameFlagsFromSiteUrl(new URL("http://127.0.0.1:8080/mock-site?timeout=1"));
    assert.equal(wait.timedOut, true);
  });
});

describe("uniquePalette", () => {
  it("normalizes and dedupes hex", () => {
    assert.deepEqual(uniquePalette(["#1b3", "#11bb33", "nope", "#1B3"]), ["#11bb33"]);
  });
});

describe("importSite modes", () => {
  it("legacy extract still creates sourceUrl and reconstruct objects", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com/app",
      title: "Example",
      description: "A site",
      themeColor: "#334455",
      headings: ["Hello"],
      colors: ["#334455"],
    });
    assert.equal(result.ok, true);
    const boards = result.doc?.artboards ?? [];
    assert.ok(boards.some((b) => b.sourceUrl === "https://example.com/app"));
    assert.ok(result.doc?.sources?.some((s) => s.mode === "snapshot" && s.url === "https://example.com/app"));
    assert.ok(result.doc?.layers.some((l) => l.objects.some((o) => o.type === "text" && o.bindKey === "title")));
  });
  it("live mode does not pretend to reconstruct the DOM", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com/live",
      mode: "live",
      title: "Live site",
      reconstruct: false,
      frameStatus: { state: "ok", reason: "可嵌入", probedAt: 1 },
    });
    assert.equal(result.ok, true);
    const src = result.doc?.sources?.[0];
    assert.equal(src?.mode, "live");
    const board = result.doc?.artboards?.find((b) => b.sourceId === src?.id);
    assert.ok(board);
    assert.equal(sourceOfArtboard(result.doc!, board!)?.mode, "live");
    const newTexts = result.doc?.layers.flatMap((l) => l.objects).filter((o) => o.artboardId === board?.id);
    assert.equal(newTexts?.length ?? 0, 0);
  });
  it("live import still stores a palette as tokens", () => {
    const start = docOf();
    const beforeIds = new Set(start.layers.flatMap((l) => l.objects.map((o) => o.id)));
    const result = applyCommand(start, {
      op: "importSite",
      url: "https://example.com/live",
      mode: "live",
      title: "青田",
      reconstruct: false,
      themeColor: "#1b3a2f",
      colors: ["#1b3a2f", "#c4a574"],
    });
    assert.equal(result.ok, true);
    const src = result.doc?.sources?.[0];
    assert.deepEqual(src?.palette, ["#1b3a2f", "#c4a574"]);
    assert.ok(result.doc?.tokens?.some((t) => t.value === "#1b3a2f"));
    assert.ok(result.doc?.tokens?.some((t) => t.value === "#c4a574"));
    const added = result.doc?.layers.flatMap((l) => l.objects).filter((o) => !beforeIds.has(o.id) && o.artboardId === result.doc?.artboards?.find((b) => b.sourceId === src?.id)?.id);
    assert.equal(added?.length ?? 0, 0);
  });
  it("does not mutate existing objects when importing a site", () => {
    const start = docOf();
    const before = start.layers[0]!.objects[0]!;
    const result = applyCommand(start, {
      op: "importSite",
      url: "https://example.com/keep",
      mode: "live",
      title: "Keep",
      reconstruct: false,
    });
    assert.equal(result.ok, true);
    const still = result.doc!.layers[0]!.objects.find((o) => o.id === before.id);
    assert.equal(still?.x, before.x);
    assert.equal(still?.name, before.name);
  });
  it("cooperative starts waiting for handshake", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "http://127.0.0.1:8080/mock-site",
      mode: "cooperative",
      title: "青田",
      reconstruct: false,
    });
    assert.equal(result.ok, true);
    assert.equal(result.doc?.sources?.[0]?.mode, "cooperative");
    assert.equal(result.doc?.sources?.[0]?.coopStatus, "waiting");
  });
  it("snapshot without image is honest", () => {
    const result = applyCommand(docOf(), { op: "importSite", url: "https://example.com", mode: "snapshot" });
    assert.equal(result.ok, false);
    assert.match(result.error?.message ?? "", /截圖/);
  });
  it("snapshot with image creates a pixel layer", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com",
      mode: "snapshot",
      name: "稿",
      snapshotImage: "data:image/png;base64,aaaa",
    });
    assert.equal(result.ok, true);
    const src = result.doc?.sources?.[0];
    assert.equal(src?.mode, "snapshot");
    assert.ok(result.doc?.layers.some((l) => l.kind === "pixel" && Object.values(l.pixelsByBoard ?? {}).length));
  });
  it("strips tokens when importing", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com/app?access_token=sekrit&ok=1",
      mode: "live",
      title: "X",
      reconstruct: false,
    });
    assert.equal(result.ok, true);
    assert.equal(result.doc?.sources?.[0]?.url.includes("access_token"), false);
    assert.equal(result.doc?.sources?.[0]?.url.includes("ok=1"), true);
  });
  it("updateSite resizes linked artboard", () => {
    const imported = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com",
      mode: "live",
      title: "X",
      reconstruct: false,
      viewport: "phone",
    });
    const sourceId = imported.doc!.sources![0]!.id;
    const updated = applyCommand(imported.doc!, { op: "updateSite", sourceId, patch: { viewport: "desktop" } });
    assert.equal(updated.ok, true);
    const src = updated.doc!.sources![0]!;
    assert.equal(src.viewport, "desktop");
    assert.equal(src.width, 1280);
    const board = updated.doc!.artboards!.find((b) => b.sourceId === sourceId)!;
    assert.equal(board.width, 1280);
  });
  it("parses importSite mode", () => {
    const p = parseCommand({ op: "import_website", url: "https://example.com", mode: "cooperative" });
    assert.equal(p.ok, true);
    if (p.ok) assert.equal(p.command.op === "importSite" && p.command.mode, "cooperative");
  });
  it("updateSite zoom does not resize the board", () => {
    const imported = applyCommand(docOf(), {
      op: "importSite",
      url: "https://example.com",
      mode: "live",
      title: "X",
      reconstruct: false,
      viewport: "phone",
    });
    const sourceId = imported.doc!.sources![0]!.id;
    const updated = applyCommand(imported.doc!, { op: "updateSite", sourceId, patch: { zoom: 1.5 } });
    assert.equal(updated.ok, true);
    assert.equal(updated.doc!.sources![0]!.zoom, 1.5);
    const board = updated.doc!.artboards!.find((b) => b.sourceId === sourceId)!;
    assert.equal(board.width, 390);
  });
  it("stores relative mock-site without rewriting host", () => {
    const result = applyCommand(docOf(), {
      op: "importSite",
      url: "/mock-site?access_token=sekrit",
      mode: "live",
      title: "青田",
      reconstruct: false,
    });
    assert.equal(result.ok, true);
    const href = result.doc?.sources?.[0]?.url ?? "";
    assert.equal(href.startsWith("/mock-site"), true);
    assert.equal(href.includes("access_token"), false);
  });
  it("makeExternalSource defaults interactive for cooperative", () => {
    const s = makeExternalSource({ mode: "cooperative", name: "A", url: "https://example.com" });
    assert.equal(s.interactive, true);
    const live = makeExternalSource({ mode: "live", name: "A", url: "https://example.com" });
    assert.equal(live.interactive, false);
  });
});

describe("snapshot color sample", () => {
  it("reads opaque pixels and skips empty ones", () => {
    const data = [27, 58, 47, 255, 0, 0, 0, 0];
    assert.equal(sampleRgba(data, 2, 1, 0, 0), "#1b3a2f");
    assert.equal(sampleRgba(data, 2, 1, 1, 0), null);
    assert.equal(sampleRgba(data, 2, 1, 9, 0), null);
  });
});

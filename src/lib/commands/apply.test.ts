import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { applyCommand } from "./apply.ts";
import { parseCommand } from "./parse.ts";
import { parseAndApply, runCommand } from "./run.ts";
import { extractSite, publicHttpUrl } from "./site.ts";
import { findObject, summarizeDoc } from "./walk.ts";
import { makeLayer, makeRect, makeText, solid } from "../documents/factory.ts";
import type { FolioDoc, GroupObj, VecObj } from "../documents/types.ts";

function docOf(objects: VecObj[] = [makeRect({ id: "r1", name: "塊", x: 40, y: 40, width: 100, height: 80, fill: solid("#161618") })]): FolioDoc {
  const board = { id: "ab1", name: "海報", x: 0, y: 0, width: 800, height: 600, background: "#f3f1ec" };
  const placed = objects.map((o) => ({ ...o, artboardId: o.artboardId ?? "ab1" }));
  const now = 1;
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
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

describe("parseCommand", () => {
  it("accepts snake_case aliases", () => {
    const parsed = parseCommand({ op: "move_objects", ids: ["r1"], dx: 10, dy: 0 });
    assert.equal(parsed.ok, true);
    if (parsed.ok) assert.equal(parsed.command.op, "moveObjects");
  });
  it("rejects unknown ops", () => {
    const parsed = parseCommand({ op: "explode" });
    assert.equal(parsed.ok, false);
    if (!parsed.ok) assert.equal(parsed.error.code, "invalid");
  });
  it("rejects missing fields", () => {
    const parsed = parseCommand({ op: "moveObjects", ids: ["r1"] });
    assert.equal(parsed.ok, false);
  });
});

describe("applyCommand", () => {
  it("adds, moves, scales, rotates, and updates a rect", () => {
    const start = docOf([]);
    const added = applyCommand(start, {
      op: "addObject",
      object: { type: "rect", id: "n1", x: 10, y: 10, width: 50, height: 40, fill: { kind: "solid", color: "#c5ccd6", opacity: 1 } },
    });
    assert.equal(added.ok, true);
    assert.ok(added.doc);
    assert.deepEqual(added.affectedIds, ["n1"]);
    const moved = applyCommand(added.doc!, { op: "moveObjects", ids: ["n1"], dx: 20, dy: 5 });
    assert.equal(moved.ok, true);
    const hit = findObject(moved.doc!, "n1");
    assert.ok(hit);
    assert.equal(hit.obj.x, 30);
    assert.equal(hit.obj.y, 15);
    const scaled = applyCommand(moved.doc!, { op: "scaleObjects", ids: ["n1"], sx: 2, origin: "topLeft" });
    assert.equal(scaled.ok, true);
    const s = findObject(scaled.doc!, "n1")!;
    assert.equal(s.obj.type, "rect");
    if (s.obj.type === "rect") {
      assert.equal(s.obj.width, 100);
      assert.equal(s.obj.height, 80);
    }
    const rotated = applyCommand(scaled.doc!, { op: "rotateObjects", ids: ["n1"], rotation: 15 });
    assert.equal(findObject(rotated.doc!, "n1")?.obj.rotation, 15);
    const colored = applyCommand(rotated.doc!, { op: "updateColor", ids: ["n1"], target: "fill", color: "#ff0000" });
    const c = findObject(colored.doc!, "n1")!;
    assert.equal(c.obj.fill.kind, "solid");
    if (c.obj.fill.kind === "solid") assert.equal(c.obj.fill.color, "#ff0000");
  });

  it("updates text and bindKey", () => {
    const start = docOf([makeText({ id: "t1", name: "標", x: 20, y: 20, text: "Hello", width: 200 })]);
    const next = applyCommand(start, { op: "updateText", id: "t1", text: "Spark", bindKey: "title" });
    assert.equal(next.ok, true);
    const t = findObject(next.doc!, "t1");
    assert.ok(t && t.obj.type === "text");
    if (t && t.obj.type === "text") {
      assert.equal(t.obj.text, "Spark");
      assert.equal(t.obj.bindKey, "title");
    }
  });

  it("updates list, paragraph spacing, and auto height through updateText", () => {
    const start = docOf([makeText({ id: "t1", name: "標", x: 20, y: 20, text: "甲\n乙", width: 200 })]);
    const next = applyCommand(start, {
      op: "updateText",
      id: "t1",
      list: "bullet",
      paragraphSpacing: 12,
      autoHeight: false,
      height: 40,
    });
    assert.equal(next.ok, true);
    const t = findObject(next.doc!, "t1");
    assert.ok(t && t.obj.type === "text");
    if (t && t.obj.type === "text") {
      assert.equal(t.obj.list, "bullet");
      assert.equal(t.obj.paragraphSpacing, 12);
      assert.equal(t.obj.autoHeight, false);
      assert.equal(t.obj.height, 40);
    }
    const auto = applyCommand(next.doc!, { op: "updateText", id: "t1", autoHeight: true });
    const restored = findObject(auto.doc!, "t1");
    assert.ok(restored && restored.obj.type === "text");
    if (restored && restored.obj.type === "text") {
      assert.equal(restored.obj.autoHeight, true);
      assert.equal(restored.obj.height, undefined);
    }
  });

  it("groups and ungroups", () => {
    const start = docOf([
      makeRect({ id: "a", name: "A", x: 0, y: 0, width: 40, height: 40 }),
      makeRect({ id: "b", name: "B", x: 80, y: 0, width: 40, height: 40 }),
    ]);
    const grouped = applyCommand(start, { op: "groupObjects", ids: ["a", "b"] });
    assert.equal(grouped.ok, true);
    const gid = grouped.selectIds?.[0];
    assert.ok(gid);
    const g = findObject(grouped.doc!, gid!);
    assert.equal(g?.obj.type, "group");
    const ungrouped = applyCommand(grouped.doc!, { op: "ungroupObjects", ids: [gid!] });
    assert.equal(ungrouped.ok, true);
    assert.ok(findObject(ungrouped.doc!, "a"));
    assert.ok(findObject(ungrouped.doc!, "b"));
    assert.equal(findObject(ungrouped.doc!, gid!)?.obj.type === "group", false);
  });

  it("refuses to group a single object", () => {
    const start = docOf();
    const result = applyCommand(start, { op: "groupObjects", ids: ["r1"] });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "invalid");
  });

  it("does not delete locked objects", () => {
    const start = docOf([makeRect({ id: "r1", name: "鎖", x: 0, y: 0, width: 10, height: 10, locked: true })]);
    const result = applyCommand(start, { op: "deleteObjects", ids: ["r1"] });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "locked");
    assert.ok(findObject(start, "r1"));
  });

  it("creates an artboard on a legacy document", () => {
    const legacy: FolioDoc = {
      ...docOf(),
      artboards: undefined,
    };
    const result = applyCommand(legacy, { op: "createArtboard", name: "簡報", width: 1920, height: 1080 });
    assert.equal(result.ok, true);
    assert.ok((result.doc?.artboards?.length ?? 0) >= 2);
    assert.ok(result.doc?.artboards?.some((a) => a.name.startsWith("簡報")));
  });

  it("upserts a color token and can replace usage", () => {
    const start: FolioDoc = { ...docOf(), tokens: [{ id: "brand", name: "品牌", kind: "color", value: "#161618" }] };
    const result = applyCommand(start, {
      op: "updateToken",
      token: { id: "brand", name: "品牌", kind: "color", value: "#c5ccd6" },
      replaceUsage: true,
    });
    assert.equal(result.ok, true);
    assert.equal(result.doc?.tokens?.[0]?.value, "#c5ccd6");
    const obj = findObject(result.doc!, "r1")!;
    assert.equal(obj.obj.fill.kind, "solid");
    if (obj.obj.fill.kind === "solid") assert.equal(obj.obj.fill.color, "#c5ccd6");
  });

  it("imports a website from extracted meta without fetching", () => {
    const start = docOf();
    const result = applyCommand(start, {
      op: "importSite",
      url: "https://example.com/app",
      title: "Example",
      description: "A site",
      themeColor: "#334455",
      headings: ["Hello"],
      colors: ["#334455", "#f3f1ec"],
    });
    assert.equal(result.ok, true);
    const boards = result.doc?.artboards ?? [];
    assert.ok(boards.some((b) => b.sourceUrl === "https://example.com/app"));
    const title = result.doc ? findObject(result.doc, result.affectedIds.find((id) => findObject(result.doc!, id)?.obj.type === "text") ?? "") : null;
    assert.ok(result.doc?.layers.some((l) => l.objects.some((o) => o.type === "text" && o.bindKey === "title")));
    void title;
  });

  it("publish is not a silent success in the pure apply path", () => {
    const result = applyCommand(docOf(), { op: "publish", name: "x" });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "unsupported");
  });

  it("returns not_found for missing ids", () => {
    const result = applyCommand(docOf(), { op: "updateObject", id: "missing", patch: { x: 1 } });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "not_found");
  });

  it("reorders layers", () => {
    const start = docOf();
    start.layers.push(makeLayer("vector", "圖層 2"));
    const a = start.layers[0]!.id;
    const result = applyCommand(start, { op: "reorderLayer", layerId: a, dir: 1 });
    assert.equal(result.ok, true);
    assert.equal(result.doc?.layers[1]?.id, a);
  });

  it("keeps summaries for MCP", () => {
    const start = docOf();
    const result = applyCommand(start, { op: "moveObjects", ids: ["r1"], dx: 1, dy: 0 });
    assert.match(result.before, /測試稿/);
    assert.match(result.after, /測試稿/);
    assert.ok(result.affectedIds.includes("r1"));
  });
});

describe("parseAndApply", () => {
  it("wraps parse errors as command results", () => {
    const result = parseAndApply(docOf(), { op: "nope" });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "invalid");
  });
});

describe("runCommand effects", () => {
  it("publish with an effect records a real id", async () => {
    const result = await runCommand(docOf(), { op: "publish", name: "卡片" }, {}, {
      publish: async (name) => ({ id: "pub1", name }),
    });
    assert.equal(result.ok, true);
    assert.equal(result.result?.id, "pub1");
  });
  it("publish effect failure is not reported as success", async () => {
    const result = await runCommand(docOf(), { op: "publish" }, {}, {
      publish: async () => {
        throw new Error("資料庫寫入失敗");
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "io");
    assert.match(result.error?.message ?? "", /資料庫/);
  });
  it("importSite without meta uses fetchSite", async () => {
    const result = await runCommand(docOf(), { op: "importSite", url: "https://example.com" }, {}, {
      fetchSite: async (url) => ({
        url,
        title: "Fetched",
        description: "From net",
        themeColor: "#112233",
        headings: [],
        colors: ["#112233"],
      }),
    });
    assert.equal(result.ok, true);
    assert.ok(result.doc?.artboards?.some((b) => (b.sourceUrl ?? "").replace(/\/$/, "") === "https://example.com"));
  });
  it("importSite fetch failure is honest", async () => {
    const result = await runCommand(docOf(), { op: "importSite", url: "https://example.com" }, {}, {
      fetchSite: async () => {
        throw new Error("連線逾時");
      },
    });
    assert.equal(result.ok, false);
    assert.equal(result.error?.code, "io");
    assert.equal(result.error?.message, "連線逾時");
  });
});

describe("site extract", () => {
  it("blocks private urls", () => {
    assert.equal(publicHttpUrl("http://127.0.0.1/").ok, false);
    assert.equal(publicHttpUrl("http://192.168.0.5/").ok, false);
    assert.equal(publicHttpUrl("ftp://example.com").ok, false);
    assert.equal(publicHttpUrl("https://example.com/path").ok, true);
  });
  it("reads title and theme color from html", () => {
    const html = `<html><head><title>Folio & Co</title><meta name="theme-color" content="#aabbcc"><meta name="description" content="Hello"></head><body><h1>Head</h1></body></html>`;
    const site = extractSite(html, "https://folio.example");
    assert.equal(site.title, "Folio & Co");
    assert.equal(site.themeColor, "#aabbcc");
    assert.equal(site.description, "Hello");
    assert.ok(site.headings.includes("Head"));
  });
});

describe("summarize", () => {
  it("mentions boards and objects", () => {
    assert.match(summarizeDoc(docOf()), /畫板/);
  });
});

describe("group child identity", () => {
  it("preserves child ids inside the group", () => {
    const start = docOf([
      makeRect({ id: "a", name: "A", x: 0, y: 0, width: 10, height: 10 }),
      makeRect({ id: "b", name: "B", x: 20, y: 0, width: 10, height: 10 }),
    ]);
    const grouped = applyCommand(start, { op: "groupObjects", ids: ["a", "b"] });
    const g = findObject(grouped.doc!, grouped.selectIds![0]!)!.obj as GroupObj;
    assert.deepEqual(g.children.map((c) => c.id).sort(), ["a", "b"]);
  });
});

const TINY_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";

describe("image assets", () => {
  it("addImage works on a legacy document without assets", () => {
    const start = docOf([]);
    assert.equal(start.assets, undefined);
    const added = applyCommand(start, {
      op: "addImage",
      asset: {
        id: "as1",
        name: "點",
        kind: "raster",
        mime: "image/png",
        width: 1,
        height: 1,
        preview: TINY_PNG,
        source: "upload",
        createdAt: 1,
      },
    });
    assert.equal(added.ok, true);
    assert.equal(added.doc?.assets?.length, 1);
    const obj = added.doc!.layers[0]!.objects.find((o) => o.type === "image");
    assert.ok(obj);
    assert.equal(obj?.type, "image");
    if (obj?.type === "image") {
      assert.equal(obj.assetId, "as1");
      assert.ok(Math.abs(obj.width / obj.height - 1) < 0.01);
    }
  });

  it("replaceImage keeps rotation and resets crop", () => {
    const start = docOf([]);
    const first = applyCommand(start, {
      op: "addImage",
      asset: { id: "as1", name: "a", kind: "raster", mime: "image/png", width: 100, height: 50, preview: TINY_PNG, source: "upload", createdAt: 1 },
    });
    const img = first.doc!.layers[0]!.objects.find((o) => o.type === "image")!;
    const rotated = applyCommand(first.doc!, { op: "updateObject", id: img.id, patch: { rotation: 15, crop: { x: 0.1, y: 0.1, width: 0.5, height: 0.5 } } });
    const replaced = applyCommand(rotated.doc!, {
      op: "replaceImage",
      id: img.id,
      asset: { id: "as2", name: "b", kind: "raster", mime: "image/png", width: 50, height: 100, preview: TINY_PNG, source: "upload", createdAt: 2 },
    });
    const next = findObject(replaced.doc!, img.id)!.obj;
    assert.equal(next.type, "image");
    if (next.type === "image") {
      assert.equal(next.rotation, 15);
      assert.equal(next.assetId, "as2");
      assert.equal(next.crop, undefined);
      assert.ok(Math.abs(next.width / next.height - 0.5) < 0.05);
    }
  });

  it("deleteAsset strips canvas objects", () => {
    const start = docOf([]);
    const added = applyCommand(start, {
      op: "addImage",
      asset: { id: "as1", name: "a", kind: "raster", mime: "image/png", width: 10, height: 10, preview: TINY_PNG, source: "upload", createdAt: 1 },
    });
    const gone = applyCommand(added.doc!, { op: "deleteAsset", id: "as1" });
    assert.equal(gone.ok, true);
    assert.equal(gone.doc?.assets?.length, 0);
    assert.equal(gone.doc?.layers[0]!.objects.some((o) => o.type === "image"), false);
  });
});

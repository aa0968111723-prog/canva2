import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeLayer } from "@/lib/documents/factory";
import type { FolioDoc } from "@/lib/documents/types";
import {
  composeCrop,
  cropIsFull,
  cutoutFlatBackground,
  iconToAsset,
  normalizeCrop,
  purgeAssetFromDoc,
  recolorSvg,
  searchIcons,
  uniqueSvgColors,
} from "@/lib/design/assets";
import { makeImage } from "@/lib/documents/factory";

function docOf(): FolioDoc {
  const now = 1;
  return {
    id: "d",
    name: "t",
    width: 400,
    height: 400,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [makeLayer("vector", "圖層 1")],
    createdAt: now,
    updatedAt: now,
    openedAt: now,
  };
}

describe("assets helpers", () => {
  it("searches built-in icons in Traditional Chinese", () => {
    const hits = searchIcons("愛心");
    assert.ok(hits.some((i) => i.id === "heart"));
    assert.ok(searchIcons("").length >= 8);
  });

  it("recolors svg hex and lists unique colors", () => {
    const svg = `<svg><path stroke="#161618"/><path fill="#c45c5c"/></svg>`;
    const colors = uniqueSvgColors(svg);
    assert.deepEqual(colors.sort(), ["#161618", "#c45c5c"].sort());
    const next = recolorSvg(svg, { "#161618": "#ffffff" });
    assert.match(next, /#ffffff/);
    assert.match(next, /#c45c5c/);
  });

  it("normalizes crop and composes a second crop", () => {
    const full = normalizeCrop();
    assert.equal(cropIsFull(full), true);
    const composed = composeCrop({ x: 0.2, y: 0.2, width: 0.6, height: 0.6 }, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    assert.ok(Math.abs(composed.x - 0.35) < 0.02);
    assert.ok(composed.width < 0.4);
  });

  it("cutout clears a flat corner color and skips mixed corners", () => {
    const w = 4;
    const h = 4;
    const flat = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < flat.length; i += 4) {
      flat[i] = 255;
      flat[i + 1] = 0;
      flat[i + 2] = 0;
      flat[i + 3] = 255;
    }
    flat[20] = 0;
    flat[21] = 0;
    flat[22] = 255;
    flat[23] = 255;
    const a = cutoutFlatBackground(flat, w, h);
    assert.equal(a.applied, true);
    assert.equal(a.pixels[3], 0);
    assert.equal(a.pixels[23], 255);
    const mixed = new Uint8ClampedArray(flat);
    mixed[0] = 0;
    mixed[1] = 255;
    mixed[2] = 0;
    const b = cutoutFlatBackground(mixed, w, h);
    assert.equal(b.applied, false);
  });

  it("purgeAssetFromDoc removes canvas objects and the asset", () => {
    const doc = docOf();
    const asset = iconToAsset(searchIcons("星星")[0]!);
    doc.assets = [asset];
    doc.layers[0]!.objects = [makeImage({ id: "im1", x: 0, y: 0, width: 40, height: 40, assetId: asset.id })];
    const next = purgeAssetFromDoc(doc, asset.id);
    assert.equal(next.assets?.length, 0);
    assert.equal(next.layers[0]!.objects.length, 0);
  });
});

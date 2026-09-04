import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeGroup, makeImage, makePolygon, makeRect, makeText } from "@/lib/documents/factory";
import { artboardToSvg } from "@/lib/editor/svg";

describe("svg export", () => {
  it("emits polygon points, not a stand-in rect", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const poly = makePolygon({ id: "p", x: 10, y: 10, width: 40, height: 40, sides: 3, star: false, artboardId: doc.artboards?.[0]?.id });
    doc.layers[0]!.objects = [poly];
    const svg = artboardToSvg(doc, doc.artboards?.[0]?.id);
    assert.match(svg, /<polygon /);
    assert.doesNotMatch(svg, /<rect x="10"/);
  });

  it("walks group children", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const child = makeRect({ id: "c", x: 8, y: 8, width: 12, height: 12, artboardId: doc.artboards?.[0]?.id });
    const g = makeGroup([child], { id: "g", artboardId: doc.artboards?.[0]?.id });
    doc.layers[0]!.objects = [g];
    const svg = artboardToSvg(doc, doc.artboards?.[0]?.id);
    assert.match(svg, /<g /);
    assert.match(svg, /<rect /);
  });

  it("text uses hanging baseline so it matches the canvas", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const t = makeText({ id: "tx", x: 4, y: 6, text: "Hi", artboardId: doc.artboards?.[0]?.id });
    doc.layers[0]!.objects = [t];
    const svg = artboardToSvg(doc, doc.artboards?.[0]?.id);
    assert.match(svg, /dominant-baseline="hanging"/);
  });

  it("exports images as href with clip", () => {
    const doc = createDoc({ name: "t", width: 200, height: 200, dpi: 72, unit: "px" });
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    doc.assets = [
      { id: "as1", name: "點", kind: "raster", mime: "image/png", width: 1, height: 1, preview: png, source: "upload", createdAt: 1 },
    ];
    doc.layers[0]!.objects = [makeImage({ id: "im", x: 4, y: 6, width: 20, height: 10, assetId: "as1", artboardId: doc.artboards?.[0]?.id })];
    const svg = artboardToSvg(doc, doc.artboards?.[0]?.id);
    assert.match(svg, /<image /);
    assert.match(svg, /clipPath/);
  });
});

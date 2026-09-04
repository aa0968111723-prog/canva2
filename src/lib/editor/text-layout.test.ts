import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { makeText } from "@/lib/documents/factory";
import { objBounds, resizeObj } from "@/lib/editor/geometry";
import {
  estimateTextWidth,
  isAutoHeight,
  layoutText,
  layoutTextObj,
  panToRevealBox,
  textOverflows,
} from "@/lib/editor/text-layout";

describe("text layout", () => {
  it("wraps CJK, English, and numbers without splitting a price", () => {
    const mixed = layoutText({
      text: "Hello 世界 NT$1,280 與 ABC",
      width: 80,
      fontFamily: "Instrument Sans",
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: "left",
    });
    assert.ok(mixed.lines.length >= 3);
    assert.ok(mixed.lines.some((l) => l.text.includes("NT$1,280")));
    const cjk = layoutText({
      text: "繁體中文混排",
      width: 32,
      fontFamily: "Instrument Sans",
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.2,
      letterSpacing: 0,
      align: "left",
    });
    assert.ok(cjk.lines.length >= 2);
    assert.equal(cjk.lines.every((l) => estimateTextWidth(l.text, 16) <= 32 + 1), true);
  });

  it("honors hard breaks, lists, and paragraph spacing", () => {
    const listed = layoutText({
      text: "甲\n乙",
      width: 200,
      fontFamily: "Instrument Sans",
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1,
      letterSpacing: 0,
      paragraphSpacing: 8,
      align: "left",
      list: "bullet",
    });
    assert.equal(listed.lines[0]?.mark, "• ");
    assert.equal(listed.lines[1]?.mark, "• ");
    assert.equal(listed.lines[1]?.y, 16 + 8);
    const numbered = layoutText({
      text: "一\n二",
      width: 200,
      fontFamily: "Instrument Sans",
      fontSize: 12,
      fontWeight: 500,
      lineHeight: 1,
      letterSpacing: 0,
      align: "left",
      list: "number",
    });
    assert.equal(numbered.lines[1]?.mark, "2. ");
  });

  it("auto height grows, fixed height clips and flags overflow", () => {
    const auto = makeText({ x: 0, y: 0, text: "一行\n二行\n三行", width: 200, fontSize: 20, lineHeight: 1 });
    assert.equal(isAutoHeight(auto), true);
    assert.equal(layoutTextObj(auto).height, 60);
    const fixed = makeText({
      x: 0,
      y: 0,
      text: "一行\n二行\n三行",
      width: 200,
      fontSize: 20,
      lineHeight: 1,
      autoHeight: false,
      height: 24,
    });
    const laid = layoutTextObj(fixed);
    assert.equal(laid.overflow, true);
    assert.ok(laid.clipped >= 1);
    assert.equal(textOverflows(fixed), true);
    assert.equal(objBounds(fixed).height, 24);
  });

  it("legacy documents without new fields stay auto-height", () => {
    const obj = makeText({ x: 0, y: 0, text: "Hi", width: 240, fontSize: 24, lineHeight: 1.2 });
    assert.equal(obj.autoHeight, undefined);
    assert.equal(obj.height, undefined);
    assert.equal(isAutoHeight(obj), true);
    assert.ok(objBounds(obj).height > 0);
  });

  it("east handle changes wrap width without scaling type", () => {
    const obj = makeText({ x: 0, y: 0, text: "Hello", width: 200, fontSize: 24, lineHeight: 1.2 });
    const next = resizeObj(obj, "e", { x: 120, y: 10 }, false);
    assert.equal(next.type, "text");
    if (next.type !== "text") return;
    assert.equal(next.fontSize, 24);
    assert.ok(next.width < 200);
    assert.equal(isAutoHeight(next), true);
  });

  it("south handle locks a fixed height", () => {
    const obj = makeText({ x: 0, y: 0, text: "Hello", width: 200, fontSize: 24, lineHeight: 1 });
    const next = resizeObj(obj, "s", { x: 100, y: 80 }, false);
    assert.equal(next.type, "text");
    if (next.type !== "text") return;
    assert.equal(next.autoHeight, false);
    assert.equal(next.fontSize, 24);
    assert.ok((next.height ?? 0) >= 24);
  });

  it("pans a covered box into view without moving an already visible one", () => {
    const moved = panToRevealBox({ x: 0, y: 400, width: 100, height: 40 }, { zoom: 1, panX: 0, panY: 0 }, 200, 200, 16);
    assert.ok(moved);
    assert.ok((moved?.panY ?? 0) < 0);
    const still = panToRevealBox({ x: 40, y: 40, width: 40, height: 20 }, { zoom: 1, panX: 0, panY: 0 }, 400, 400, 16);
    assert.equal(still, null);
  });
});

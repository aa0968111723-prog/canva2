import type { Fill, TextObj } from "@/lib/documents/types";

export type TextListKind = "none" | "bullet" | "number";

export type TextLayoutLine = {
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  paraIndex: number;
  mark: string;
};

export type TextLayout = {
  lines: TextLayoutLine[];
  width: number;
  height: number;
  contentHeight: number;
  overflow: boolean;
  clipped: number;
};

export type TextLayoutInput = {
  text: string;
  width: number;
  height?: number;
  autoHeight?: boolean;
  fontFamily: string;
  fontSize: number;
  fontWeight: number;
  lineHeight: number;
  letterSpacing: number;
  paragraphSpacing?: number;
  align: "left" | "center" | "right";
  list?: TextListKind;
};

const CJK =
  /[\u3400-\u9fff\uf900-\ufaff\u3040-\u30ff\uac00-\ud7af\uff00-\uffef\u3000-\u303f]/;
const CLOSING = /[）)」』》】〉，。、．！？；：,.!?;:\u3001\u3002]/;
const OPENING = /[（「『《【〈(]/;
const ASCII_WORD = /[A-Za-z0-9#$%&*,+\-./:=@\\_]+/;

export function isAutoHeight(obj: Pick<TextObj, "autoHeight" | "height">): boolean {
  if (obj.autoHeight === false) return false;
  if (obj.autoHeight === true) return true;
  return obj.height == null || obj.height <= 0;
}

export function listOf(obj: Pick<TextObj, "list">): TextListKind {
  return obj.list === "bullet" || obj.list === "number" ? obj.list : "none";
}

export function estimateCharWidth(ch: string, fontSize: number): number {
  if (!ch) return 0;
  if (ch === " " || ch === "\t") return fontSize * 0.33;
  const code = ch.codePointAt(0) ?? 0;
  if (code < 0x7f) return fontSize * 0.56;
  if (CJK.test(ch) || (code >= 0xff00 && code <= 0xffef)) return fontSize;
  if (code >= 0x2000 && code <= 0x206f) return fontSize * 0.4;
  return fontSize * 0.72;
}

export function estimateTextWidth(text: string, fontSize: number, letterSpacing = 0): number {
  if (!text) return 0;
  let w = 0;
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    w += estimateCharWidth(chars[i]!, fontSize);
    if (i < chars.length - 1) w += letterSpacing;
  }
  return w;
}

export type WidthFn = (text: string) => number;

export function widthFnFor(fontSize: number, letterSpacing: number): WidthFn {
  return (text) => estimateTextWidth(text, fontSize, letterSpacing);
}

function tokenize(text: string): string[] {
  const out: string[] = [];
  let i = 0;
  while (i < text.length) {
    const ch = text[i]!;
    if (ch === "\n") {
      out.push("\n");
      i += 1;
      continue;
    }
    if (ch === " " || ch === "\t") {
      let j = i + 1;
      while (j < text.length && (text[j] === " " || text[j] === "\t")) j += 1;
      out.push(text.slice(i, j));
      i = j;
      continue;
    }
    if (CJK.test(ch) || OPENING.test(ch) || CLOSING.test(ch)) {
      out.push(ch);
      i += 1;
      continue;
    }
    const rest = text.slice(i);
    const word = rest.match(ASCII_WORD);
    if (word && word.index === 0) {
      out.push(word[0]);
      i += word[0].length;
      continue;
    }
    out.push(ch);
    i += 1;
  }
  return out;
}

function markFor(list: TextListKind, paraIndex: number): string {
  if (list === "bullet") return "• ";
  if (list === "number") return `${paraIndex + 1}. `;
  return "";
}

function lineX(align: TextLayoutInput["align"], boxW: number, lineW: number, indent: number): number {
  const inner = Math.max(0, boxW - indent);
  if (align === "center") return indent + Math.max(0, (inner - lineW) / 2);
  if (align === "right") return indent + Math.max(0, inner - lineW);
  return indent;
}

export function layoutText(input: TextLayoutInput, measure?: WidthFn): TextLayout {
  const fontSize = Math.max(1, input.fontSize || 12);
  const leading = Math.max(0.8, input.lineHeight || 1.2);
  const lineH = fontSize * leading;
  const boxW = Math.max(8, input.width || 8);
  const paraGap = Math.max(0, input.paragraphSpacing ?? 0);
  const list = input.list === "bullet" || input.list === "number" ? input.list : "none";
  const widthOf = measure ?? widthFnFor(fontSize, input.letterSpacing ?? 0);
  const paragraphs = (input.text ?? "").split("\n");
  const lines: TextLayoutLine[] = [];
  let y = 0;

  paragraphs.forEach((para, paraIndex) => {
    const mark = markFor(list, paraIndex);
    const indent = mark ? widthOf(mark) : 0;
    const maxW = Math.max(fontSize * 0.5, boxW - indent);
    const tokens = tokenize(para);
    let current = "";

    const flush = (forceEmpty = false) => {
      if (!current && !forceEmpty) return;
      const w = current ? widthOf(current) : 0;
      lines.push({
        text: current,
        x: lineX(input.align, boxW, w, indent),
        y,
        width: w,
        height: lineH,
        paraIndex,
        mark: lines.some((l) => l.paraIndex === paraIndex) ? "" : mark,
      });
      y += lineH;
      current = "";
    };

    if (!tokens.length) {
      flush(true);
    } else {
      for (const tok of tokens) {
        if (tok === "\n") {
          flush(true);
          continue;
        }
        const next = current + tok;
        const nextW = widthOf(next);
        if (current && nextW > maxW + 0.01) {
          if (CLOSING.test(tok) && current) {
            current = next;
            continue;
          }
          flush();
          const piece = tok.replace(/^\s+/, "");
          if (!piece) continue;
          if (widthOf(piece) > maxW + 0.01 && [...piece].length > 1) {
            for (const ch of piece) {
              const attempt = current + ch;
              if (current && widthOf(attempt) > maxW + 0.01) flush();
              current += ch;
            }
          } else {
            current = piece;
          }
        } else {
          current = next;
        }
      }
      flush(true);
    }
    if (paraIndex < paragraphs.length - 1) y += paraGap;
  });

  if (!lines.length) {
    lines.push({ text: "", x: 0, y: 0, width: 0, height: lineH, paraIndex: 0, mark: markFor(list, 0) });
    y = lineH;
  }

  const contentHeight = Math.max(lineH, y);
  const auto = input.autoHeight !== false && (input.height == null || input.height <= 0);
  const boxH = auto ? contentHeight : Math.max(lineH, input.height ?? contentHeight);
  let clipped = 0;
  const visible: TextLayoutLine[] = [];
  for (const ln of lines) {
    if (!auto && ln.y + ln.height - 0.5 > boxH) {
      clipped += 1;
      continue;
    }
    visible.push(ln);
  }
  return {
    lines: visible,
    width: boxW,
    height: boxH,
    contentHeight,
    overflow: clipped > 0 || (!auto && contentHeight > boxH + 0.5),
    clipped,
  };
}

export function layoutTextObj(obj: TextObj, text = obj.text, measure?: WidthFn): TextLayout {
  return layoutText(
    {
      text,
      width: obj.width,
      height: obj.height,
      autoHeight: isAutoHeight(obj),
      fontFamily: obj.fontFamily,
      fontSize: obj.fontSize,
      fontWeight: obj.fontWeight,
      lineHeight: obj.lineHeight,
      letterSpacing: obj.letterSpacing,
      paragraphSpacing: obj.paragraphSpacing ?? 0,
      align: obj.align,
      list: listOf(obj),
    },
    measure,
  );
}

export function textBoxHeight(obj: TextObj): number {
  if (!isAutoHeight(obj) && obj.height && obj.height > 0) return obj.height;
  return layoutTextObj(obj).height;
}

export function textOverflows(obj: TextObj): boolean {
  return layoutTextObj(obj).overflow;
}

export function boxFillOf(obj: TextObj): Fill | null {
  const fill = obj.boxFill;
  if (!fill || fill.kind === "none") return null;
  return fill;
}

export function panToRevealBox(
  box: { x: number; y: number; width: number; height: number },
  view: { zoom: number; panX: number; panY: number },
  cssW: number,
  cssH: number,
  pad = 16,
): { panX: number; panY: number } | null {
  const zoom = view.zoom || 1;
  const top = box.y * zoom + view.panY;
  const left = box.x * zoom + view.panX;
  const bottom = top + Math.max(8, box.height) * zoom;
  const right = left + Math.max(8, box.width) * zoom;
  let panX = view.panX;
  let panY = view.panY;
  if (bottom > cssH - pad) panY -= bottom - (cssH - pad);
  if (top + (panY - view.panY) < pad) panY += pad - (top + (panY - view.panY));
  if (right > cssW - pad) panX -= right - (cssW - pad);
  if (left + (panX - view.panX) < pad) panX += pad - (left + (panX - view.panX));
  if (Math.abs(panX - view.panX) < 0.5 && Math.abs(panY - view.panY) < 0.5) return null;
  return { panX, panY };
}

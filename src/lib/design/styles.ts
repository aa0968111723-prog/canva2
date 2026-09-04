import type { FolioDoc, TextObj, TextStyle, VecObj } from "@/lib/documents/types";
import { uid } from "@/lib/utils";
import { mapTree } from "@/lib/design/tokens";

export function defaultSystemStyles(): TextStyle[] {
  return [
    {
      id: "style-display",
      name: "Display",
      fontFamily: "Instrument Sans",
      fontSize: 48,
      fontWeight: 600,
      lineHeight: 1.1,
      letterSpacing: -0.4,
      color: "#161618",
      fillTokenId: "ink",
    },
    {
      id: "style-title",
      name: "Title",
      fontFamily: "Instrument Sans",
      fontSize: 24,
      fontWeight: 600,
      lineHeight: 1.2,
      letterSpacing: 0,
      color: "#161618",
      fillTokenId: "ink",
    },
    {
      id: "style-body",
      name: "Body",
      fontFamily: "Instrument Sans",
      fontSize: 16,
      fontWeight: 500,
      lineHeight: 1.4,
      letterSpacing: 0,
      color: "#161618",
      fillTokenId: "ink",
    },
    {
      id: "style-caption",
      name: "Caption",
      fontFamily: "Instrument Sans",
      fontSize: 12,
      fontWeight: 500,
      lineHeight: 1.35,
      letterSpacing: 0.2,
      color: "#8a909a",
      fillTokenId: "muted",
    },
  ];
}

export function mergeSystemStyles(existing: TextStyle[] | undefined): { styles: TextStyle[]; added: TextStyle[] } {
  const list = [...(existing ?? [])];
  const added: TextStyle[] = [];
  for (const s of defaultSystemStyles()) {
    if (list.some((x) => x.id === s.id || x.name === s.name)) continue;
    list.push(s);
    added.push(s);
  }
  return { styles: list, added };
}

export function styleFromText(obj: TextObj, name: string): TextStyle {
  const fillTokenId = obj.fillTokenId;
  const color = obj.fill.kind === "solid" ? obj.fill.color : undefined;
  return {
    id: `style-${uid().slice(0, 8)}`,
    name,
    fontFamily: obj.fontFamily,
    fontSize: obj.fontSize,
    fontWeight: obj.fontWeight,
    lineHeight: obj.lineHeight,
    letterSpacing: obj.letterSpacing,
    align: obj.align,
    color,
    fillTokenId,
    paragraphSpacing: obj.paragraphSpacing,
    list: obj.list,
  };
}

export function applyTextStyle(obj: VecObj, style: TextStyle, doc?: FolioDoc): VecObj {
  if (obj.type !== "text") return obj;
  const token = style.fillTokenId ? doc?.tokens?.find((t) => t.id === style.fillTokenId) : null;
  const color = token?.kind === "color" ? token.value : style.color;
  return {
    ...obj,
    fontFamily: style.fontFamily,
    fontSize: style.fontSize,
    fontWeight: style.fontWeight,
    lineHeight: style.lineHeight,
    letterSpacing: style.letterSpacing,
    align: style.align ?? obj.align,
    styleId: style.id,
    fillTokenId: style.fillTokenId ?? obj.fillTokenId,
    fill: color ? { kind: "solid", color, opacity: obj.fill.kind === "solid" ? obj.fill.opacity : 1 } : obj.fill,
    paragraphSpacing: style.paragraphSpacing ?? obj.paragraphSpacing,
    list: style.list ?? obj.list,
  };
}

export function styleUsages(doc: FolioDoc, styleId: string): { id: string; name: string }[] {
  const out: { id: string; name: string }[] = [];
  for (const l of doc.layers) {
    const visit = (list: VecObj[]) => {
      for (const o of list) {
        if (o.type === "text" && o.styleId === styleId) out.push({ id: o.id, name: o.name });
        if (o.type === "group") visit(o.children);
      }
    };
    visit(l.objects);
  }
  return out;
}

export function reapplyStyle(doc: FolioDoc, style: TextStyle): FolioDoc {
  return {
    ...doc,
    layers: doc.layers.map((l) => ({
      ...l,
      objects: mapTree(l.objects, (o) => (o.type === "text" && o.styleId === style.id ? applyTextStyle(o, style, doc) : o)),
    })),
  };
}

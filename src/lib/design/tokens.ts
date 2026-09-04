import type { DesignToken, DropShadow, Fill, FolioDoc, Layer, TextStyle, TokenKind, VecObj } from "@/lib/documents/types";
import { walkObjects } from "@/lib/commands/walk";
import { normalizeHex, parseShadow, parseTypeValue } from "@/lib/design/color";

export const TOKEN_KIND_LABEL: Record<TokenKind, string> = {
  color: "顏色",
  font: "字體",
  type: "字級",
  spacing: "間距",
  radius: "圓角",
  shadow: "陰影",
};

export const TOKEN_KINDS: TokenKind[] = ["color", "font", "type", "spacing", "radius", "shadow"];

export function defaultSystemTokens(): DesignToken[] {
  return [
    { id: "ink", name: "墨色", kind: "color", value: "#161618" },
    { id: "paper", name: "紙色", kind: "color", value: "#f3f1ec" },
    { id: "steel", name: "鋼色", kind: "color", value: "#c5ccd6" },
    { id: "muted", name: "次要", kind: "color", value: "#8a909a" },
    { id: "danger", name: "危險", kind: "color", value: "#c45c5c" },
    { id: "font-sans", name: "Sans", kind: "font", value: "Instrument Sans" },
    { id: "font-mono", name: "Mono", kind: "font", value: "IBM Plex Mono" },
    { id: "type-display", name: "Display", kind: "type", value: "48,1.1,600,Instrument Sans" },
    { id: "type-title", name: "Title", kind: "type", value: "24,1.2,600,Instrument Sans" },
    { id: "type-body", name: "Body", kind: "type", value: "16,1.4,500,Instrument Sans" },
    { id: "type-caption", name: "Caption", kind: "type", value: "12,1.35,500,Instrument Sans" },
    { id: "space-1", name: "4", kind: "spacing", value: "4" },
    { id: "space-2", name: "8", kind: "spacing", value: "8" },
    { id: "space-3", name: "12", kind: "spacing", value: "12" },
    { id: "space-4", name: "16", kind: "spacing", value: "16" },
    { id: "space-5", name: "24", kind: "spacing", value: "24" },
    { id: "space-6", name: "40", kind: "spacing", value: "40" },
    { id: "radius-none", name: "無", kind: "radius", value: "0" },
    { id: "radius-sm", name: "小", kind: "radius", value: "6" },
    { id: "radius-md", name: "中", kind: "radius", value: "12" },
    { id: "radius-lg", name: "大", kind: "radius", value: "24" },
    { id: "shadow-soft", name: "柔和", kind: "shadow", value: "0,8,24,#161618,0.2" },
  ];
}

export function mergeSystemTokens(existing: DesignToken[] | undefined): { tokens: DesignToken[]; added: DesignToken[] } {
  const list = [...(existing ?? [])];
  const added: DesignToken[] = [];
  for (const t of defaultSystemTokens()) {
    if (list.some((x) => x.id === t.id || x.name === t.name)) continue;
    list.push(t);
    added.push(t);
  }
  return { tokens: list, added };
}

export function colorTokenValues(doc: FolioDoc): string[] {
  return (doc.tokens ?? [])
    .filter((t) => t.kind === "color")
    .map((t) => normalizeHex(t.value))
    .filter((v): v is string => !!v);
}

export function fillHex(fill: Fill): string | null {
  if (fill.kind === "solid") return normalizeHex(fill.color);
  if (fill.kind === "linear" || fill.kind === "radial") return normalizeHex(fill.stops[0]?.color ?? "");
  return null;
}

export type TokenUsage = { id: string; name: string; type: string; via: "bind" | "value" };

export function tokenUsages(doc: FolioDoc, token: DesignToken): TokenUsage[] {
  const out: TokenUsage[] = [];
  const hex = token.kind === "color" ? normalizeHex(token.value) : null;
  walkObjects(doc, (h) => {
    const o = h.obj;
    if (o.fillTokenId === token.id || o.strokeTokenId === token.id || o.radiusTokenId === token.id || o.shadowTokenId === token.id) {
      out.push({ id: o.id, name: o.name, type: o.type, via: "bind" });
      return;
    }
    if (o.type === "text" && o.styleId) {
      const st = doc.styles?.find((s) => s.id === o.styleId);
      if (st?.fillTokenId === token.id) {
        out.push({ id: o.id, name: o.name, type: o.type, via: "bind" });
        return;
      }
    }
    if (hex && token.kind === "color") {
      const fill = fillHex(o.fill);
      const stroke = normalizeHex(o.stroke.color);
      if (fill === hex || stroke === hex) out.push({ id: o.id, name: o.name, type: o.type, via: "value" });
    }
    if (token.kind === "font" && o.type === "text" && o.fontFamily === token.value) {
      out.push({ id: o.id, name: o.name, type: o.type, via: "value" });
    }
    if (token.kind === "radius" && o.type === "rect" && String(o.corner) === token.value) {
      out.push({ id: o.id, name: o.name, type: o.type, via: "value" });
    }
  });
  return out;
}

export function mapTree(objects: VecObj[], fn: (o: VecObj) => VecObj): VecObj[] {
  return objects.map((o) => {
    const next = fn(o);
    if (next.type === "group") return { ...next, children: mapTree(next.children, fn) };
    return next;
  });
}

export type TokenTarget = "fill" | "stroke" | "radius" | "shadow" | "font" | "type" | "auto";

export function resolveTokenTarget(token: DesignToken, target?: TokenTarget): Exclude<TokenTarget, "auto"> {
  if (target && target !== "auto") return target;
  if (token.kind === "radius") return "radius";
  if (token.kind === "shadow") return "shadow";
  if (token.kind === "font") return "font";
  if (token.kind === "type") return "type";
  return "fill";
}

function setSolid(obj: VecObj, color: string): VecObj {
  const opacity = obj.fill.kind === "solid" ? obj.fill.opacity : 1;
  return { ...obj, fill: { kind: "solid", color, opacity } };
}

export function applyTokenToObject(obj: VecObj, token: DesignToken, target: TokenTarget = "auto"): VecObj {
  const t = resolveTokenTarget(token, target);
  if (t === "fill" && token.kind === "color") {
    return { ...setSolid(obj, token.value), fillTokenId: token.id };
  }
  if (t === "stroke" && token.kind === "color") {
    return {
      ...obj,
      strokeTokenId: token.id,
      stroke: { ...obj.stroke, color: token.value, width: obj.stroke.width || 1 },
    };
  }
  if (t === "radius" && obj.type === "rect") {
    const n = Number(token.value);
    return { ...obj, corner: Number.isFinite(n) ? Math.max(0, n) : obj.corner, radiusTokenId: token.id };
  }
  if (t === "shadow") {
    const shadow = token.kind === "shadow" ? parseShadow(token.value) : null;
    if (!shadow) return obj;
    return { ...obj, shadow, shadowTokenId: token.id };
  }
  if (obj.type !== "text") return obj;
  if (t === "font" && token.kind === "font") {
    return { ...obj, fontFamily: token.value, fontTokenId: token.id };
  }
  if (t === "type") {
    const parsed = parseTypeValue(token.value);
    if (!parsed) return obj;
    return {
      ...obj,
      fontSize: parsed.fontSize,
      lineHeight: parsed.lineHeight,
      fontWeight: parsed.fontWeight,
      fontFamily: parsed.fontFamily ?? obj.fontFamily,
      typeTokenId: token.id,
    };
  }
  return obj;
}

function hexOf(value: string) {
  return value.toLowerCase();
}

function replaceFillColor(fill: Fill, from: string, to: string): Fill {
  if (fill.kind === "solid" && fill.color.toLowerCase() === from) return { ...fill, color: to };
  if ((fill.kind === "linear" || fill.kind === "radial") && fill.stops.some((s) => s.color.toLowerCase() === from)) {
    return { ...fill, stops: fill.stops.map((s) => (s.color.toLowerCase() === from ? { ...s, color: to } : s)) };
  }
  return fill;
}

export function propagateTokenChange(
  doc: FolioDoc,
  token: DesignToken,
  prev: DesignToken | null,
  replaceUsage: boolean,
): { layers: Layer[]; styles: TextStyle[]; affected: string[] } {
  const affected: string[] = [token.id];
  const from = prev ? hexOf(prev.value) : "";
  const to = token.value;
  const layers = doc.layers.map((l) => ({
    ...l,
    objects: mapTree(l.objects, (o) => {
      let next = o;
      let changed = false;
      if (token.kind === "color") {
        if (o.fillTokenId === token.id) {
          next = setSolid(next, token.value);
          changed = true;
        }
        if (o.strokeTokenId === token.id) {
          next = { ...next, stroke: { ...next.stroke, color: token.value } };
          changed = true;
        }
        if (replaceUsage && prev && from && from !== hexOf(to)) {
          const fill = replaceFillColor(next.fill, from, to);
          const stroke = next.stroke.color.toLowerCase() === from ? { ...next.stroke, color: to } : next.stroke;
          if (fill !== next.fill || stroke !== next.stroke) {
            next = { ...next, fill, stroke };
            changed = true;
          }
        }
      }
      if (token.kind === "radius" && next.type === "rect" && next.radiusTokenId === token.id) {
        const n = Number(token.value);
        if (Number.isFinite(n)) {
          next = { ...next, corner: Math.max(0, n) };
          changed = true;
        }
      }
      if (token.kind === "shadow" && next.shadowTokenId === token.id) {
        const shadow = parseShadow(token.value);
        if (shadow) {
          next = { ...next, shadow };
          changed = true;
        }
      }
      if (token.kind === "font" && next.type === "text") {
        if (prev && next.fontFamily === prev.value) {
          next = { ...next, fontFamily: token.value };
          changed = true;
        }
      }
      if (token.kind === "type" && next.type === "text" && prev) {
        const oldT = parseTypeValue(prev.value);
        if (oldT && next.fontSize === oldT.fontSize && next.fontWeight === oldT.fontWeight) {
          const parsed = parseTypeValue(token.value);
          if (parsed) {
            next = {
              ...next,
              fontSize: parsed.fontSize,
              lineHeight: parsed.lineHeight,
              fontWeight: parsed.fontWeight,
              fontFamily: parsed.fontFamily ?? next.fontFamily,
            };
            changed = true;
          }
        }
      }
      if (changed) affected.push(next.id);
      return next;
    }),
  }));

  const styles = (doc.styles ?? []).map((s) => {
    let next = s;
    if (token.kind === "color" && s.fillTokenId === token.id) {
      next = { ...s, color: token.value };
      affected.push(s.id);
    }
    if (token.kind === "font" && prev && s.fontFamily === prev.value) {
      next = { ...s, fontFamily: token.value };
      affected.push(s.id);
    }
    if (token.kind === "type" && prev) {
      const oldT = parseTypeValue(prev.value);
      if (oldT && s.fontSize === oldT.fontSize && s.fontWeight === oldT.fontWeight) {
        const parsed = parseTypeValue(token.value);
        if (parsed) {
          next = {
            ...s,
            fontSize: parsed.fontSize,
            lineHeight: parsed.lineHeight,
            fontWeight: parsed.fontWeight,
            fontFamily: parsed.fontFamily ?? s.fontFamily,
          };
          affected.push(s.id);
        }
      }
    }
    return next;
  });

  return { layers, styles, affected: [...new Set(affected)] };
}

export function bindPalette(obj: VecObj, tokens: DesignToken[]): VecObj {
  const colors = tokens.filter((t) => t.kind === "color");
  const fill = fillHex(obj.fill);
  const stroke = normalizeHex(obj.stroke.color);
  let next = obj;
  if (fill && !obj.fillTokenId) {
    const tok = colors.find((t) => normalizeHex(t.value) === fill);
    if (tok) next = { ...next, fillTokenId: tok.id };
  }
  if (stroke && obj.stroke.width > 0 && !obj.strokeTokenId) {
    const tok = colors.find((t) => normalizeHex(t.value) === stroke);
    if (tok) next = { ...next, strokeTokenId: tok.id };
  }
  if (next.type === "rect" && !next.radiusTokenId && next.corner > 0) {
    const corner = next.corner;
    const tok = tokens.find((t) => t.kind === "radius" && Number(t.value) === corner);
    if (tok) next = { ...next, radiusTokenId: tok.id };
  }
  if (next.type === "group") return { ...next, children: next.children.map((c) => bindPalette(c, tokens)) };
  return next;
}

export function formatTokenPreview(token: DesignToken): string {
  if (token.kind === "color") return token.value;
  if (token.kind === "type") {
    const p = parseTypeValue(token.value);
    return p ? `${p.fontSize} / ${p.fontWeight}` : token.value;
  }
  if (token.kind === "shadow") {
    const s = parseShadow(token.value);
    return s ? `${s.dy} · ${s.blur}` : token.value;
  }
  return token.value;
}

export function shadowFromToken(token: DesignToken): DropShadow | null {
  if (token.kind !== "shadow") return null;
  return parseShadow(token.value);
}

import type { FolioCommand } from "@/lib/commands/types";
import { walkObjects } from "@/lib/commands/walk";
import { artboardSafeRect, framesOf } from "@/lib/documents/artboards";
import type { Artboard, FolioDoc, TextObj, VecObj } from "@/lib/documents/types";
import { distributeDeltas } from "@/lib/editor/arrange";
import { FONT_CHOICES } from "@/lib/editor/catalog";
import { objWorldBounds, type Bounds } from "@/lib/editor/geometry";
import { contrastRatio, nearerHex, normalizeHex } from "@/lib/design/color";
import { colorTokenValues, fillHex } from "@/lib/design/tokens";

export type AuditSeverity = "error" | "warn" | "info";

export type AuditKind =
  | "contrast"
  | "text-size"
  | "overflow"
  | "misalign"
  | "spacing"
  | "safe-area"
  | "pixel-res"
  | "missing-font"
  | "brand-drift";

export type AuditIssue = {
  id: string;
  kind: AuditKind;
  severity: AuditSeverity;
  title: string;
  detail: string;
  objectIds: string[];
  artboardId?: string | null;
  fix?: { label: string; commands: FolioCommand[] };
};

const KNOWN_FONTS = new Set<string>([...FONT_CHOICES.map((f) => f.id), "sans-serif", "serif", "monospace", "Instrument Sans", "IBM Plex Mono"]);

function inside(b: Bounds, f: Bounds, pad = 0.5) {
  return b.x >= f.x - pad && b.y >= f.y - pad && b.x + b.width <= f.x + f.width + pad && b.y + b.height <= f.y + f.height + pad;
}

function frameOf(doc: FolioDoc, artboardId: string | null | undefined): Artboard | null {
  const frames = framesOf(doc);
  if (artboardId) return frames.find((f) => f.id === artboardId) ?? null;
  return frames[0] ?? null;
}

function bgBehind(doc: FolioDoc, obj: VecObj, frame: { background: string }): string {
  let bg = normalizeHex(frame.background) ?? "#f3f1ec";
  const tb = objWorldBounds(obj);
  walkObjects(doc, (h) => {
    if (h.obj.id === obj.id) return;
    if (obj.artboardId && h.obj.artboardId && h.obj.artboardId !== obj.artboardId) return;
    if (h.obj.type === "text" || h.obj.type === "slice") return;
    const hex = fillHex(h.obj.fill);
    if (!hex) return;
    const b = objWorldBounds(h.obj);
    if (tb.x >= b.x - 0.5 && tb.y >= b.y - 0.5 && tb.x + tb.width <= b.x + b.width + 0.5 && tb.y + tb.height <= b.y + b.height + 0.5) {
      bg = hex;
    }
  });
  return bg;
}

function nearEdge(value: number, target: number, thresh = 6) {
  const d = Math.abs(value - target);
  return d > 0.75 && d <= thresh;
}

export function auditDoc(doc: FolioDoc): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const palette = colorTokenValues(doc);
  const frames = framesOf(doc);

  walkObjects(doc, (h) => {
    const o = h.obj;
    if (!o.visible) return;
    const frame = frameOf(doc, o.artboardId ?? null);
    if (!frame) return;
    const b = objWorldBounds(o);
    const fb = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };

    if (!inside(b, fb, 1) && b.width > 1 && b.height > 1) {
      const dx = Math.max(0, fb.x - b.x) + Math.min(0, fb.x + fb.width - (b.x + b.width));
      const dy = Math.max(0, fb.y - b.y) + Math.min(0, fb.y + fb.height - (b.y + b.height));
      issues.push({
        id: `overflow:${o.id}`,
        kind: "overflow",
        severity: "error",
        title: `${o.name} 超出畫板`,
        detail: `「${o.name}」有一部分落在「${frame.name}」外面。`,
        objectIds: [o.id],
        artboardId: frame.id,
        fix: { label: "移回畫板", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] },
      });
    } else {
      const safe = artboardSafeRect(frame);
      if (!inside(b, safe, 1) && inside(b, fb, 1)) {
        const dx = Math.max(0, safe.x - b.x) + Math.min(0, safe.x + safe.width - (b.x + b.width));
        const dy = Math.max(0, safe.y - b.y) + Math.min(0, safe.y + safe.height - (b.y + b.height));
        issues.push({
          id: `safe:${o.id}`,
          kind: "safe-area",
          severity: "info",
          title: `${o.name} 碰到安全區`,
          detail: `「${o.name}」超出「${frame.name}」內縮安全區，出口或裝置圓角可能裁到。`,
          objectIds: [o.id],
          artboardId: frame.id,
          fix: dx || dy ? { label: "收入安全區", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] } : undefined,
        });
      }
    }

    const pin =
      nearEdge(b.x, frame.x) ||
      nearEdge(b.y, frame.y) ||
      nearEdge(b.x + b.width, frame.x + frame.width) ||
      nearEdge(b.y + b.height, frame.y + frame.height) ||
      nearEdge(b.x + b.width / 2, frame.x + frame.width / 2) ||
      nearEdge(b.y + b.height / 2, frame.y + frame.height / 2);
    if (pin && inside(b, fb, 8)) {
      let dx = 0;
      let dy = 0;
      if (nearEdge(b.x, frame.x)) dx = frame.x - b.x;
      else if (nearEdge(b.x + b.width, frame.x + frame.width)) dx = frame.x + frame.width - (b.x + b.width);
      else if (nearEdge(b.x + b.width / 2, frame.x + frame.width / 2)) dx = frame.x + frame.width / 2 - (b.x + b.width / 2);
      if (nearEdge(b.y, frame.y)) dy = frame.y - b.y;
      else if (nearEdge(b.y + b.height, frame.y + frame.height)) dy = frame.y + frame.height - (b.y + b.height);
      else if (nearEdge(b.y + b.height / 2, frame.y + frame.height / 2)) dy = frame.y + frame.height / 2 - (b.y + b.height / 2);
      issues.push({
        id: `misalign:${o.id}`,
        kind: "misalign",
        severity: "warn",
        title: `${o.name} 未對齊`,
        detail: `「${o.name}」離「${frame.name}」邊緣或中線不到 6px，看起來會像沒對齊。`,
        objectIds: [o.id],
        artboardId: frame.id,
        fix: { label: "對齊畫板", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] },
      });
    }

    if (o.type === "text") {
      const t = o as TextObj;
      if (t.fontSize < 12) {
        issues.push({
          id: `text-size:${t.id}`,
          kind: "text-size",
          severity: t.fontSize < 10 ? "error" : "warn",
          title: `${t.name} 字太小`,
          detail: `「${t.name}」目前 ${t.fontSize}px，閱讀與無障礙都會吃力。`,
          objectIds: [t.id],
          artboardId: frame.id,
          fix: { label: "改為 12px", commands: [{ op: "updateText", ids: [t.id], fontSize: 12 }] },
        });
      }
      if (t.fontFamily && !KNOWN_FONTS.has(t.fontFamily)) {
        issues.push({
          id: `font:${t.id}`,
          kind: "missing-font",
          severity: "warn",
          title: `${t.name} 字體不在稿內`,
          detail: `「${t.fontFamily}」不在本編輯器字體清單，匯出時會落到後備字體。`,
          objectIds: [t.id],
          artboardId: frame.id,
          fix: {
            label: "改用 Sans",
            commands: [{ op: "updateText", ids: [t.id], fontFamily: "Instrument Sans" }],
          },
        });
      }
      const fg = fillHex(t.fill);
      const bg = bgBehind(doc, t, frame);
      if (fg) {
        const ratio = contrastRatio(fg, bg);
        const large = t.fontSize >= 18 || (t.fontSize >= 14 && t.fontWeight >= 600);
        const need = large ? 3 : 4.5;
        if (ratio != null && ratio < need) {
          const next = (contrastRatio("#161618", bg) ?? 0) >= need ? "#161618" : "#f3f1ec";
          issues.push({
            id: `contrast:${t.id}`,
            kind: "contrast",
            severity: ratio < 3 ? "error" : "warn",
            title: `${t.name} 對比不足`,
            detail: `「${t.name}」對比 ${ratio.toFixed(1)}:1，低於 ${need}:1（${large ? "大字" : "內文"}）。`,
            objectIds: [t.id],
            artboardId: frame.id,
            fix: { label: `改為 ${next}`, commands: [{ op: "updateColor", ids: [t.id], target: "fill", color: next }] },
          });
        }
      }
    }

    if (palette.length && o.fill.kind === "solid") {
      const hex = normalizeHex(o.fill.color);
      if (hex && !palette.includes(hex)) {
        const near = nearerHex(hex, palette);
        if (near && near.distance > 0.5 && near.distance <= 36) {
          const token = (doc.tokens ?? []).find((t) => t.kind === "color" && normalizeHex(t.value) === near.hex);
          issues.push({
            id: `brand:${o.id}`,
            kind: "brand-drift",
            severity: "warn",
            title: `${o.name} 偏離品牌色`,
            detail: `「${o.name}」的 ${hex} 接近 ${token?.name ?? near.hex}（${near.hex}），但不是同一顆 token。`,
            objectIds: [o.id],
            artboardId: frame.id,
            fix: token
              ? { label: `套用 ${token.name}`, commands: [{ op: "applyToken", ids: [o.id], tokenId: token.id, target: "fill" }] }
              : { label: `改為 ${near.hex}`, commands: [{ op: "updateColor", ids: [o.id], target: "fill", color: near.hex }] },
          });
        }
      }
    }
  });

  for (const frame of frames) {
    const objs: VecObj[] = [];
    walkObjects(doc, (h) => {
      if (!h.obj.visible || h.obj.locked) return;
      if (h.obj.artboardId && h.obj.artboardId !== frame.id) return;
      if (!h.obj.artboardId && frame.id !== "__page__") return;
      objs.push(h.obj);
    });
    if (objs.length >= 3) {
      const items = objs.map((o) => ({ o, b: objWorldBounds(o) })).sort((a, b) => a.b.x - b.b.x);
      const gaps: number[] = [];
      for (let i = 1; i < items.length; i++) {
        gaps.push(items[i]!.b.x - (items[i - 1]!.b.x + items[i - 1]!.b.width));
      }
      const positive = gaps.filter((g) => g > 2);
      if (positive.length >= 2) {
        const median = [...positive].sort((a, b) => a - b)[Math.floor(positive.length / 2)]!;
        const drift = positive.some((g) => Math.abs(g - median) > 6);
        if (drift) {
          const deltas = distributeDeltas(objs, "h");
          const commands: FolioCommand[] = [];
          for (const [id, d] of deltas) {
            if (d.x || d.y) commands.push({ op: "moveObjects", ids: [id], dx: d.x, dy: d.y });
          }
          issues.push({
            id: `spacing:${frame.id}`,
            kind: "spacing",
            severity: "info",
            title: `${frame.name} 間距不一致`,
            detail: `「${frame.name}」上物件水平間距差距超過 6px。`,
            objectIds: objs.map((o) => o.id),
            artboardId: frame.id,
            fix: commands.length ? { label: "平均分布", commands } : undefined,
          });
        }
      }
    }
  }

  const pixelLayers = doc.layers.filter((l) => l.kind === "pixel" && l.visible && (l.pixels || (l.pixelsByBoard && Object.keys(l.pixelsByBoard).length)));
  if (pixelLayers.length && doc.dpi >= 144) {
    for (const frame of frames) {
      issues.push({
        id: `pixel-res:${frame.id}`,
        kind: "pixel-res",
        severity: "warn",
        title: `${frame.name} 像素解析度不足`,
        detail: `文件 ${doc.dpi} dpi，像素圖層以 1× 畫素儲存。輸出到印刷或 2× 會發糊。向量物件不受影響。`,
        objectIds: [],
        artboardId: frame.id,
      });
    }
  }

  return issues;
}

export function auditSummary(issues: AuditIssue[]) {
  const error = issues.filter((i) => i.severity === "error").length;
  const warn = issues.filter((i) => i.severity === "warn").length;
  const info = issues.filter((i) => i.severity === "info").length;
  return { error, warn, info, total: issues.length };
}

export function collectFixCommands(issues: AuditIssue[]): FolioCommand[] {
  const out: FolioCommand[] = [];
  for (const issue of issues) {
    if (!issue.fix) continue;
    out.push(...issue.fix.commands);
  }
  return out;
}

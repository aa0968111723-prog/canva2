import type { CommandSource, FolioCommand, ProposeChangesCommand } from "@/lib/commands/types";
import { walkObjects } from "@/lib/commands/walk";
import { artboardSafeRect, framesOf, isCompactArtboard } from "@/lib/documents/artboards";
import { findPreset, presetToPixels, type SizePreset } from "@/lib/documents/presets";
import type { Artboard, FolioDoc, ImageObj, TextObj, VecObj } from "@/lib/documents/types";
import { findAsset, sourceLabel } from "@/lib/design/assets";
import { contrastRatio, nearerHex, normalizeHex } from "@/lib/design/color";
import { colorTokenValues, fillHex } from "@/lib/design/tokens";
import { distributeDeltas } from "@/lib/editor/arrange";
import { FONT_CHOICES } from "@/lib/editor/catalog";
import { objWorldBounds, type Bounds } from "@/lib/editor/geometry";
import { isAutoHeight, layoutTextObj } from "@/lib/editor/text-layout";
import { unitToPx } from "@/lib/units";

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
  | "brand-drift"
  | "text-overflow"
  | "touch-target"
  | "too-small"
  | "hierarchy"
  | "output-size"
  | "print-bleed"
  | "asset-source"
  | "margin";

export type AuditIssue = {
  id: string;
  kind: AuditKind;
  severity: AuditSeverity;
  title: string;
  detail: string;
  objectIds: string[];
  artboardId?: string | null;
  fix?: { label: string; commands: FolioCommand[] };
  reason?: string;
  rule?: string;
  metrics?: Record<string, number | string>;
  layoutImpact: boolean;
  visualVerified: false;
};

export const AUDIT_HONESTY = "規則檢查，不是視覺品質認證。";

export const AUDIT_KIND_LABEL: Record<AuditKind, string> = {
  contrast: "對比不足",
  "text-size": "文字太小",
  overflow: "溢出",
  misalign: "元素未對齊",
  spacing: "間距",
  "safe-area": "安全區",
  "pixel-res": "圖片解析度不足",
  "missing-font": "字體",
  "brand-drift": "品牌色",
  "text-overflow": "溢位",
  "touch-target": "觸控區太小",
  "too-small": "太小",
  hierarchy: "資訊層級",
  "output-size": "輸出尺寸",
  "print-bleed": "印刷出血",
  "asset-source": "素材來源",
  margin: "邊距不一致",
};

const KNOWN_FONTS = new Set<string>([...FONT_CHOICES.map((f) => f.id), "sans-serif", "serif", "monospace", "Instrument Sans", "IBM Plex Mono"]);
const BUTTON_NAME = /按鈕|button|cta|\bbtn\b|點擊|點我/i;
const HEADING_NAME = /標題|主標|heading|title|^h[12]$/i;
const BODY_NAME = /內文|正文|body|caption|說明|副標/i;
const GEOMETRIC_KEYS = new Set(["x", "y", "width", "height", "rotation", "x2", "y2"]);

function inside(b: Bounds, f: Bounds, pad = 0.5) {
  return b.x >= f.x - pad && b.y >= f.y - pad && b.x + b.width <= f.x + f.width + pad && b.y + b.height <= f.y + f.height + pad;
}

function overlapsAxis(a0: number, a1: number, b0: number, b1: number, pad = 0.5) {
  return a0 < b1 - pad && b0 < a1 - pad;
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

function isPrintFrame(frame: Artboard, doc: FolioDoc) {
  if (frame.kind === "print") return true;
  if (doc.dpi < 150) return false;
  if (frame.kind && frame.kind !== "custom") return false;
  return /A4|名片|印刷|print/i.test(frame.name);
}

function isFullBleed(b: Bounds, frame: Artboard, pad = 4) {
  return b.width >= frame.width * 0.85 && b.height >= frame.height * 0.85 && Math.abs(b.x - frame.x) <= pad && Math.abs(b.y - frame.y) <= pad;
}

function looksLikeButton(name: string) {
  return BUTTON_NAME.test(name);
}

function hasWidthHeight(o: VecObj): o is VecObj & { width: number; height: number } {
  return "width" in o && "height" in o && typeof (o as { width?: unknown }).width === "number";
}

function median(values: number[]) {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  if (!s.length) return 0;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

function namedSizePreset(name: string): SizePreset | null {
  const n = name.trim();
  if (/A4\s*橫/i.test(n) || /a4-l/i.test(n)) return findPreset("a4-l") ?? null;
  if (/A4/i.test(n)) return findPreset("a4-p") ?? null;
  if (/名片/.test(n)) return findPreset("card") ?? null;
  if (/限時動態|限動/.test(n) || /9\s*[:：]\s*16/.test(n)) return findPreset("story") ?? null;
  if (/App 圖示|圖示 1024/.test(n)) return findPreset("icon") ?? null;
  if (/手機/.test(n) || /iphone/i.test(n)) return findPreset("phone") ?? null;
  if (/平板/.test(n) || /ipad/i.test(n)) return findPreset("tablet") ?? null;
  if (/^桌面/.test(n) || /桌面\s/.test(n)) return findPreset("desktop") ?? null;
  if (/方形 1080|IG 方形|Instagram 方形/i.test(n)) return findPreset("sq") ?? null;
  if (/直式 4:5|IG 貼文/.test(n)) return findPreset("portrait") ?? null;
  if (/橫式 16:9/.test(n)) return findPreset("wide") ?? null;
  return null;
}

function expectedOutput(frame: Artboard): { preset: SizePreset; px: { width: number; height: number } } | null {
  const named = namedSizePreset(frame.name);
  if (named) return { preset: named, px: presetToPixels(named) };
  const byKind: Record<string, string> = { phone: "phone", tablet: "tablet", desktop: "desktop", icon: "icon" };
  const id = frame.kind ? byKind[frame.kind] : undefined;
  if (!id) return null;
  const preset = findPreset(id);
  if (!preset) return null;
  return { preset, px: presetToPixels(preset) };
}

function isGeometricUpdate(cmd: FolioCommand) {
  if (cmd.op !== "updateObject") return false;
  return Object.keys(cmd.patch).some((k) => GEOMETRIC_KEYS.has(k));
}

export function isLayoutHeavyCommand(cmd: FolioCommand): boolean {
  if (cmd.op === "proposeChanges") return false;
  if (cmd.op === "batch") {
    if (cmd.commands.some((c) => isLayoutHeavyCommand(c))) return true;
    if (cmd.commands.filter((c) => c.op === "moveObjects").length >= 2) return true;
    if (cmd.commands.filter((c) => isGeometricUpdate(c)).length >= 2) return true;
    return false;
  }
  if (cmd.op === "scaleObjects") return true;
  if (cmd.op === "resizeArtboard" || cmd.op === "adaptArtboard") return true;
  if (cmd.op === "insertTemplate") return true;
  if (cmd.op === "groupObjects" || cmd.op === "ungroupObjects") return true;
  if (cmd.op === "moveObjects" && cmd.ids.length >= 2) return true;
  return false;
}

function commandsAreLayoutHeavy(commands: FolioCommand[]) {
  if (commands.some((c) => isLayoutHeavyCommand(c))) return true;
  if (commands.filter((c) => c.op === "moveObjects").length >= 2) return true;
  if (commands.filter((c) => isGeometricUpdate(c)).length >= 2) return true;
  return false;
}

function makeIssue(issue: Omit<AuditIssue, "visualVerified" | "layoutImpact"> & { layoutImpact?: boolean }): AuditIssue {
  const layoutImpact = issue.layoutImpact ?? (issue.fix ? commandsAreLayoutHeavy(issue.fix.commands) : false);
  return { ...issue, layoutImpact, visualVerified: false };
}

export function filterIgnoredIssues(issues: AuditIssue[], ignored: Iterable<string>) {
  const skip = ignored instanceof Set ? ignored : new Set(ignored);
  if (!skip.size) return issues;
  return issues.filter((i) => !skip.has(i.id));
}

export function issueToProposal(issue: AuditIssue): ProposeChangesCommand | null {
  if (!issue.fix?.commands.length) return null;
  return {
    op: "proposeChanges",
    title: issue.fix.label,
    summary: `${issue.detail} ${AUDIT_HONESTY}確認後才寫入，可拒絕或撤銷。`,
    commands: issue.fix.commands,
  };
}

function layoutProposalTitle(cmd: FolioCommand) {
  const inner = cmd.op === "batch" ? cmd.commands : [cmd];
  if (inner.some((c) => c.op === "adaptArtboard" || c.op === "resizeArtboard")) return "建議調整畫板尺寸";
  if (inner.some((c) => c.op === "insertTemplate")) return "建議插入版型";
  if (inner.some((c) => c.op === "groupObjects" || c.op === "ungroupObjects")) return "建議調整群組";
  if (inner.some((c) => c.op === "scaleObjects")) return "建議縮放物件";
  return "建議調整排版";
}

export function auditLayoutProposal(doc: FolioDoc, cmd: FolioCommand, source: CommandSource): ProposeChangesCommand | null {
  void doc;
  if (source === "canvas" || source === "shortcut") return null;
  if (cmd.op === "proposeChanges") return null;
  if (!isLayoutHeavyCommand(cmd)) return null;
  return {
    op: "proposeChanges",
    title: layoutProposalTitle(cmd),
    summary: `代理不會直接大幅改排版。${AUDIT_HONESTY}先看差異預覽，確認後才寫入。`,
    commands: cmd.op === "batch" ? cmd.commands : [cmd],
  };
}

export function auditDoc(doc: FolioDoc): AuditIssue[] {
  const issues: AuditIssue[] = [];
  const palette = colorTokenValues(doc);
  const frames = framesOf(doc);
  const misaligned = new Set<string>();

  walkObjects(doc, (h) => {
    const o = h.obj;
    if (!o.visible) return;
    const frame = frameOf(doc, o.artboardId ?? null);
    if (!frame) return;
    const b = objWorldBounds(o);
    const fb = { x: frame.x, y: frame.y, width: frame.width, height: frame.height };
    const print = isPrintFrame(frame, doc);

    if (!inside(b, fb, 1) && b.width > 1 && b.height > 1) {
      const dx = Math.max(0, fb.x - b.x) + Math.min(0, fb.x + fb.width - (b.x + b.width));
      const dy = Math.max(0, fb.y - b.y) + Math.min(0, fb.y + fb.height - (b.y + b.height));
      issues.push(
        makeIssue({
          id: `overflow:${o.id}`,
          kind: "overflow",
          severity: "error",
          title: `${o.name} 超出畫板`,
          detail: `「${o.name}」有一部分落在「${frame.name}」外面。`,
          objectIds: [o.id],
          artboardId: frame.id,
          reason: `物件邊界超出畫板 ${frame.width}×${frame.height}。匯出時超出的部分會被裁掉。`,
          rule: "物件須完全落在畫板內",
          metrics: { overflowX: Math.round(Math.abs(dx)), overflowY: Math.round(Math.abs(dy)) },
          fix: { label: "移回畫板", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] },
        }),
      );
    } else if (print && !isFullBleed(b, frame)) {
      const bleed = Math.max(1, Math.round(unitToPx(3, "mm", doc.dpi)));
      const live = { x: frame.x + bleed, y: frame.y + bleed, width: Math.max(1, frame.width - bleed * 2), height: Math.max(1, frame.height - bleed * 2) };
      if (!inside(b, live, 1) && inside(b, fb, 1)) {
        const dx = Math.max(0, live.x - b.x) + Math.min(0, live.x + live.width - (b.x + b.width));
        const dy = Math.max(0, live.y - b.y) + Math.min(0, live.y + live.height - (b.y + b.height));
        issues.push(
          makeIssue({
            id: `bleed:${o.id}`,
            kind: "print-bleed",
            severity: "warn",
            title: `${o.name} 印刷出血不足`,
            detail: `「${o.name}」距「${frame.name}」裁切線不到 3mm（約 ${bleed}px），印刷裁切可能切到。`,
            objectIds: [o.id],
            artboardId: frame.id,
            reason: `印刷稿建議內容與裁切線保持 3mm 安全距。目前文件 ${doc.dpi} dpi，3mm ≈ ${bleed}px。滿版底圖可贴齊裁切，內文與標誌不行。`,
            rule: "印刷出血 3mm",
            metrics: { bleedMm: 3, bleedPx: bleed, dpi: doc.dpi },
            fix: dx || dy ? { label: "收入安全距", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] } : undefined,
          }),
        );
      }
    } else if (!print) {
      const safe = artboardSafeRect(frame);
      if (!inside(b, safe, 1) && inside(b, fb, 1)) {
        const dx = Math.max(0, safe.x - b.x) + Math.min(0, safe.x + safe.width - (b.x + b.width));
        const dy = Math.max(0, safe.y - b.y) + Math.min(0, safe.y + safe.height - (b.y + b.height));
        issues.push(
          makeIssue({
            id: `safe:${o.id}`,
            kind: "safe-area",
            severity: "info",
            title: `${o.name} 碰到安全區`,
            detail: `「${o.name}」超出「${frame.name}」內縮安全區，出口或裝置圓角可能裁到。`,
            objectIds: [o.id],
            artboardId: frame.id,
            reason: `安全區是畫板內縮約 5%（至少 12px）的範圍，用來避開裝置圓角、瀏海與匯出裁切。`,
            rule: "畫板內縮安全區 5%",
            fix: dx || dy ? { label: "收入安全區", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] } : undefined,
          }),
        );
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
      misaligned.add(o.id);
      issues.push(
        makeIssue({
          id: `misalign:${o.id}`,
          kind: "misalign",
          severity: "warn",
          title: `${o.name} 未對齊`,
          detail: `「${o.name}」離「${frame.name}」邊緣或中線不到 6px，看起來會像沒對齊。`,
          objectIds: [o.id],
          artboardId: frame.id,
          reason: `與畫板邊緣或中線相差 1–6px 時，人眼會覺得「快對齊卻沒對齊」。對齊到 0px 誤差即可。`,
          rule: "對齊容差 6px",
          metrics: { dx: Math.round(dx), dy: Math.round(dy) },
          fix: { label: "對齊畫板", commands: [{ op: "moveObjects", ids: [o.id], dx, dy }] },
        }),
      );
    }

    if (o.type === "text") {
      const t = o as TextObj;
      if (t.fontSize < 12) {
        issues.push(
          makeIssue({
            id: `text-size:${t.id}`,
            kind: "text-size",
            severity: t.fontSize < 10 ? "error" : "warn",
            title: `${t.name} 字太小`,
            detail: `「${t.name}」目前 ${t.fontSize}px，閱讀與無障礙都會吃力。`,
            objectIds: [t.id],
            artboardId: frame.id,
            reason: `內文建議至少 12px。小於 10px 在手機與列印上都難以閱讀，也不利縮放（WCAG 2.2 1.4.4）。`,
            rule: "可讀字級 ≥ 12px",
            metrics: { fontSize: t.fontSize, minimum: 12 },
            fix: { label: "改為 12px", commands: [{ op: "updateText", ids: [t.id], fontSize: 12 }] },
          }),
        );
      }
      if (t.fontFamily && !KNOWN_FONTS.has(t.fontFamily)) {
        issues.push(
          makeIssue({
            id: `font:${t.id}`,
            kind: "missing-font",
            severity: "warn",
            title: `${t.name} 字體不在稿內`,
            detail: `「${t.fontFamily}」不在本編輯器字體清單，匯出時會落到後備字體。`,
            objectIds: [t.id],
            artboardId: frame.id,
            reason: `匯出與預覽只能嵌入編輯器內建字體。未知字族會被後備字取代，版面可能重排。`,
            rule: "字體須在稿內字冊",
            fix: {
              label: "改用 Sans",
              commands: [{ op: "updateText", ids: [t.id], fontFamily: "Instrument Sans" }],
            },
          }),
        );
      }
      const laid = layoutTextObj(t);
      if (!isAutoHeight(t) && laid.overflow) {
        issues.push(
          makeIssue({
            id: `text-overflow:${t.id}`,
            kind: "text-overflow",
            severity: "warn",
            title: `${t.name} 文字溢位`,
            detail: `「${t.name}」有 ${laid.clipped || "多"} 行超出文字框，會被裁切。`,
            objectIds: [t.id],
            artboardId: frame.id,
            reason: `固定高度的文字框裝不下目前字級與行數。自動高度會依內容長高，避免裁字。`,
            rule: "文字須完整可見",
            fix: { label: "改為自動高度", commands: [{ op: "updateText", ids: [t.id], autoHeight: true }] },
          }),
        );
      }
      const fg = fillHex(t.fill);
      const bg = bgBehind(doc, t, frame);
      if (fg) {
        const ratio = contrastRatio(fg, bg);
        const large = t.fontSize >= 18 || (t.fontSize >= 14 && t.fontWeight >= 600);
        const need = large ? 3 : 4.5;
        if (ratio != null && ratio < need) {
          const next = (contrastRatio("#161618", bg) ?? 0) >= need ? "#161618" : "#f3f1ec";
          issues.push(
            makeIssue({
              id: `contrast:${t.id}`,
              kind: "contrast",
              severity: ratio < 3 ? "error" : "warn",
              title: `${t.name} 對比不足`,
              detail: `「${t.name}」對比 ${ratio.toFixed(1)}:1，低於 ${need}:1（${large ? "大字" : "內文"}）。`,
              objectIds: [t.id],
              artboardId: frame.id,
              reason: `前景 ${fg} 疊在背景 ${bg} 上，對比 ${ratio.toFixed(2)}:1。WCAG 2.2 1.4.3 AA 要求內文 4.5:1、大字（≥18px 或 14px 粗體）3:1。`,
              rule: "WCAG 2.2 1.4.3 AA",
              metrics: { ratio: Number(ratio.toFixed(2)), need, fontSize: t.fontSize, fontWeight: t.fontWeight },
              fix: { label: `改為 ${next}`, commands: [{ op: "updateColor", ids: [t.id], target: "fill", color: next }] },
            }),
          );
        }
      }
    }

    const bSize = { w: b.width, h: b.height };
    const minSide = Math.min(bSize.w, bSize.h);
    const isShape = o.type === "rect" || o.type === "ellipse" || o.type === "polygon" || o.type === "group";
    const compactTouch = isShape && isCompactArtboard(frame) && bSize.w > 0 && bSize.h > 0 && bSize.w < 44 && bSize.h < 44 && minSide >= 8;
    const namedTouch = looksLikeButton(o.name) && hasWidthHeight(o) && bSize.w > 0 && bSize.h > 0 && bSize.w < 44 && bSize.h < 44 && minSide >= 8;
    if (isShape && minSide > 0 && minSide < 8 && Math.max(bSize.w, bSize.h) < 28) {
      const nextW = Math.max(8, Math.round(bSize.w));
      const nextH = Math.max(8, Math.round(bSize.h));
      issues.push(
        makeIssue({
          id: `too-small:${o.id}`,
          kind: "too-small",
          severity: "warn",
          title: `${o.name} 元素太小`,
          detail: `「${o.name}」只有 ${Math.round(bSize.w)}×${Math.round(bSize.h)}，縮放後幾乎看不見。`,
          objectIds: [o.id],
          artboardId: frame.id,
          reason: `邊長小於 8px 的色塊在縮放、列印與匯出時容易消失或變成雜訊。`,
          rule: "可見元素最短邊 ≥ 8px",
          metrics: { width: Math.round(bSize.w), height: Math.round(bSize.h) },
          fix:
            "width" in o && "height" in o
              ? { label: "放大到 8px", commands: [{ op: "updateObject", id: o.id, patch: { width: nextW, height: nextH } }] }
              : undefined,
        }),
      );
    } else if (compactTouch || namedTouch) {
      const sx = 44 / Math.max(1, bSize.w);
      const sy = 44 / Math.max(1, bSize.h);
      const s = Math.max(sx, sy);
      issues.push(
        makeIssue({
          id: `touch:${o.id}`,
          kind: "touch-target",
          severity: "warn",
          title: `${o.name} 觸控區不足`,
          detail: `「${o.name}」在「${frame.name}」上只有 ${Math.round(bSize.w)}×${Math.round(bSize.h)}，手指不容易點到（建議 ≥ 44px）。`,
          objectIds: [o.id],
          artboardId: frame.id,
          reason: `手機與平板的可點擊控件建議至少 44×44 CSS 像素（Apple HIG；WCAG 2.5.5 為 44px 目標）。名稱含「按鈕」的物件在任何畫板都會檢查。`,
          rule: "觸控目標 ≥ 44px",
          metrics: { width: Math.round(bSize.w), height: Math.round(bSize.h), minimum: 44 },
          fix: { label: "放大到 44px", commands: [{ op: "scaleObjects", ids: [o.id], sx: s, sy: s, origin: "topLeft" }] },
        }),
      );
    }

    if (palette.length && o.fill.kind === "solid") {
      const hex = normalizeHex(o.fill.color);
      if (hex && !palette.includes(hex)) {
        const near = nearerHex(hex, palette);
        if (near && near.distance > 0.5 && near.distance <= 36) {
          const token = (doc.tokens ?? []).find((t) => t.kind === "color" && normalizeHex(t.value) === near.hex);
          issues.push(
            makeIssue({
              id: `brand:${o.id}`,
              kind: "brand-drift",
              severity: "warn",
              title: `${o.name} 偏離品牌色`,
              detail: `「${o.name}」的 ${hex} 接近 ${token?.name ?? near.hex}（${near.hex}），但不是同一顆 token。`,
              objectIds: [o.id],
              artboardId: frame.id,
              reason: `顏色接近品牌 token 卻不是同一顆值，匯出與多畫板會出現色差。`,
              rule: "實色須對到品牌 token",
              metrics: { distance: Number(near.distance.toFixed(1)) },
              fix: token
                ? { label: `套用 ${token.name}`, commands: [{ op: "applyToken", ids: [o.id], tokenId: token.id, target: "fill" }] }
                : { label: `改為 ${near.hex}`, commands: [{ op: "updateColor", ids: [o.id], target: "fill", color: near.hex }] },
            }),
          );
        }
      }
    }

    if (o.type === "image") {
      pushImageIssues(issues, doc, o, frame, b);
    }
  });

  for (const frame of frames) {
    const objs: VecObj[] = [];
    const texts: TextObj[] = [];
    walkObjects(doc, (h) => {
      if (!h.obj.visible || h.obj.locked) return;
      if (h.obj.artboardId && h.obj.artboardId !== frame.id) return;
      if (!h.obj.artboardId && frame.id !== "__page__") return;
      objs.push(h.obj);
      if (h.obj.type === "text") texts.push(h.obj);
    });
    pushSpacingIssue(issues, frame, objs);
    pushMarginIssue(issues, frame, objs);
    pushPairMisalign(issues, frame, objs, misaligned);
    pushHierarchyIssue(issues, frame, texts);
    pushOutputSizeIssue(issues, frame);
  }

  const pixelLayers = doc.layers.filter((l) => l.kind === "pixel" && l.visible && (l.pixels || (l.pixelsByBoard && Object.keys(l.pixelsByBoard).length)));
  if (pixelLayers.length && doc.dpi >= 144) {
    for (const frame of frames) {
      issues.push(
        makeIssue({
          id: `pixel-res:${frame.id}`,
          kind: "pixel-res",
          severity: "warn",
          title: `${frame.name} 像素解析度不足`,
          detail: `文件 ${doc.dpi} dpi，像素圖層以 1× 畫素儲存。輸出到印刷或 2× 會發糊。向量物件不受影響。`,
          objectIds: [],
          artboardId: frame.id,
          reason: `點陣圖層沒有依 dpi 存 2×／3×。高 dpi 輸出時會被放大，看起來糊。`,
          rule: "點陣輸出須達目標解析度",
          metrics: { dpi: doc.dpi },
        }),
      );
    }
  }

  return issues;
}

function pushImageIssues(issues: AuditIssue[], doc: FolioDoc, o: ImageObj, frame: Artboard, b: Bounds) {
  const asset = findAsset(doc, o.assetId);
  if (!asset) {
    issues.push(
      makeIssue({
        id: `asset-missing:${o.id}`,
        kind: "asset-source",
        severity: "error",
        title: `${o.name} 找不到素材`,
        detail: `「${o.name}」引用的素材已不在稿內，來源無法確認，匯出會是空框。`,
        objectIds: [o.id],
        artboardId: frame.id,
        reason: `image 物件的 assetId 在文件素材庫裡不存在。可能被刪除或未一併載入。`,
        rule: "圖片須綁定有效素材",
      }),
    );
    return;
  }
  const unknown = asset.source === "upload" || asset.source === "drop" || asset.source === "paste";
  if (unknown) {
    issues.push(
      makeIssue({
        id: `asset-source:${o.id}`,
        kind: "asset-source",
        severity: "warn",
        title: `${o.name} 素材來源不明`,
        detail: `「${o.name}」來自${sourceLabel(asset.source)}，沒有標示授權或出處，商用前需自行確認。`,
        objectIds: [o.id],
        artboardId: frame.id,
        reason: `上傳、拖放或貼上的點陣／SVG 只記進來源類型，不代表已取得授權。內建圖示才視為已知來源。`,
        rule: "素材須可追溯來源",
        metrics: { source: asset.source, nativeWidth: asset.width, nativeHeight: asset.height },
      }),
    );
  }

  if (asset.kind === "icon" || asset.kind === "svg") return;
  const cropW = Math.max(1, asset.width * (o.crop?.width ?? 1));
  const cropH = Math.max(1, asset.height * (o.crop?.height ?? 1));
  const print = isPrintFrame(frame, doc);
  if (print) {
    const eff = (cropW * doc.dpi) / Math.max(1, b.width);
    if (eff < 150) {
      const target = 300;
      const nextW = Math.max(8, (cropW * doc.dpi) / target);
      const s = nextW / Math.max(1, b.width);
      issues.push(
        makeIssue({
          id: `img-res:${o.id}`,
          kind: "pixel-res",
          severity: eff < 100 ? "error" : "warn",
          title: `${o.name} 圖片解析度不足`,
          detail: `「${o.name}」印刷有效解析度約 ${Math.round(eff)} dpi，低於 150 dpi，輸出會發糊。`,
          objectIds: [o.id],
          artboardId: frame.id,
          reason: `原圖 ${Math.round(cropW)}×${Math.round(cropH)} 被放到 ${Math.round(b.width)}×${Math.round(b.height)}。有效 dpi = 原圖像素 ÷ 印刷英吋。印刷建議 ≥ 300 dpi，低於 150 dpi 會明顯失真。`,
          rule: "印刷圖 ≥ 150 dpi（建議 300）",
          metrics: { effectiveDpi: Math.round(eff), nativeWidth: Math.round(cropW), displayWidth: Math.round(b.width), dpi: doc.dpi },
          fix: s < 0.98 ? { label: "縮到 300 dpi", commands: [{ op: "scaleObjects", ids: [o.id], sx: s, sy: s, origin: "topLeft" }] } : undefined,
        }),
      );
    }
    return;
  }
  const scale = b.width / cropW;
  if (scale > 1.25) {
    const s = cropW / Math.max(1, b.width);
    issues.push(
      makeIssue({
        id: `img-res:${o.id}`,
        kind: "pixel-res",
        severity: scale > 2.1 ? "error" : "warn",
        title: `${o.name} 圖片解析度不足`,
        detail: `「${o.name}」原圖 ${Math.round(cropW)}px 寬，畫布顯示 ${Math.round(b.width)}px（約 ${scale.toFixed(1)}× 放大），螢幕與匯出會發糊。`,
        objectIds: [o.id],
        artboardId: frame.id,
        reason: `螢幕輸出建議原圖像素至少等於顯示尺寸，Retina 再預留 2×。現在是把較小的點陣圖拉大。`,
        rule: "顯示尺寸 ≤ 原圖（建議 2×）",
        metrics: { nativeWidth: Math.round(cropW), displayWidth: Math.round(b.width), scale: Number(scale.toFixed(2)) },
        fix: s < 0.98 && cropW >= 8 ? { label: "縮到原圖尺寸", commands: [{ op: "scaleObjects", ids: [o.id], sx: s, sy: s, origin: "topLeft" }] } : undefined,
      }),
    );
  }
}

function pushSpacingIssue(issues: AuditIssue[], frame: Artboard, objs: VecObj[]) {
  if (objs.length < 3) return;
  const items = objs.map((o) => ({ o, b: objWorldBounds(o) })).sort((a, b) => a.b.x - b.b.x);
  const gaps: number[] = [];
  for (let i = 1; i < items.length; i++) {
    gaps.push(items[i]!.b.x - (items[i - 1]!.b.x + items[i - 1]!.b.width));
  }
  const positive = gaps.filter((g) => g > 2);
  if (positive.length < 2) return;
  const mid = [...positive].sort((a, b) => a - b)[Math.floor(positive.length / 2)]!;
  const drift = positive.some((g) => Math.abs(g - mid) > 6);
  if (!drift) return;
  const deltas = distributeDeltas(objs, "h");
  const commands: FolioCommand[] = [];
  for (const [id, d] of deltas) {
    if (d.x || d.y) commands.push({ op: "moveObjects", ids: [id], dx: d.x, dy: d.y });
  }
  issues.push(
    makeIssue({
      id: `spacing:${frame.id}`,
      kind: "spacing",
      severity: "info",
      title: `${frame.name} 間距不一致`,
      detail: `「${frame.name}」上物件水平間距差距超過 6px。`,
      objectIds: objs.map((o) => o.id),
      artboardId: frame.id,
      reason: `同一列物件的水平空隙差超過 6px 時，節奏會看起來隨興。平均分布可把空隙拉齊。`,
      rule: "水平間距容差 6px",
      metrics: { medianGap: Math.round(mid) },
      fix: commands.length ? { label: "平均分布", commands } : undefined,
    }),
  );
}

function pushMarginIssue(issues: AuditIssue[], frame: Artboard, objs: VecObj[]) {
  type Side = "left" | "top" | "right" | "bottom";
  const sides: { side: Side; inset: (b: Bounds) => number; move: (delta: number) => { dx: number; dy: number } }[] = [
    { side: "left", inset: (b) => b.x - frame.x, move: (d) => ({ dx: d, dy: 0 }) },
    { side: "top", inset: (b) => b.y - frame.y, move: (d) => ({ dx: 0, dy: d }) },
    { side: "right", inset: (b) => frame.x + frame.width - (b.x + b.width), move: (d) => ({ dx: -d, dy: 0 }) },
    { side: "bottom", inset: (b) => frame.y + frame.height - (b.y + b.height), move: (d) => ({ dx: 0, dy: -d }) },
  ];
  const sideLabel: Record<Side, string> = { left: "左", top: "上", right: "右", bottom: "下" };
  for (const spec of sides) {
    const hits: { o: VecObj; inset: number }[] = [];
    for (const o of objs) {
      const b = objWorldBounds(o);
      if (isFullBleed(b, frame)) continue;
      const inset = spec.inset(b);
      if (inset >= 4 && inset <= 56) hits.push({ o, inset });
    }
    if (hits.length < 2) continue;
    const values = hits.map((h) => h.inset);
    const range = Math.max(...values) - Math.min(...values);
    if (range <= 6) continue;
    const target = median(values);
    const commands: FolioCommand[] = [];
    for (const hit of hits) {
      const delta = target - hit.inset;
      if (Math.abs(delta) < 0.5) continue;
      const { dx, dy } = spec.move(delta);
      commands.push({ op: "moveObjects", ids: [hit.o.id], dx, dy });
    }
    issues.push(
      makeIssue({
        id: `margin:${frame.id}:${spec.side}`,
        kind: "margin",
        severity: "warn",
        title: `${frame.name} ${sideLabel[spec.side]}邊距不一致`,
        detail: `「${frame.name}」${sideLabel[spec.side]}側內距從 ${Math.round(Math.min(...values))}px 到 ${Math.round(Math.max(...values))}px，差超過 6px。`,
        objectIds: hits.map((h) => h.o.id),
        artboardId: frame.id,
        reason: `靠近同一側的物件應共用相近邊距。目前差距 ${Math.round(range)}px，建議對齊到中位值 ${Math.round(target)}px。滿版底圖不列入。`,
        rule: "同側邊距容差 6px",
        metrics: { min: Math.round(Math.min(...values)), max: Math.round(Math.max(...values)), median: Math.round(target) },
        fix: commands.length ? { label: `對齊${sideLabel[spec.side]}邊距`, commands } : undefined,
      }),
    );
  }
}

function pushPairMisalign(issues: AuditIssue[], frame: Artboard, objs: VecObj[], already: Set<string>) {
  const items = objs
    .map((o) => ({ o, b: objWorldBounds(o) }))
    .filter((it) => it.b.width > 1 && it.b.height > 1)
    .slice(0, 24);
  for (let i = 0; i < items.length; i++) {
    const a = items[i]!;
    if (already.has(a.o.id)) continue;
    let best: { other: string; dx: number; dy: number; axis: string } | null = null;
    for (let j = 0; j < items.length; j++) {
      if (i === j) continue;
      const c = items[j]!;
      const yOver = overlapsAxis(a.b.y, a.b.y + a.b.height, c.b.y, c.b.y + c.b.height);
      const xOver = overlapsAxis(a.b.x, a.b.x + a.b.width, c.b.x, c.b.x + c.b.width);
      const candidates: { dx: number; dy: number; axis: string; dist: number }[] = [];
      if (yOver) {
        const left = c.b.x - a.b.x;
        const right = c.b.x + c.b.width - (a.b.x + a.b.width);
        const cx = c.b.x + c.b.width / 2 - (a.b.x + a.b.width / 2);
        for (const [axis, d] of [
          ["left", left],
          ["right", right],
          ["centerX", cx],
        ] as const) {
          const dist = Math.abs(d);
          if (dist > 0.75 && dist <= 6) candidates.push({ dx: d, dy: 0, axis, dist });
        }
      }
      if (xOver) {
        const top = c.b.y - a.b.y;
        const bottom = c.b.y + c.b.height - (a.b.y + a.b.height);
        const cy = c.b.y + c.b.height / 2 - (a.b.y + a.b.height / 2);
        for (const [axis, d] of [
          ["top", top],
          ["bottom", bottom],
          ["centerY", cy],
        ] as const) {
          const dist = Math.abs(d);
          if (dist > 0.75 && dist <= 6) candidates.push({ dx: 0, dy: d, axis, dist });
        }
      }
      const hit = candidates.sort((p, q) => p.dist - q.dist)[0];
      if (hit && (!best || hit.dist < Math.abs(best.dx) + Math.abs(best.dy))) {
        best = { other: c.o.id, dx: hit.dx, dy: hit.dy, axis: hit.axis };
      }
    }
    if (!best) continue;
    already.add(a.o.id);
    issues.push(
      makeIssue({
        id: `misalign:${a.o.id}:${best.other}`,
        kind: "misalign",
        severity: "warn",
        title: `${a.o.name} 未對齊`,
        detail: `「${a.o.name}」與相鄰物件在 ${best.axis} 相差不到 6px。`,
        objectIds: [a.o.id, best.other],
        artboardId: frame.id,
        reason: `兩個物件的邊緣或中線只差 1–6px 時，會被看成沒對齊。對齊到同一條線即可。`,
        rule: "物件對齊容差 6px",
        metrics: { dx: Math.round(best.dx), dy: Math.round(best.dy) },
        fix: { label: "對齊相鄰", commands: [{ op: "moveObjects", ids: [a.o.id], dx: best.dx, dy: best.dy }] },
      }),
    );
  }
}

function pushHierarchyIssue(issues: AuditIssue[], frame: Artboard, texts: TextObj[]) {
  if (texts.length < 2) return;
  const headings = texts.filter((t) => HEADING_NAME.test(t.name));
  const bodies = texts.filter((t) => BODY_NAME.test(t.name));
  for (const heading of headings) {
    const rival = bodies.find((b) => b.id !== heading.id && b.fontSize >= heading.fontSize);
    if (!rival) continue;
    const next = Math.max(rival.fontSize + 6, 18);
    issues.push(
      makeIssue({
        id: `hierarchy:${heading.id}`,
        kind: "hierarchy",
        severity: "warn",
        title: `${heading.name} 資訊層級混亂`,
        detail: `標題「${heading.name}」是 ${heading.fontSize}px，內文「${rival.name}」是 ${rival.fontSize}px，層級顛倒。`,
        objectIds: [heading.id, rival.id],
        artboardId: frame.id,
        reason: `標題應明顯大於內文。目前標題 ${heading.fontSize}px ≤ 內文 ${rival.fontSize}px，掃讀時分不出主從。`,
        rule: "標題字級 > 內文",
        metrics: { heading: heading.fontSize, body: rival.fontSize },
        fix: { label: `標題改為 ${next}px`, commands: [{ op: "updateText", ids: [heading.id], fontSize: next }] },
      }),
    );
  }
  if (headings.length && bodies.length) return;
  if (texts.length < 3) return;
  const sizes = texts.map((t) => t.fontSize);
  if (Math.max(...sizes) - Math.min(...sizes) > 2) return;
  if (!texts.some((t) => HEADING_NAME.test(t.name) || BODY_NAME.test(t.name))) return;
  const top = [...texts].sort((a, b) => a.y - b.y || b.fontSize - a.fontSize)[0]!;
  const next = Math.max(top.fontSize + 6, 18);
  issues.push(
    makeIssue({
      id: `hierarchy:${frame.id}`,
      kind: "hierarchy",
      severity: "info",
      title: `${frame.name} 資訊層級混亂`,
      detail: `「${frame.name}」上有 ${texts.length} 段文字都在 ${Math.round(sizes[0]!)}px 上下，層級拉不開。`,
      objectIds: texts.map((t) => t.id),
      artboardId: frame.id,
      reason: `三個以上文字物件字級相差不到 2px 時，標題、內文與輔助說明會糊成同一層。`,
      rule: "字級階層需可區分",
      metrics: { count: texts.length, spread: Number((Math.max(...sizes) - Math.min(...sizes)).toFixed(1)) },
      fix: { label: "拉開標題層級", commands: [{ op: "updateText", ids: [top.id], fontSize: next }] },
    }),
  );
}

function pushOutputSizeIssue(issues: AuditIssue[], frame: Artboard) {
  const expected = expectedOutput(frame);
  if (!expected) return;
  const dw = expected.px.width - frame.width;
  const dh = expected.px.height - frame.height;
  if (Math.hypot(dw, dh) <= 8) return;
  issues.push(
    makeIssue({
      id: `output:${frame.id}`,
      kind: "output-size",
      severity: "warn",
      title: `${frame.name} 輸出尺寸錯誤`,
      detail: `「${frame.name}」目前 ${Math.round(frame.width)}×${Math.round(frame.height)}，與「${expected.preset.label}」${expected.px.width}×${expected.px.height} 不符。`,
      objectIds: [],
      artboardId: frame.id,
      reason: `依畫板名稱或類型對到尺寸預設。未把單稱「海報」當成 A4（海報版型是 1080×1350）。改尺寸只改外框，不會自動重排。`,
      rule: `輸出尺寸對齊「${expected.preset.label}」`,
      metrics: { width: Math.round(frame.width), height: Math.round(frame.height), expectedWidth: expected.px.width, expectedHeight: expected.px.height },
      fix: {
        label: `改為 ${expected.px.width}×${expected.px.height}`,
        commands: [{ op: "resizeArtboard", id: frame.id, width: expected.px.width, height: expected.px.height, mode: "fixed", kind: expected.preset.kind }],
      },
    }),
  );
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

import type { ArtboardKind } from "@/lib/documents/types";
import type { Unit } from "@/lib/units";
import { unitToPx, roundPx } from "@/lib/units";

export type SizePreset = {
  id: string;
  label: string;
  hint: string;
  width: number;
  height: number;
  unit: Unit;
  dpi: number;
  kind?: ArtboardKind;
};

export const SIZE_PRESETS: SizePreset[] = [
  { id: "phone", label: "手機", hint: "390 × 844 px", width: 390, height: 844, unit: "px", dpi: 72, kind: "phone" },
  { id: "tablet", label: "平板", hint: "768 × 1024 px", width: 768, height: 1024, unit: "px", dpi: 72, kind: "tablet" },
  { id: "desktop", label: "桌面", hint: "1440 × 900 px", width: 1440, height: 900, unit: "px", dpi: 72, kind: "desktop" },
  { id: "a4-p", label: "A4 直", hint: "210 × 297 mm", width: 210, height: 297, unit: "mm", dpi: 300, kind: "print" },
  { id: "a4-l", label: "A4 橫", hint: "297 × 210 mm", width: 297, height: 210, unit: "mm", dpi: 300, kind: "print" },
  { id: "sq", label: "方形 1080", hint: "1080 × 1080 px", width: 1080, height: 1080, unit: "px", dpi: 72, kind: "social" },
  { id: "story", label: "直式 9:16", hint: "1080 × 1920 px", width: 1080, height: 1920, unit: "px", dpi: 72, kind: "social" },
  { id: "wide", label: "橫式 16:9", hint: "1920 × 1080 px", width: 1920, height: 1080, unit: "px", dpi: 72, kind: "social" },
  { id: "portrait", label: "直式 4:5", hint: "1080 × 1350 px", width: 1080, height: 1350, unit: "px", dpi: 72, kind: "social" },
  { id: "card", label: "名片", hint: "90 × 54 mm", width: 90, height: 54, unit: "mm", dpi: 300, kind: "print" },
  { id: "icon", label: "App 圖示", hint: "1024 × 1024 px", width: 1024, height: 1024, unit: "px", dpi: 72, kind: "icon" },
  { id: "custom", label: "自訂", hint: "寬、高與 DPI", width: 1080, height: 1350, unit: "px", dpi: 72, kind: "custom" },
];

export const PRESET_GROUPS: { id: string; label: string; ids: string[] }[] = [
  { id: "device", label: "裝置", ids: ["phone", "tablet", "desktop"] },
  { id: "social", label: "社群", ids: ["sq", "portrait", "story", "wide"] },
  { id: "print", label: "印刷", ids: ["a4-p", "a4-l", "card"] },
  { id: "other", label: "其他", ids: ["icon"] },
];

export function presetToPixels(p: Pick<SizePreset, "width" | "height" | "unit" | "dpi">) {
  return {
    width: roundPx(unitToPx(p.width, p.unit, p.dpi)),
    height: roundPx(unitToPx(p.height, p.unit, p.dpi)),
  };
}

export function findPreset(id: string): SizePreset | undefined {
  return SIZE_PRESETS.find((p) => p.id === id);
}
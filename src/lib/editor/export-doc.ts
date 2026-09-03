import type { FolioDoc } from "@/lib/documents/types";
import { exportFrame } from "@/lib/documents/artboards";
import { rasterizeRegion } from "@/lib/editor/draw";
import { artboardToSvg } from "@/lib/editor/svg";
import { downloadBlob } from "@/lib/utils";

export type ExportOpts = {
  format: "png" | "jpg" | "svg";
  scale: number;
  background: "document" | "white" | "transparent";
};

function bgColor(doc: FolioDoc, background: ExportOpts["background"], frameBg?: string) {
  if (background === "white") return "#ffffff";
  if (background === "transparent") return "transparent";
  return frameBg ?? doc.background;
}

export function exportRaster(doc: FolioDoc, opts: ExportOpts, filename: string, artboardId?: string | null) {
  const frame = exportFrame(doc, artboardId ?? null);
  const bg = bgColor(doc, opts.background, frame.background);
  const canvas = rasterizeRegion(doc, frame, opts.scale, bg);
  const mime = opts.format === "jpg" ? "image/jpeg" : "image/png";
  canvas.toBlob(
    (blob) => {
      if (blob) downloadBlob(blob, filename);
    },
    mime,
    0.92,
  );
}

export function exportSvg(doc: FolioDoc, filename: string, artboardId?: string | null) {
  downloadBlob(new Blob([artboardToSvg(doc, artboardId)], { type: "image/svg+xml" }), filename);
}

export function runExport(doc: FolioDoc, opts: ExportOpts, artboardId?: string | null) {
  const frame = exportFrame(doc, artboardId ?? null);
  const docSafe = doc.name.replace(/[^\w\u4e00-\u9fff-]+/g, "_") || "folio";
  const boardSafe = frame.id !== "__page__" && frame.name ? `_${frame.name.replace(/[^\w\u4e00-\u9fff-]+/g, "_")}` : "";
  const safe = `${docSafe}${boardSafe}`;
  if (opts.format === "svg") {
    exportSvg(doc, `${safe}.svg`, artboardId);
    return;
  }
  exportRaster(doc, opts, `${safe}.${opts.format}`, artboardId);
}

import { artboardAtPoint, hasArtboards, pixelKey } from "@/lib/documents/artboards";
import type { FolioDoc } from "@/lib/documents/types";

export function pixelPaintTarget(
  doc: FolioDoc,
  layerId: string,
  world: { x: number; y: number },
  preferredAb: string | null,
) {
  if (hasArtboards(doc) && doc.artboards?.length) {
    const hit = artboardAtPoint(doc, world);
    const ab = hit ?? doc.artboards.find((a) => a.id === preferredAb) ?? doc.artboards[0]!;
    return {
      key: pixelKey(layerId, ab.id),
      width: ab.width,
      height: ab.height,
      local: { x: world.x - ab.x, y: world.y - ab.y },
      artboardId: ab.id,
    };
  }
  return {
    key: layerId,
    width: doc.width,
    height: doc.height,
    local: { x: world.x, y: world.y },
    artboardId: null as string | null,
  };
}

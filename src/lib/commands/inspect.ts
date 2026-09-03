import { collectBindings } from "@/lib/editor/svg";
import type { FolioDoc } from "@/lib/documents/types";
import { walkObjects } from "@/lib/commands/walk";

export function inspectDoc(doc: FolioDoc) {
  const artboards = (doc.artboards ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    width: Math.round(a.width),
    height: Math.round(a.height),
    x: Math.round(a.x),
    y: Math.round(a.y),
  }));
  const layers = doc.layers.map((l) => ({
    id: l.id,
    name: l.name,
    kind: l.kind,
    objects: l.objects.length,
    visible: l.visible,
    locked: l.locked,
  }));
  const objects: {
    id: string;
    type: string;
    name: string;
    artboardId: string | null;
    layerId: string;
    bindKey?: string;
  }[] = [];
  walkObjects(doc, (h) => {
    objects.push({
      id: h.obj.id,
      type: h.obj.type,
      name: h.obj.name,
      artboardId: h.obj.artboardId ?? null,
      layerId: h.layer.id,
      bindKey: h.obj.type === "text" ? h.obj.bindKey : undefined,
    });
  });
  return {
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    artboards,
    layers,
    objects,
    tokens: doc.tokens ?? [],
    bindKeys: collectBindings(doc),
  };
}

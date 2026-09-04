import { collectBindings } from "@/lib/editor/svg";
import type { FolioDoc } from "@/lib/documents/types";
import { walkObjects } from "@/lib/commands/walk";
import { auditDoc, auditSummary } from "@/lib/design/audit";
import { findInstances } from "@/lib/design/components";

export function inspectDoc(doc: FolioDoc) {
  const artboards = (doc.artboards ?? []).map((a) => ({
    id: a.id,
    name: a.name,
    width: Math.round(a.width),
    height: Math.round(a.height),
    x: Math.round(a.x),
    y: Math.round(a.y),
    kind: a.kind ?? null,
    parentId: a.parentId ?? null,
    sourceId: a.sourceId ?? null,
    sourceUrl: a.sourceUrl ?? null,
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
    styleId?: string;
    componentId?: string;
    componentRole?: "main" | "instance";
    variantId?: string;
  }[] = [];
  walkObjects(doc, (h) => {
    objects.push({
      id: h.obj.id,
      type: h.obj.type,
      name: h.obj.name,
      artboardId: h.obj.artboardId ?? null,
      layerId: h.layer.id,
      bindKey: h.obj.type === "text" ? h.obj.bindKey : undefined,
      styleId: h.obj.styleId,
      componentId: h.obj.type === "group" ? h.obj.componentId : undefined,
      componentRole: h.obj.type === "group" ? h.obj.componentRole : undefined,
      variantId: h.obj.type === "group" ? h.obj.variantId : undefined,
    });
  });
  const rawIssues = auditDoc(doc);
  const issues = rawIssues.map((i) => ({
    id: i.id,
    kind: i.kind,
    severity: i.severity,
    title: i.title,
    detail: i.detail,
    objectIds: i.objectIds,
    artboardId: i.artboardId ?? null,
    fix: i.fix ? { label: i.fix.label, commands: i.fix.commands } : null,
  }));
  return {
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    artboards,
    layers,
    objects,
    tokens: doc.tokens ?? [],
    styles: doc.styles ?? [],
    components: (doc.components ?? []).map((c) => ({
      id: c.id,
      name: c.name,
      description: c.description,
      thumbnail: c.thumbnail,
      instanceCount: findInstances(doc, c.id).length,
      variants: c.variants.map((v) => ({ id: v.id, name: v.name })),
    })),
    bindKeys: collectBindings(doc),
    assets: (doc.assets ?? []).map((a) => ({
      id: a.id,
      name: a.name,
      kind: a.kind,
      source: a.source,
      sourceLabel: a.sourceLabel ?? null,
      favorite: a.favorite === true,
      width: a.width,
      height: a.height,
    })),
    sources: (doc.sources ?? []).map((s) => ({
      id: s.id,
      kind: s.kind,
      mode: s.mode,
      name: s.name,
      origin: s.origin,
      url: s.url,
      viewport: s.viewport,
      width: s.width,
      height: s.height,
      interactive: s.interactive,
      notes: s.notes,
      palette: s.palette ?? [],
      frame: s.frameStatus ? { state: s.frameStatus.state, reason: s.frameStatus.reason } : null,
      coopStatus: s.coopStatus ?? null,
      coopSelectedId: s.coopSelectedId ?? null,
      coopCapabilities: s.coopCapabilities ?? [],
      nodes: (s.coopNodes ?? []).map((n) => ({ id: n.id, name: n.name, role: n.role })),
      tokens: (s.coopTokens ?? []).map((t) => ({ name: t.name, kind: t.kind, value: t.value })),
    })),
    audit: { ...auditSummary(rawIssues), issues },
  };
}

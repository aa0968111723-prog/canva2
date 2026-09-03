import type { FolioCommand } from "@/lib/commands/types";
import { walkObjects } from "@/lib/commands/walk";
import type { ExternalSource, FolioDoc, TextObj } from "@/lib/documents/types";
import type { MutationCapability } from "./protocol.ts";
import type { ColorPatch, SizePatch, SpacingPatch, TextPatch, TokenPatch } from "./schema.ts";

function tokenIdOf(source: ExternalSource, name: string) {
  return `bridge-${source.id.slice(0, 8)}-${name}`.slice(0, 48);
}

function textsForNode(doc: FolioDoc, source: ExternalSource, nodeId: string): TextObj[] {
  const boards = new Set((doc.artboards ?? []).filter((a) => a.sourceId === source.id).map((a) => a.id));
  const hits: TextObj[] = [];
  walkObjects(doc, (h) => {
    if (h.obj.type !== "text") return;
    const bind = h.obj.bindKey;
    const onBoard = h.obj.artboardId ? boards.has(h.obj.artboardId) : false;
    if (bind === nodeId || bind === `site:${nodeId}` || (onBoard && h.obj.name === nodeId)) {
      hits.push(h.obj);
    }
  });
  return hits;
}

function objectsForNode(doc: FolioDoc, source: ExternalSource, nodeId: string) {
  const boards = new Set((doc.artboards ?? []).filter((a) => a.sourceId === source.id).map((a) => a.id));
  const ids: string[] = [];
  walkObjects(doc, (h) => {
    const onBoard = h.obj.artboardId ? boards.has(h.obj.artboardId) : false;
    const bind = "bindKey" in h.obj ? h.obj.bindKey : undefined;
    if (bind === nodeId || bind === `site:${nodeId}` || (onBoard && h.obj.name === nodeId)) ids.push(h.obj.id);
  });
  return ids;
}

export function translateSiteChange(
  doc: FolioDoc,
  source: ExternalSource,
  capability: MutationCapability,
  patch: unknown,
): FolioCommand[] {
  switch (capability) {
    case "updateText": {
      const p = patch as TextPatch;
      const texts = textsForNode(doc, source, p.nodeId);
      if (texts.length) {
        return [{ op: "updateText", ids: texts.map((t) => t.id), text: p.text }];
      }
      return [];
    }
    case "updateColor": {
      const p = patch as ColorPatch;
      const name = p.token || p.nodeId || "color";
      const id = tokenIdOf(source, name);
      const existing = (doc.tokens ?? []).find((t) => t.id === id || t.name === `${source.name} / ${name}`);
      return [
        {
          op: "updateToken",
          token: {
            id: existing?.id ?? id,
            name: existing?.name ?? `${source.name} / ${name}`,
            kind: "color",
            value: p.color,
          },
          replaceUsage: true,
        },
      ];
    }
    case "updateToken": {
      const p = patch as TokenPatch;
      const id = tokenIdOf(source, p.name);
      const existing = (doc.tokens ?? []).find((t) => t.id === id || t.name.endsWith(` / ${p.name}`));
      return [
        {
          op: "updateToken",
          token: {
            id: existing?.id ?? id,
            name: existing?.name ?? `${source.name} / ${p.name}`,
            kind: p.kind ?? "color",
            value: p.value,
          },
          replaceUsage: true,
        },
      ];
    }
    case "updateSize": {
      const p = patch as SizePatch;
      const commands: FolioCommand[] = [];
      if (!p.nodeId) {
        commands.push({
          op: "updateSite",
          sourceId: source.id,
          patch: {
            width: p.width,
            height: p.height,
            viewport: p.width || p.height ? "custom" : undefined,
          },
        });
        return commands;
      }
      const ids = objectsForNode(doc, source, p.nodeId);
      if (ids.length === 1) {
        commands.push({
          op: "updateObject",
          id: ids[0]!,
          patch: { width: p.width, height: p.height },
        });
      } else if (!ids.length) {
        commands.push({
          op: "updateSite",
          sourceId: source.id,
          patch: { width: p.width, height: p.height, viewport: "custom" },
        });
      }
      return commands;
    }
    case "updateSpacing": {
      const p = patch as SpacingPatch;
      const name = `${p.nodeId}-space`;
      const id = tokenIdOf(source, name);
      const value = String(p.padding ?? p.gap ?? p.margin ?? 0);
      return [
        {
          op: "updateToken",
          token: {
            id,
            name: `${source.name} / ${name}`,
            kind: "spacing",
            value,
          },
        },
      ];
    }
    default:
      return [];
  }
}

export function changeSummary(capability: MutationCapability, patch: unknown): string {
  switch (capability) {
    case "updateText": {
      const p = patch as TextPatch;
      return `文字「${p.nodeId}」→ ${p.text.slice(0, 24)}`;
    }
    case "updateColor": {
      const p = patch as ColorPatch;
      return `顏色 ${p.token || p.nodeId || ""} → ${p.color}`;
    }
    case "updateToken": {
      const p = patch as TokenPatch;
      return `Token ${p.name} → ${p.value}`;
    }
    case "updateSize": {
      const p = patch as SizePatch;
      return `尺寸 ${p.nodeId || "畫板"} → ${p.width ?? "?"}×${p.height ?? "?"}`;
    }
    case "updateSpacing": {
      const p = patch as SpacingPatch;
      return `間距 ${p.nodeId}`;
    }
    default:
      return "網站變更";
  }
}

export function proposeFromChange(
  title: string,
  commands: FolioCommand[],
  summary?: string,
): FolioCommand {
  return { op: "proposeChanges", title, summary, commands };
}

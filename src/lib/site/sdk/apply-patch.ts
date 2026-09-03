import { applyCommand } from "@/lib/commands/apply.ts";
import { walkObjects } from "@/lib/commands/walk.ts";
import type { FolioCommand } from "@/lib/commands/types";
import type { FolioDoc } from "@/lib/documents/types";
import type { MutationCapability } from "@/lib/site/bridge/protocol.ts";
import type { ColorPatch, SizePatch, SpacingPatch, TextPatch, TokenPatch } from "@/lib/site/bridge/schema.ts";

export function commandsForSdkPatch(doc: FolioDoc, capability: MutationCapability, patch: unknown): FolioCommand[] {
  switch (capability) {
    case "updateText": {
      const p = patch as TextPatch;
      const ids: string[] = [];
      walkObjects(doc, (h) => {
        if (h.obj.type !== "text") return;
        if (h.obj.bindKey === p.nodeId || h.obj.id === p.nodeId || h.obj.name === p.nodeId) ids.push(h.obj.id);
      });
      return ids.length ? [{ op: "updateText", ids, text: p.text }] : [];
    }
    case "updateColor": {
      const p = patch as ColorPatch;
      const name = p.token || p.nodeId || "brand";
      const existing = (doc.tokens ?? []).find((t) => t.id === name || t.name === name);
      return [
        {
          op: "updateToken",
          token: { id: existing?.id ?? name, name: existing?.name ?? name, kind: "color", value: p.color },
          replaceUsage: true,
        },
      ];
    }
    case "updateToken": {
      const p = patch as TokenPatch;
      const existing = (doc.tokens ?? []).find((t) => t.id === p.name || t.name === p.name || t.name.endsWith(p.name));
      return [
        {
          op: "updateToken",
          token: {
            id: existing?.id ?? p.name,
            name: existing?.name ?? p.name,
            kind: p.kind ?? existing?.kind ?? "color",
            value: p.value,
          },
          replaceUsage: true,
        },
      ];
    }
    case "updateSize": {
      const p = patch as SizePatch;
      if (!p.nodeId) return [];
      const ids: string[] = [];
      walkObjects(doc, (h) => {
        if (h.obj.id === p.nodeId || h.obj.name === p.nodeId || ("bindKey" in h.obj && h.obj.bindKey === p.nodeId)) ids.push(h.obj.id);
      });
      if (!ids.length) return [];
      return [{ op: "updateObject", id: ids[0]!, patch: { width: p.width, height: p.height } }];
    }
    case "updateSpacing": {
      const p = patch as SpacingPatch;
      const value = String(p.padding ?? p.gap ?? p.margin ?? 16);
      const existing = (doc.tokens ?? []).find((t) => t.kind === "spacing");
      return [
        {
          op: "updateToken",
          token: { id: existing?.id ?? "pad", name: existing?.name ?? "內距", kind: "spacing", value },
        },
      ];
    }
    default:
      return [];
  }
}

export function applySdkPatch(doc: FolioDoc, capability: MutationCapability, patch: unknown): FolioDoc {
  const commands = commandsForSdkPatch(doc, capability, patch);
  let next = doc;
  for (const cmd of commands) {
    const result = applyCommand(next, cmd);
    if (result.ok && result.doc) next = result.doc;
  }
  return next;
}

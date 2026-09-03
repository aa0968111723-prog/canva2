import type { FolioDoc, VecObj } from "@/lib/documents/types";
import type { BridgeMetadata, BridgeNode, BridgeToken } from "@/lib/site/bridge/schema.ts";
import { walkObjects } from "@/lib/commands/walk.ts";

function roleOf(obj: VecObj): string {
  if (obj.type === "text") return obj.bindKey ? "text" : "text";
  if (obj.type === "rect" && /button|cta|btn|按鈕/i.test(obj.name)) return "button";
  if (obj.type === "rect" && /image|photo|poster|圖|視覺/i.test(obj.name)) return "image";
  return obj.type;
}

export function documentToBridge(doc: FolioDoc): {
  metadata: BridgeMetadata;
  nodes: BridgeNode[];
  tokens: BridgeToken[];
} {
  const nodes: BridgeNode[] = [];
  const seen = new Set<string>();
  walkObjects(doc, (h) => {
    const obj = h.obj;
    const bind = "bindKey" in obj ? obj.bindKey : undefined;
    const id = bind || obj.id;
    if (seen.has(id)) return;
    seen.add(id);
    const node: BridgeNode = {
      id,
      name: obj.name.slice(0, 80) || id,
      role: roleOf(obj),
      bindKey: bind,
      width: "width" in obj && typeof obj.width === "number" ? obj.width : undefined,
      height: "height" in obj && typeof obj.height === "number" ? obj.height : undefined,
      x: obj.x,
      y: obj.y,
      text: obj.type === "text" ? obj.text : undefined,
    };
    nodes.push(node);
  });
  const tokens: BridgeToken[] = (doc.tokens ?? []).map((t) => ({
    name: t.name,
    value: t.value,
    kind: t.kind,
  }));
  return {
    metadata: {
      title: doc.name.slice(0, 80) || "Folio",
      width: doc.width,
      height: doc.height,
    },
    nodes: nodes.slice(0, 80),
    tokens: tokens.slice(0, 80),
  };
}

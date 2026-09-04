import type { FolioDoc, VecObj } from "@/lib/documents/types";
import { OBJECT_TYPE_LABEL } from "@/lib/editor/catalog";

export type ObjectRow = {
  id: string;
  name: string;
  objType: VecObj["type"];
  layerId: string;
  parentId: string | null;
  depth: number;
  visible: boolean;
  locked: boolean;
  hasChildren: boolean;
  componentRole?: "main" | "instance";
};

export function objectLabel(obj: VecObj) {
  return obj.name || OBJECT_TYPE_LABEL[obj.type] || obj.type;
}

export function collectObjectRows(
  doc: FolioDoc,
  opts: { boardId?: string | null; query?: string; collapsed?: Set<string> } = {},
): ObjectRow[] {
  const query = (opts.query ?? "").trim().toLowerCase();
  const collapsed = opts.collapsed ?? new Set<string>();
  const rows: ObjectRow[] = [];

  const walk = (list: VecObj[], layerId: string, parentId: string | null, depth: number): ObjectRow[] => {
    const out: ObjectRow[] = [];
    for (const obj of [...list].reverse()) {
      if (opts.boardId && obj.artboardId && obj.artboardId !== opts.boardId) continue;
      const hasChildren = obj.type === "group" && obj.children.length > 0;
      const childRows = hasChildren ? walk(obj.children, layerId, obj.id, depth + 1) : [];
      const role = obj.type === "group" && obj.componentId ? (obj.componentRole === "main" ? "main" : "instance") : undefined;
      const roleLabel = role === "main" ? "主元件" : role === "instance" ? "實例" : "";
      const row: ObjectRow = {
        id: obj.id,
        name: objectLabel(obj),
        objType: obj.type,
        layerId,
        parentId,
        depth,
        visible: obj.visible,
        locked: obj.locked,
        hasChildren,
        componentRole: role,
      };
      const selfMatch =
        !query ||
        row.name.toLowerCase().includes(query) ||
        obj.type.includes(query) ||
        (!!roleLabel && roleLabel.includes(query));
      if (!selfMatch && !childRows.length) continue;
      out.push(row);
      if (hasChildren && (query || !collapsed.has(obj.id))) out.push(...childRows);
    }
    return out;
  };

  for (const layer of [...doc.layers].reverse()) {
    if (layer.kind !== "vector") continue;
    rows.push(...walk(layer.objects, layer.id, null, 0));
  }
  return rows;
}

export function reorderSiblings<T extends { id: string }>(list: T[], fromId: string, toId: string, place: "before" | "after"): T[] | null {
  if (fromId === toId) return null;
  const from = list.findIndex((x) => x.id === fromId);
  const to = list.findIndex((x) => x.id === toId);
  if (from < 0 || to < 0) return null;
  const next = [...list];
  const [item] = next.splice(from, 1);
  if (!item) return null;
  let insert = next.findIndex((x) => x.id === toId);
  if (insert < 0) return null;
  if (place === "after") insert += 1;
  next.splice(insert, 0, item);
  return next;
}

export function reorderInTree(objects: VecObj[], fromId: string, toId: string, place: "before" | "after"): VecObj[] | null {
  const direct = reorderSiblings(objects, fromId, toId, place);
  if (direct) return direct;
  let changed = false;
  const mapped = objects.map((o) => {
    if (o.type !== "group") return o;
    const inner = reorderInTree(o.children, fromId, toId, place);
    if (!inner) return o;
    changed = true;
    return { ...o, children: inner };
  });
  return changed ? mapped : null;
}

export function mixedValue<T>(values: T[]): { mixed: boolean; value: T | undefined } {
  if (!values.length) return { mixed: false, value: undefined };
  const first = values[0];
  const mixed = values.some((v) => v !== first);
  return { mixed, value: mixed ? undefined : first };
}

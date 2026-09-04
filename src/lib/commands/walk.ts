import type { FolioDoc, GroupObj, Layer, VecObj } from "@/lib/documents/types";

export type ObjHit = { obj: VecObj; layer: Layer; parent: GroupObj | null };

export function walkObjects(doc: FolioDoc, visit: (hit: ObjHit) => void) {
  for (const layer of doc.layers) {
    const walk = (list: VecObj[], parent: GroupObj | null) => {
      for (const obj of list) {
        visit({ obj, layer, parent });
        if (obj.type === "group") walk(obj.children, obj);
      }
    };
    walk(layer.objects, null);
  }
}

export function findObject(doc: FolioDoc, id: string): ObjHit | null {
  let hit: ObjHit | null = null;
  walkObjects(doc, (h) => {
    if (!hit && h.obj.id === id) hit = h;
  });
  return hit;
}

export function collectObjectIds(doc: FolioDoc): string[] {
  const ids: string[] = [];
  walkObjects(doc, (h) => ids.push(h.obj.id));
  return ids;
}

export function mapObjectTree(objects: VecObj[], fn: (obj: VecObj) => VecObj): VecObj[] {
  return objects.map((obj) => {
    const next = fn(obj);
    if (next.type === "group") {
      const sameKids = obj.type === "group" && next.children === obj.children;
      return { ...next, children: sameKids ? mapObjectTree(obj.children, fn) : next.children };
    }
    return next;
  });
}

export function mapByIds(objects: VecObj[], ids: Set<string>, fn: (obj: VecObj) => VecObj): VecObj[] {
  return objects.map((obj) => {
    const next = ids.has(obj.id) ? fn(obj) : obj;
    if (next.type === "group") return { ...next, children: mapByIds(next.children, ids, fn) };
    return next;
  });
}

export function deleteByIds(objects: VecObj[], ids: Set<string>): VecObj[] {
  const out: VecObj[] = [];
  for (const obj of objects) {
    if (ids.has(obj.id)) continue;
    if (obj.type === "group") out.push({ ...obj, children: deleteByIds(obj.children, ids) });
    else out.push(obj);
  }
  return out;
}

export function replaceObject(objects: VecObj[], id: string, next: VecObj): { objects: VecObj[]; found: boolean } {
  let found = false;
  const mapped = objects.map((obj) => {
    if (obj.id === id) {
      found = true;
      return next;
    }
    if (obj.type === "group") {
      const inner = replaceObject(obj.children, id, next);
      if (inner.found) {
        found = true;
        return { ...obj, children: inner.objects };
      }
    }
    return obj;
  });
  return { objects: mapped, found };
}

export function countObjects(doc: FolioDoc): number {
  let n = 0;
  walkObjects(doc, () => {
    n += 1;
  });
  return n;
}

export function summarizeDoc(doc: FolioDoc): string {
  const boards = doc.artboards?.length ?? 0;
  const objs = countObjects(doc);
  const tokens = doc.tokens?.length ?? 0;
  const sources = doc.sources?.length ?? 0;
  const boardPart = boards ? `${boards} 塊畫板` : "無畫板";
  const tokenPart = tokens ? `、${tokens} 個 token` : "";
  const sourcePart = sources ? `、${sources} 個網站來源` : "";
  return `「${doc.name}」${boardPart}、${objs} 個物件${tokenPart}${sourcePart}`;
}

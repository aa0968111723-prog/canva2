import type { ComponentDef, ComponentVariant, FolioDoc, GroupObj, VecObj } from "@/lib/documents/types";
import { makeGroup } from "@/lib/documents/factory";
import { objWorldBounds, translateObj, unionBounds } from "@/lib/editor/geometry";
import { uid } from "@/lib/utils";

export function cloneWithNewIds(obj: VecObj): VecObj {
  const next = { ...obj, id: uid() };
  if (next.type === "group") next.children = next.children.map(cloneWithNewIds);
  return next;
}

export function toLocalTree(objects: VecObj[]): { objects: VecObj[]; width: number; height: number } {
  if (!objects.length) return { objects: [], width: 1, height: 1 };
  const box = unionBounds(objects.map(objWorldBounds));
  return {
    objects: objects.map((o) => translateObj(cloneWithNewIds(o), -box.x, -box.y)),
    width: Math.max(1, box.width),
    height: Math.max(1, box.height),
  };
}

export function placeVariant(variant: ComponentVariant, x: number, y: number): VecObj[] {
  return variant.objects.map((o) => translateObj(cloneWithNewIds(o), x, y));
}

export function makeInstance(
  def: ComponentDef,
  variant: ComponentVariant,
  x: number,
  y: number,
  artboardId?: string | null,
): GroupObj {
  const children = placeVariant(variant, x, y);
  const box = children.length ? unionBounds(children.map(objWorldBounds)) : { x, y, width: 1, height: 1 };
  return makeGroup(children, {
    name: def.name,
    x: box.x,
    y: box.y,
    width: box.width,
    height: box.height,
    artboardId: artboardId ?? null,
    componentId: def.id,
    variantId: variant.id,
  });
}

export function findInstances(doc: FolioDoc, componentId: string): GroupObj[] {
  const out: GroupObj[] = [];
  const visit = (list: VecObj[]) => {
    for (const o of list) {
      if (o.type === "group") {
        if (o.componentId === componentId) out.push(o);
        visit(o.children);
      }
    }
  };
  for (const l of doc.layers) visit(l.objects);
  return out;
}

export function syncInstance(instance: GroupObj, def: ComponentDef): GroupObj {
  const variant = def.variants.find((v) => v.id === instance.variantId) ?? def.variants[0];
  if (!variant) return instance;
  const children = placeVariant(variant, instance.x, instance.y);
  const box = children.length ? unionBounds(children.map(objWorldBounds)) : objWorldBounds(instance);
  return {
    ...instance,
    width: box.width,
    height: box.height,
    children,
    name: instance.name || def.name,
  };
}

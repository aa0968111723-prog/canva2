import type { CommandSource, FolioCommand, ProposeChangesCommand } from "@/lib/commands/types";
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

export function isComponentInstance(obj: VecObj | null | undefined): obj is GroupObj {
  return !!obj && obj.type === "group" && !!obj.componentId;
}

export function isMainInstance(obj: VecObj | null | undefined): boolean {
  return isComponentInstance(obj) && obj.componentRole === "main";
}

export function makeInstance(
  def: ComponentDef,
  variant: ComponentVariant,
  x: number,
  y: number,
  artboardId?: string | null,
  role: "main" | "instance" = "instance",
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
    componentRole: role,
  });
}

export function findInstances(doc: FolioDoc, componentId: string, variantId?: string): GroupObj[] {
  const out: GroupObj[] = [];
  const visit = (list: VecObj[]) => {
    for (const o of list) {
      if (o.type === "group") {
        if (o.componentId === componentId && (!variantId || o.variantId === variantId)) out.push(o);
        visit(o.children);
      }
    }
  };
  for (const l of doc.layers) visit(l.objects);
  return out;
}

export function componentImpact(doc: FolioDoc, componentId: string, variantId?: string) {
  const instances = findInstances(doc, componentId, variantId);
  const mains = instances.filter((o) => o.componentRole === "main");
  const copies = instances.filter((o) => o.componentRole !== "main");
  return { instances, mains, copies, count: instances.length };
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
    name: instance.componentRole === "main" ? def.name : instance.name || def.name,
    componentId: def.id,
    variantId: variant.id,
  };
}

export function detachInstance(obj: VecObj): VecObj {
  if (obj.type !== "group" || !obj.componentId) return obj;
  return { ...obj, componentId: undefined, variantId: undefined, componentRole: undefined };
}

export function captureInstanceVariant(instance: GroupObj): { objects: VecObj[]; width: number; height: number } {
  return toLocalTree(instance.children.length ? instance.children : [instance]);
}

function paintColor(obj: VecObj): string {
  let raw = "#8a909a";
  if (obj.fill.kind === "solid") raw = obj.fill.color;
  else if (obj.fill.kind === "linear" || obj.fill.kind === "radial") raw = obj.fill.stops[0]?.color ?? "#c5ccd6";
  else if (obj.stroke.width > 0) raw = obj.stroke.color;
  return /^#[0-9a-fA-F]{3,8}$|^[a-zA-Z]+$/.test(raw) ? raw : "#8a909a";
}

export function variantThumbSvg(objects: VecObj[], w = 96, h = 56): string {
  if (!objects.length) {
    const empty = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#1c1c1f"/></svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(empty)}`;
  }
  const box = unionBounds(objects.map(objWorldBounds));
  const sx = box.width ? (w - 10) / box.width : 1;
  const sy = box.height ? (h - 10) / box.height : 1;
  const s = Math.min(sx, sy);
  const ox = (w - box.width * s) / 2 - box.x * s;
  const oy = (h - box.height * s) / 2 - box.y * s;
  const rects: string[] = [];
  const walk = (list: VecObj[]) => {
    for (const o of list) {
      const b = objWorldBounds(o);
      const x = (b.x * s + ox).toFixed(1);
      const y = (b.y * s + oy).toFixed(1);
      const rw = Math.max(1, b.width * s).toFixed(1);
      const rh = Math.max(1, b.height * s).toFixed(1);
      rects.push(
        `<rect x="${x}" y="${y}" width="${rw}" height="${rh}" rx="${o.type === "ellipse" ? Number(rw) / 2 : 1}" fill="${paintColor(o)}" opacity="${Math.max(0.25, o.opacity)}"/>`,
      );
      if (o.type === "group") walk(o.children);
    }
  };
  walk(objects);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect width="${w}" height="${h}" fill="#141416"/>${rects.join("")}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function withThumbs(def: ComponentDef): ComponentDef {
  const variants = def.variants.map((v) => ({
    ...v,
    thumbnail: v.thumbnail || variantThumbSvg(v.objects),
  }));
  return {
    ...def,
    variants,
    thumbnail: def.thumbnail || variants[0]?.thumbnail,
    updatedAt: def.updatedAt ?? Date.now(),
  };
}

function syncCommandsOf(cmd: FolioCommand): Extract<FolioCommand, { op: "updateComponent" }>[] {
  if (cmd.op === "updateComponent" && cmd.sync === true) return [cmd];
  if (cmd.op === "batch") {
    return cmd.commands.filter((c): c is Extract<FolioCommand, { op: "updateComponent" }> => c.op === "updateComponent" && c.sync === true);
  }
  return [];
}

export function componentSyncProposal(doc: FolioDoc, cmd: FolioCommand, source: CommandSource): ProposeChangesCommand | null {
  if (source === "canvas" || source === "shortcut") return null;
  if (cmd.op === "proposeChanges") return null;
  const syncs = syncCommandsOf(cmd);
  if (!syncs.length) return null;
  const first = syncs[0]!;
  const impact = componentImpact(doc, first.componentId, first.variantId);
  if (!impact.count) return null;
  const def = (doc.components ?? []).find((c) => c.id === first.componentId);
  return {
    op: "proposeChanges",
    title: `同步「${def?.name ?? "元件"}」`,
    summary: `代理想更新 ${impact.count} 個實例（主元件 ${impact.mains.length}、副本 ${impact.copies.length}）。確認後才寫入，可預覽、拒絕或撤銷。`,
    commands: cmd.op === "batch" ? cmd.commands : [cmd],
  };
}

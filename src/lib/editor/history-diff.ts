import type { FolioDoc, VecObj } from "@/lib/documents/types";
import { summarizeDoc, walkObjects } from "@/lib/commands/walk";

export type DiffItem = {
  id: string;
  name: string;
  type: string;
  field?: string;
  from?: string;
  to?: string;
};

export type DocDiff = {
  before: string;
  after: string;
  added: DiffItem[];
  removed: DiffItem[];
  changed: DiffItem[];
};

type Fingerprint = {
  id: string;
  name: string;
  type: string;
  x: number;
  y: number;
  rotation: number;
  text: string;
  w: number;
  h: number;
  fill: string;
};

function fillKey(obj: VecObj) {
  if (obj.fill.kind === "solid") return `${obj.fill.color}@${obj.fill.opacity}`;
  if (obj.fill.kind === "none") return "none";
  return obj.fill.kind;
}

function sizeOf(obj: VecObj): { w: number; h: number } {
  if (obj.type === "line" || obj.type === "path") return { w: 0, h: 0 };
  if ("width" in obj && "height" in obj) return { w: obj.width as number, h: obj.height as number };
  return { w: 0, h: 0 };
}

function fingerprint(obj: VecObj): Fingerprint {
  const size = sizeOf(obj);
  return {
    id: obj.id,
    name: obj.name,
    type: obj.type,
    x: Math.round(obj.x * 10) / 10,
    y: Math.round(obj.y * 10) / 10,
    rotation: Math.round((obj.rotation ?? 0) * 10) / 10,
    text: obj.type === "text" ? obj.text : "",
    w: Math.round(size.w * 10) / 10,
    h: Math.round(size.h * 10) / 10,
    fill: fillKey(obj),
  };
}

function collect(doc: FolioDoc) {
  const map = new Map<string, Fingerprint>();
  walkObjects(doc, (h) => {
    map.set(h.obj.id, fingerprint(h.obj));
  });
  return map;
}

function pushChange(out: DiffItem[], id: string, name: string, type: string, field: string, from: string, to: string) {
  if (from === to) return;
  out.push({ id, name, type, field, from, to });
}

export function diffDocs(before: FolioDoc, after: FolioDoc): DocDiff {
  const a = collect(before);
  const b = collect(after);
  const added: DiffItem[] = [];
  const removed: DiffItem[] = [];
  const changed: DiffItem[] = [];
  for (const [id, next] of b) {
    const prev = a.get(id);
    if (!prev) {
      added.push({ id, name: next.name, type: next.type });
      continue;
    }
    pushChange(changed, id, next.name, next.type, "名稱", prev.name, next.name);
    pushChange(changed, id, next.name, next.type, "位置", `${prev.x},${prev.y}`, `${next.x},${next.y}`);
    pushChange(changed, id, next.name, next.type, "旋轉", String(prev.rotation), String(next.rotation));
    pushChange(changed, id, next.name, next.type, "尺寸", `${prev.w}×${prev.h}`, `${next.w}×${next.h}`);
    pushChange(changed, id, next.name, next.type, "填色", prev.fill, next.fill);
    if (prev.text !== next.text) pushChange(changed, id, next.name, next.type, "文字", prev.text, next.text);
  }
  for (const [id, prev] of a) {
    if (!b.has(id)) removed.push({ id, name: prev.name, type: prev.type });
  }
  return {
    before: summarizeDoc(before),
    after: summarizeDoc(after),
    added,
    removed,
    changed,
  };
}

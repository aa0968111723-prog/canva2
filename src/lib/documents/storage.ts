import type { DocMeta, FolioDoc } from "@/lib/documents/types";
import { thumbnailDataUrl } from "@/lib/editor/draw";
import { serializeLayerPixels } from "@/lib/editor/pixel-bank";
import { uid } from "@/lib/utils";

const DB = "folio-studio";
const VER = 2;
export const MAX_VERSIONS = 20;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
      if (!db.objectStoreNames.contains("drafts")) db.createObjectStore("drafts", { keyPath: "id" });
      if (!db.objectStoreNames.contains("versions")) {
        const vs = db.createObjectStore("versions", { keyPath: "id" });
        vs.createIndex("byDoc", "docId", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export type DraftRecord = {
  id: string;
  packed: FolioDoc;
  updatedAt: number;
};

export type VersionMeta = {
  id: string;
  docId: string;
  name: string;
  at: number;
  source: string;
  summary: string;
};

export type VersionRecord = VersionMeta & { packed: FolioDoc };

let memory: {
  docs: Map<string, FolioDoc>;
  meta: Map<string, DocMeta>;
  drafts: Map<string, DraftRecord>;
  versions: Map<string, VersionRecord>;
} | null = null;
let idbOk = true;

function mem() {
  if (!memory) memory = { docs: new Map(), meta: new Map(), drafts: new Map(), versions: new Map() };
  return memory;
}

export function idbAvailable() {
  return idbOk && typeof indexedDB !== "undefined";
}

async function withDb<T>(fn: (db: IDBDatabase) => Promise<T>): Promise<T> {
  if (typeof indexedDB === "undefined") {
    idbOk = false;
    throw new Error("no idb");
  }
  try {
    const db = await openDb();
    try {
      return await fn(db);
    } finally {
      db.close();
    }
  } catch (e) {
    idbOk = false;
    throw e;
  }
}

function toMeta(doc: FolioDoc, thumbnail: string | null): DocMeta {
  return {
    id: doc.id,
    name: doc.name,
    width: doc.width,
    height: doc.height,
    dpi: doc.dpi,
    unit: doc.unit,
    background: doc.background,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    openedAt: doc.openedAt,
    thumbnail,
    boards: doc.artboards?.length,
  };
}

export function packDoc(doc: FolioDoc): FolioDoc {
  const layers = doc.layers.map((l) => {
    if (l.kind !== "pixel") return { ...l, pixels: undefined, pixelsByBoard: undefined };
    const packed = serializeLayerPixels(l.id);
    return { ...l, pixels: packed.pixels ?? l.pixels, pixelsByBoard: packed.pixelsByBoard ?? l.pixelsByBoard };
  });
  return { ...doc, layers };
}

export async function saveDocument(doc: FolioDoc, thumbnail?: string | null): Promise<void> {
  const packed = packDoc(doc);
  let thumb = thumbnail ?? null;
  try {
    if (thumb == null) thumb = thumbnailDataUrl(packed);
  } catch {
    thumb = null;
  }
  const meta = toMeta(packed, thumb);
  mem().docs.set(packed.id, packed);
  mem().meta.set(packed.id, meta);
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      const tx = db.transaction(["docs", "meta"], "readwrite");
      tx.objectStore("docs").put(packed);
      tx.objectStore("meta").put(meta);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* memory fallback */
  }
}

export async function loadDocument(id: string): Promise<FolioDoc | null> {
  const hit = mem().docs.get(id);
  if (hit) return structuredClone(hit);
  if (!idbAvailable()) return null;
  try {
    return await withDb(async (db) => {
      const tx = db.transaction("docs", "readonly");
      const rec = await new Promise<FolioDoc | undefined>((resolve, reject) => {
        const r = tx.objectStore("docs").get(id);
        r.onsuccess = () => resolve(r.result as FolioDoc | undefined);
        r.onerror = () => reject(r.error);
      });
      if (rec) mem().docs.set(id, rec);
      return rec ? structuredClone(rec) : null;
    });
  } catch {
    return null;
  }
}

export async function listDocuments(): Promise<DocMeta[]> {
  if (idbAvailable()) {
    try {
      const list = await withDb(async (db) => {
        const tx = db.transaction("meta", "readonly");
        return await new Promise<DocMeta[]>((resolve, reject) => {
          const r = tx.objectStore("meta").getAll();
          r.onsuccess = () => resolve((r.result as DocMeta[]) ?? []);
          r.onerror = () => reject(r.error);
        });
      });
      for (const m of list) mem().meta.set(m.id, m);
      return list.sort((a, b) => b.openedAt - a.openedAt);
    } catch {
      /* fall through */
    }
  }
  return [...mem().meta.values()].sort((a, b) => b.openedAt - a.openedAt);
}

export async function deleteDocument(id: string): Promise<void> {
  mem().docs.delete(id);
  mem().meta.delete(id);
  mem().drafts.delete(id);
  for (const [vid, rec] of [...mem().versions]) {
    if (rec.docId === id) mem().versions.delete(vid);
  }
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      const names = ["docs", "meta", "drafts", "versions"].filter((n) => db.objectStoreNames.contains(n));
      const tx = db.transaction(names, "readwrite");
      if (names.includes("docs")) tx.objectStore("docs").delete(id);
      if (names.includes("meta")) tx.objectStore("meta").delete(id);
      if (names.includes("drafts")) tx.objectStore("drafts").delete(id);
      if (names.includes("versions")) {
        const vs = tx.objectStore("versions");
        const index = vs.indexNames.contains("byDoc") ? vs.index("byDoc") : null;
        if (index) {
          const req = index.getAllKeys(id);
          await new Promise<void>((resolve, reject) => {
            req.onsuccess = () => {
              for (const key of (req.result as IDBValidKey[]) ?? []) vs.delete(key);
              resolve();
            };
            req.onerror = () => reject(req.error);
          });
        }
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* ignore */
  }
}

export async function saveDraft(doc: FolioDoc): Promise<void> {
  const packed = packDoc(doc);
  const rec: DraftRecord = { id: packed.id, packed, updatedAt: packed.updatedAt };
  mem().drafts.set(rec.id, rec);
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      if (!db.objectStoreNames.contains("drafts")) return;
      const tx = db.transaction("drafts", "readwrite");
      tx.objectStore("drafts").put(rec);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* memory fallback */
  }
}

export async function loadDraft(id: string): Promise<DraftRecord | null> {
  const hit = mem().drafts.get(id);
  if (hit) return { ...hit, packed: structuredClone(hit.packed) };
  if (!idbAvailable()) return null;
  try {
    return await withDb(async (db) => {
      if (!db.objectStoreNames.contains("drafts")) return null;
      const tx = db.transaction("drafts", "readonly");
      const rec = await new Promise<DraftRecord | undefined>((resolve, reject) => {
        const r = tx.objectStore("drafts").get(id);
        r.onsuccess = () => resolve(r.result as DraftRecord | undefined);
        r.onerror = () => reject(r.error);
      });
      if (rec) mem().drafts.set(id, rec);
      return rec ? { ...rec, packed: structuredClone(rec.packed) } : null;
    });
  } catch {
    return null;
  }
}

export async function clearDraft(id: string): Promise<void> {
  mem().drafts.delete(id);
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      if (!db.objectStoreNames.contains("drafts")) return;
      const tx = db.transaction("drafts", "readwrite");
      tx.objectStore("drafts").delete(id);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* ignore */
  }
}

export async function saveVersion(input: {
  docId: string;
  name: string;
  source: string;
  summary: string;
  packed: FolioDoc;
  at?: number;
}): Promise<VersionMeta> {
  const rec: VersionRecord = {
    id: uid(),
    docId: input.docId,
    name: input.name.slice(0, 80),
    at: input.at ?? Date.now(),
    source: input.source,
    summary: input.summary,
    packed: packDoc(input.packed),
  };
  mem().versions.set(rec.id, rec);
  const siblings = [...mem().versions.values()].filter((v) => v.docId === input.docId).sort((a, b) => a.at - b.at);
  const extras: VersionRecord[] = [];
  while (siblings.length > MAX_VERSIONS) {
    const drop = siblings.shift();
    if (drop) {
      mem().versions.delete(drop.id);
      extras.push(drop);
    }
  }
  if (!idbAvailable()) return metaOf(rec);
  try {
    await withDb(async (db) => {
      if (!db.objectStoreNames.contains("versions")) return;
      const tx = db.transaction("versions", "readwrite");
      tx.objectStore("versions").put(rec);
      for (const extra of extras) {
        tx.objectStore("versions").delete(extra.id);
      }
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* memory fallback */
  }
  return metaOf(rec);
}

export async function listVersions(docId: string): Promise<VersionMeta[]> {
  const local = [...mem().versions.values()].filter((v) => v.docId === docId);
  if (local.length || !idbAvailable()) return local.map(metaOf).sort((a, b) => b.at - a.at);
  try {
    const list = await withDb(async (db) => {
      if (!db.objectStoreNames.contains("versions")) return [] as VersionRecord[];
      const tx = db.transaction("versions", "readonly");
      const store = tx.objectStore("versions");
      if (store.indexNames.contains("byDoc")) {
        return await new Promise<VersionRecord[]>((resolve, reject) => {
          const r = store.index("byDoc").getAll(docId);
          r.onsuccess = () => resolve((r.result as VersionRecord[]) ?? []);
          r.onerror = () => reject(r.error);
        });
      }
      const all = await new Promise<VersionRecord[]>((resolve, reject) => {
        const r = store.getAll();
        r.onsuccess = () => resolve((r.result as VersionRecord[]) ?? []);
        r.onerror = () => reject(r.error);
      });
      return all.filter((v) => v.docId === docId);
    });
    for (const rec of list) mem().versions.set(rec.id, rec);
    return list.map(metaOf).sort((a, b) => b.at - a.at);
  } catch {
    return local.map(metaOf).sort((a, b) => b.at - a.at);
  }
}

export async function loadVersion(id: string): Promise<VersionRecord | null> {
  const hit = mem().versions.get(id);
  if (hit) return { ...hit, packed: structuredClone(hit.packed) };
  if (!idbAvailable()) return null;
  try {
    return await withDb(async (db) => {
      if (!db.objectStoreNames.contains("versions")) return null;
      const tx = db.transaction("versions", "readonly");
      const rec = await new Promise<VersionRecord | undefined>((resolve, reject) => {
        const r = tx.objectStore("versions").get(id);
        r.onsuccess = () => resolve(r.result as VersionRecord | undefined);
        r.onerror = () => reject(r.error);
      });
      if (rec) mem().versions.set(id, rec);
      return rec ? { ...rec, packed: structuredClone(rec.packed) } : null;
    });
  } catch {
    return null;
  }
}

export async function deleteVersion(id: string): Promise<void> {
  mem().versions.delete(id);
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      if (!db.objectStoreNames.contains("versions")) return;
      const tx = db.transaction("versions", "readwrite");
      tx.objectStore("versions").delete(id);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* ignore */
  }
}

function metaOf(rec: VersionRecord): VersionMeta {
  return { id: rec.id, docId: rec.docId, name: rec.name, at: rec.at, source: rec.source, summary: rec.summary };
}

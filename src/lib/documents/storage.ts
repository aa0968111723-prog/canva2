import type { DocMeta, FolioDoc } from "@/lib/documents/types";
import { thumbnailDataUrl } from "@/lib/editor/draw";
import { serializeLayerPixels } from "@/lib/editor/pixel-bank";

const DB = "folio-studio";
const VER = 1;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, VER);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("docs")) db.createObjectStore("docs", { keyPath: "id" });
      if (!db.objectStoreNames.contains("meta")) db.createObjectStore("meta", { keyPath: "id" });
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let memory: { docs: Map<string, FolioDoc>; meta: Map<string, DocMeta> } | null = null;
let idbOk = true;

function mem() {
  if (!memory) memory = { docs: new Map(), meta: new Map() };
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
  if (!idbAvailable()) return;
  try {
    await withDb(async (db) => {
      const tx = db.transaction(["docs", "meta"], "readwrite");
      tx.objectStore("docs").delete(id);
      tx.objectStore("meta").delete(id);
      await new Promise<void>((resolve, reject) => {
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    });
  } catch {
    /* ignore */
  }
}

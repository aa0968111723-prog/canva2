import { create } from "zustand";
import type { DocMeta } from "@/lib/documents/types";
import { listDocuments } from "@/lib/documents/storage";
import { duplicateAndSave, removeDoc } from "@/lib/editor/store";
import { loadDocument, saveDocument } from "@/lib/documents/storage";

type CabinetState = {
  docs: DocMeta[];
  loading: boolean;
  refresh: () => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  duplicate: (id: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
};

export const useCabinet = create<CabinetState>((set) => ({
  docs: [],
  loading: true,
  refresh: async () => {
    set({ loading: true });
    const docs = await listDocuments();
    set({ docs, loading: false });
  },
  rename: async (id, name) => {
    const doc = await loadDocument(id);
    if (!doc) return;
    await saveDocument({ ...doc, name, updatedAt: Date.now() });
    const docs = await listDocuments();
    set({ docs });
  },
  duplicate: async (id) => {
    await duplicateAndSave(id);
    const docs = await listDocuments();
    set({ docs });
  },
  remove: async (id) => {
    await removeDoc(id);
    const docs = await listDocuments();
    set({ docs });
  },
}));

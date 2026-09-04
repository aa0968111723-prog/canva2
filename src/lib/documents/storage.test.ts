import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDoc, makeRect } from "@/lib/documents/factory";
import {
  MAX_VERSIONS,
  clearDraft,
  deleteDocument,
  listVersions,
  loadDraft,
  loadVersion,
  saveDraft,
  saveVersion,
} from "@/lib/documents/storage";

function sample(id: string) {
  const doc = createDoc({ name: id, width: 200, height: 200, dpi: 72, unit: "px" });
  doc.id = id;
  doc.layers[0]!.objects = [makeRect({ id: "a", x: 4, y: 4, width: 12, height: 12 })];
  return doc;
}

describe("document drafts and versions", () => {
  it("round-trips a crash draft", async () => {
    const doc = sample("draft-a");
    doc.updatedAt = 1000;
    await saveDraft(doc);
    const rec = await loadDraft("draft-a");
    assert.ok(rec);
    assert.equal(rec!.updatedAt, 1000);
    assert.equal(rec!.packed.layers[0]!.objects[0]?.id, "a");
    await clearDraft("draft-a");
    assert.equal(await loadDraft("draft-a"), null);
  });

  it("caps named versions per document at MAX_VERSIONS", async () => {
    const doc = sample("ver-a");
    for (let i = 0; i < MAX_VERSIONS + 5; i++) {
      doc.updatedAt = i + 1;
      await saveVersion({
        docId: doc.id,
        name: `v${i}`,
        source: "manual",
        summary: `s${i}`,
        packed: doc,
        at: i + 1,
      });
    }
    const list = await listVersions("ver-a");
    assert.equal(list.length, MAX_VERSIONS);
    assert.equal(list[0]?.name, `v${MAX_VERSIONS + 4}`);
    assert.equal(list.some((v) => v.name === "v0"), false);
    const newest = await loadVersion(list[0]!.id);
    assert.ok(newest);
    assert.equal(newest!.docId, "ver-a");
  });

  it("deleting a document also drops its drafts and versions", async () => {
    const doc = sample("drop-me");
    await saveDraft(doc);
    await saveVersion({ docId: doc.id, name: "keep", source: "manual", summary: "s", packed: doc });
    await deleteDocument(doc.id);
    assert.equal(await loadDraft("drop-me"), null);
    assert.equal((await listVersions("drop-me")).length, 0);
  });
});

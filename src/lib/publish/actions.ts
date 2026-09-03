import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import type { FolioDoc } from "@/lib/documents/types";

export type PublishPayload = { name: string; doc: FolioDoc };

export type Publication = {
  id: string;
  name: string;
  doc: FolioDoc;
  createdAt: string;
};

function newId() {
  const raw = typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
  return raw.replace(/-/g, "").slice(0, 16);
}

function packDoc(doc: FolioDoc): FolioDoc {
  return {
    ...doc,
    layers: doc.layers.map((l) => ({ ...l, pixels: undefined, pixelsByBoard: undefined })),
  };
}

export const publishDocument = createServerFn({ method: "POST" })
  .validator(
    z.object({
      name: z.string().min(1).max(80),
      doc: z.custom<FolioDoc>(),
    }),
  )
  .handler(async ({ data }) => insertPublication(data.name, data.doc));

export async function insertPublication(name: string, doc: FolioDoc): Promise<{ id: string; name: string }> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const id = newId();
  const packed: PublishPayload = { name: name.trim(), doc: packDoc(doc) };
  const body = JSON.stringify(packed);
  if (body.length > 1_500_000) throw new Error("文件太大，無法發布");
  await sql.query("insert into publishes (id, name, payload) values ($1, $2, $3)", [id, packed.name, body]);
  return { id, name: packed.name };
}

export async function savePublicationDoc(id: string, doc: FolioDoc, name: string): Promise<{ ok: true } | { ok: false; message: string }> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const packed: PublishPayload = { name, doc: packDoc(doc) };
  const body = JSON.stringify(packed);
  if (body.length > 1_500_000) return { ok: false, message: "文件太大，無法寫入" };
  const rows = await sql.query<{ id: string }>("update publishes set payload = $1 where id = $2 returning id", [body, id]);
  if (!rows.length) return { ok: false, message: "找不到這份發布稿" };
  return { ok: true };
}

export const fetchPublication = createServerFn({ method: "GET" })
  .validator(z.object({ id: z.string().min(4).max(40) }))
  .handler(async ({ data }) => {
    const row = await loadPublication(data.id);
    if (!row) return null;
    return row;
  });

export async function loadPublication(id: string): Promise<Publication | null> {
  const { getSql } = await import("@/lib/db");
  const sql = await getSql();
  const rows = await sql.query<{ id: string; name: string; payload: string; created_at: string }>(
    "select id, name, payload, created_at from publishes where id = $1 limit 1",
    [id],
  );
  const row = rows[0];
  if (!row) return null;
  let parsed: PublishPayload;
  try {
    parsed = JSON.parse(row.payload) as PublishPayload;
  } catch {
    return null;
  }
  if (!parsed?.doc) return null;
  return { id: row.id, name: row.name, doc: parsed.doc, createdAt: String(row.created_at) };
}

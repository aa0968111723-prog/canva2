import { isHttpOrigin, normalizeOrigin } from "@/lib/site/bridge/origin.ts";
import { sdkError, type SdkError } from "./errors.ts";

const SENSITIVE = /^(token|access_token|access-token|password|passwd|secret|api_key|api-key|authorization|cookie|session|jwt|capabilitytoken|capability_token|write_token)$/i;
const DOC_ID = /^[a-zA-Z0-9_-]{1,40}$/;

export type SdkViewportName = "phone" | "tablet" | "desktop" | "custom";

export type EmbedUrlInput = {
  editorUrl: string;
  documentId: string;
  parentOrigin: string;
  viewport?: SdkViewportName | { width: number; height: number; name?: SdkViewportName };
  readOnly?: boolean;
  capabilities?: readonly string[];
};

export function sanitizeDocumentId(id: string): string | null {
  const trimmed = id.trim();
  if (!DOC_ID.test(trimmed)) return null;
  return trimmed;
}

export function editorOriginOf(editorUrl: string): string | null {
  try {
    const url = new URL(editorUrl);
    if (!isHttpOrigin(url.origin)) return null;
    return url.origin;
  } catch {
    return normalizeOrigin(editorUrl);
  }
}

function viewportParam(viewport: EmbedUrlInput["viewport"]): string | null {
  if (!viewport) return null;
  if (typeof viewport === "string") return viewport;
  if (viewport.name && viewport.name !== "custom") return viewport.name;
  return `${Math.round(viewport.width)}x${Math.round(viewport.height)}`;
}

export function buildStudioUrl(input: EmbedUrlInput): { ok: true; url: string; origin: string } | { ok: false; error: SdkError } {
  const documentId = sanitizeDocumentId(input.documentId);
  if (!documentId) return { ok: false, error: sdkError("invalid_config", "文件 ID 無效") };
  const origin = editorOriginOf(input.editorUrl);
  if (!origin) return { ok: false, error: sdkError("invalid_config", "編輯器網址必須是 http(s) origin") };
  const parent = normalizeOrigin(input.parentOrigin);
  if (!parent) return { ok: false, error: sdkError("invalid_config", "parent origin 無效") };

  let base: URL;
  try {
    base = new URL(input.editorUrl);
  } catch {
    base = new URL(origin);
  }
  const url = new URL(`/studio/${documentId}`, base.origin);

  url.searchParams.set("sdk", "1");
  url.searchParams.set("parent", parent);
  if (input.readOnly === false) url.searchParams.set("readonly", "0");
  else url.searchParams.set("readonly", "1");
  const vp = viewportParam(input.viewport);
  if (vp) url.searchParams.set("viewport", vp);

  for (const key of [...url.searchParams.keys()]) {
    if (SENSITIVE.test(key)) url.searchParams.delete(key);
  }
  return { ok: true, url: url.toString(), origin };
}

export function assertNoSecretsInUrl(url: string) {
  const parsed = new URL(url, "http://127.0.0.1");
  for (const key of parsed.searchParams.keys()) {
    if (SENSITIVE.test(key)) return false;
  }
  if (/folio_write_|folio_cap_/i.test(parsed.toString())) return false;
  return true;
}

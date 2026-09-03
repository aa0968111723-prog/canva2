import { BRIDGE_CAPABILITIES, type BridgeCapability } from "@/lib/site/bridge/protocol.ts";

export const READ_CAPABILITIES: BridgeCapability[] = [
  "metadata",
  "nodes",
  "selection",
  "exportSnapshot",
  "status",
  "error",
  "disconnect",
];

/** Preview mutations never persist. Confirm/apply is a separate grant. */
export const PREVIEW_CAPABILITIES: BridgeCapability[] = [
  "updateText",
  "updateColor",
  "updateToken",
  "updateSize",
  "updateSpacing",
  "preview",
  "undo",
];

export const WRITE_CAPABILITIES: BridgeCapability[] = [...PREVIEW_CAPABILITIES, "apply"];

/** Public, document-scoped demo token. Not a secret — persist is always false. */
export const DEMO_CAPABILITY_TOKEN = "folio_cap_demo_preview";

const WRITE_TOKEN = /^folio_write_[a-f0-9]{16,96}$/i;
const CAP_TOKEN = /^folio_cap_[a-zA-Z0-9_-]{8,120}$/;

export function isCapabilityToken(value: string): boolean {
  const t = value.trim();
  return WRITE_TOKEN.test(t) || CAP_TOKEN.test(t);
}

export function isDemoCapabilityToken(value: string): boolean {
  return value.trim() === DEMO_CAPABILITY_TOKEN;
}

export function redactToken(value: string | undefined | null) {
  if (!value) return "";
  if (value.length < 12) return "•••";
  return `${value.slice(0, 12)}…`;
}

export type CapabilityGrant = {
  token: string;
  documentId: string;
  scopes: BridgeCapability[];
  expiresAt: number;
  persist: boolean;
};

export function demoCapabilityGrant(documentId: string, ttlMs = 60 * 60 * 1000): CapabilityGrant {
  return {
    token: DEMO_CAPABILITY_TOKEN,
    documentId,
    scopes: [...READ_CAPABILITIES, ...WRITE_CAPABILITIES],
    expiresAt: Date.now() + ttlMs,
    persist: false,
  };
}

export function grantIsFresh(grant: CapabilityGrant, now = Date.now()) {
  return Number.isFinite(grant.expiresAt) && grant.expiresAt > now;
}

export function grantedForMode(opts: {
  requested?: readonly string[];
  readOnly?: boolean;
  writeAuthorized?: boolean;
}): BridgeCapability[] {
  const requested = (opts.requested ?? BRIDGE_CAPABILITIES).filter((c): c is BridgeCapability =>
    (BRIDGE_CAPABILITIES as readonly string[]).includes(c),
  );
  const allow = new Set<BridgeCapability>(READ_CAPABILITIES);
  if (!opts.readOnly) {
    for (const cap of PREVIEW_CAPABILITIES) allow.add(cap);
    if (opts.writeAuthorized) allow.add("apply");
  }
  return requested.filter((c) => allow.has(c));
}

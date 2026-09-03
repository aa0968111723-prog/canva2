import { createBridgeGuest, type BridgeGuest } from "@/lib/site/bridge/guest.ts";
import { iframeTransport, parentWindowTransport, type BridgeTransport } from "@/lib/site/bridge/host.ts";
import { parseAllowlist } from "@/lib/site/bridge/origin.ts";
import { DEFAULT_GRANTED_CAPABILITIES, type MutationCapability } from "@/lib/site/bridge/protocol.ts";
import type { BridgeNode } from "@/lib/site/bridge/schema.ts";
import { grantedForMode } from "./capability.ts";
import { sdkError } from "./errors.ts";
import { FOLIO_SDK_PROTOCOL, FOLIO_SDK_VERSION } from "./version.ts";
import type { FolioSession, FolioSessionEvent, FolioSessionListener, FolioSessionStatus, GuestInitOptions } from "./types.ts";

function asNode(node: BridgeNode | string | null): BridgeNode | null {
  if (!node) return null;
  if (typeof node === "string") return { id: node, name: node };
  return node;
}

export function createGuestSession(
  opts: GuestInitOptions & { siteOrigin?: string; transport?: BridgeTransport },
): FolioSession {
  const listeners = new Set<FolioSessionListener>();
  const emit = (event: FolioSessionEvent) => {
    listeners.forEach((fn) => fn(event));
  };
  let status: FolioSessionStatus = "idle";
  const granted = grantedForMode({
    requested: opts.capabilities ?? DEFAULT_GRANTED_CAPABILITIES,
    readOnly: opts.readOnly,
    writeAuthorized: !opts.readOnly,
  });
  const nodes = opts.nodes ? [...opts.nodes] : [];
  const tokens = opts.tokens ? [...opts.tokens] : [];
  const metadata = opts.metadata ?? { title: "site" };

  const setStatus = (next: FolioSessionStatus, detail?: string) => {
    status = next;
    opts.onStatus?.(next, detail);
    emit({ type: "status", status: next, detail });
    if (next === "closed") opts.onClose?.(detail);
  };

  const siteOrigin =
    opts.siteOrigin || (typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1");
  const allowOrigins = parseAllowlist(opts.allowOrigins);
  if (!allowOrigins.length) {
    const err = sdkError("origin_mismatch", "allowOrigins 不可為空，且不可使用 *");
    opts.onError?.(err);
    emit({ type: "error", code: err.code, message: err.message });
  }
  const transport =
    opts.transport ??
    (typeof window !== "undefined" && window.parent !== window
      ? parentWindowTransport()
      : iframeTransport(() => (typeof window !== "undefined" ? window.parent : null)));

  const guest: BridgeGuest = createBridgeGuest({
    siteOrigin,
    allowOrigins,
    capabilities: granted,
    transport,
    hooks: {
      getMetadata: () => (opts.getMetadata ? opts.getMetadata() : metadata),
      getNodes: () => (opts.getNodes ? opts.getNodes() : nodes),
      getTokens: () => (opts.getTokens ? opts.getTokens() : tokens),
      onPreview: opts.onPreview,
      onConfirm: opts.onConfirm,
      onUndo: opts.onUndo,
      onSelect: opts.onSelect,
      onSnapshot: opts.onSnapshot,
      onStatus: (s, detail) => {
        if (s === "ready") setStatus("ready", detail);
        else if (s === "denied") setStatus("denied", detail);
        else if (s === "disconnected") setStatus("closed", detail);
        else setStatus("connecting", detail);
      },
      onDisconnect: (reason) => setStatus("closed", reason),
    },
  });
  guest.allow({ capabilities: granted });
  setStatus("connecting", "等候編輯器 hello");

  const fail = (code: Parameters<typeof sdkError>[0], message?: string) => {
    const err = sdkError(code, message);
    opts.onError?.(err);
    emit({ type: "error", code: err.code, message: err.message });
    return err;
  };

  const session: FolioSession = {
    version: FOLIO_SDK_VERSION,
    protocol: FOLIO_SDK_PROTOCOL,
    status: () => status,
    granted: () => granted,
    getNode: (id) => guest.getNode(id) ?? nodes.find((n) => n.id === id) ?? null,
    getNodes: () => guest.getNodes(),
    getTokens: () => (opts.getTokens ? opts.getTokens() : tokens),
    select: (node) => {
      const n = asNode(node);
      if (!n) return;
      guest.select(n);
      emit({ type: "select", node: n });
    },
    updateToken: (name, value, kind) => session.previewPatch("updateToken", { name, value, kind }),
    previewPatch: (capability: MutationCapability, patch: unknown) => {
      if (opts.readOnly) return fail("read_only");
      const result = guest.previewChange(capability, patch);
      if ("ok" in result && result.ok === false) return fail("no_handshake", result.message);
      emit({ type: "change", change: result as never });
      return result as never;
    },
    confirmPatch: () => fail("permission_denied", "確認變更由編輯器主機送出"),
    rejectPatch: () => fail("permission_denied", "拒絕變更由編輯器主機送出"),
    exportSnapshot: () => {
      const snap = opts.onSnapshot?.();
      if (snap) guest.exportSnapshot(snap.image, snap);
    },
    reconnect: () => {
      guest.reconnect();
      setStatus("connecting", "重新連線");
    },
    disconnect: (reason) => {
      guest.disconnect(reason);
      setStatus("closed", reason);
    },
    destroy: () => {
      guest.dispose();
      setStatus("closed", "session destroyed");
      listeners.clear();
    },
    on: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return session;
}

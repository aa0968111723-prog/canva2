import { createBridgeHost, iframeTransport, type BridgeHost, type BridgeTransport } from "@/lib/site/bridge/host.ts";
import { isHttpOrigin, parseAllowlist } from "@/lib/site/bridge/origin.ts";
import { HANDSHAKE_TIMEOUT_MS, type MutationCapability } from "@/lib/site/bridge/protocol.ts";
import type { BridgeNode, BridgeToken } from "@/lib/site/bridge/schema.ts";
import { makeExternalSource } from "@/lib/site/source";
import type { FolioDoc } from "@/lib/documents/types";
import { grantedForMode, isCapabilityToken } from "./capability.ts";
import { sdkError, type SdkError } from "./errors.ts";
import { FOLIO_SDK_PROTOCOL, FOLIO_SDK_VERSION } from "./version.ts";
import { buildStudioUrl, editorOriginOf } from "./url.ts";
import type { EmbedInitOptions, FolioSession, FolioSessionEvent, FolioSessionStatus } from "./types.ts";

function resolveContainer(container: EmbedInitOptions["container"]): HTMLElement | null {
  if (!container) return null;
  if (typeof container === "string") {
    if (typeof document === "undefined") return null;
    return document.querySelector(container);
  }
  return container;
}

function stubDoc(documentId: string): FolioDoc {
  const source = makeExternalSource({
    mode: "cooperative",
    name: documentId,
    url: "/",
    viewport: "phone",
  });
  return {
    id: documentId,
    name: documentId,
    width: 390,
    height: 844,
    dpi: 72,
    unit: "px",
    background: "#f3f1ec",
    layers: [],
    artboards: [],
    sources: [source],
    createdAt: 1,
    updatedAt: 1,
    openedAt: 1,
  };
}

function mapBridgeCode(code: string): Parameters<typeof sdkError>[0] {
  if (code === "unknown_origin") return "origin_mismatch";
  if (code === "wrong_version") return "version_mismatch";
  if (code === "capability_denied") return "permission_denied";
  if (code === "timeout") return "timeout";
  if (code === "no_handshake") return "no_handshake";
  if (code === "not_found") return "not_found";
  if (code === "invalid_patch") return "patch_rejected";
  return "invalid_config";
}

export function createEmbedSession(
  opts: EmbedInitOptions & { transport?: BridgeTransport; siteOrigin?: string },
): FolioSession {
  const listeners = new Set<(event: FolioSessionEvent) => void>();
  const emit = (event: FolioSessionEvent) => listeners.forEach((fn) => fn(event));
  let status: FolioSessionStatus = "idle";
  let nodes: BridgeNode[] = [];
  let tokens: BridgeToken[] = [];
  let iframe: HTMLIFrameElement | null = null;
  let loadTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setTimeout> | null = null;
  const parentOrigin =
    opts.siteOrigin || (typeof window !== "undefined" ? window.location.origin : "http://127.0.0.1");

  const setStatus = (next: FolioSessionStatus, detail?: string) => {
    status = next;
    opts.onStatus?.(next, detail);
    emit({ type: "status", status: next, detail });
    if (next === "closed") opts.onClose?.(detail);
  };

  const fail = (code: Parameters<typeof sdkError>[0], message?: string): SdkError => {
    const err = sdkError(code, message);
    if (code === "embed_denied") setStatus("denied", err.message);
    else if (code === "editor_closed") setStatus("closed", err.message);
    else setStatus("error", err.message);
    opts.onError?.(err);
    emit({ type: "error", code: err.code, message: err.message });
    return err;
  };

  if (opts.capabilityToken && !isCapabilityToken(opts.capabilityToken)) {
    return closedSession(fail("invalid_config", "capability token 格式無效，請用短效文件權限 token"));
  }

  const built = buildStudioUrl({
    editorUrl: opts.editorUrl,
    documentId: opts.documentId,
    parentOrigin,
    viewport: opts.viewport,
    readOnly: opts.readOnly !== false,
  });
  if (!built.ok) {
    return closedSession(fail(built.error.code, built.error.message));
  }

  const editorOrigin = editorOriginOf(opts.editorUrl);
  if (!editorOrigin || !isHttpOrigin(editorOrigin)) {
    return closedSession(fail("invalid_config", "編輯器 origin 無效"));
  }
  const allowOrigins = parseAllowlist(opts.allowOrigins?.length ? opts.allowOrigins : [editorOrigin]);
  if (!allowOrigins.includes(editorOrigin)) {
    return closedSession(fail("origin_mismatch", "editorUrl 不在 allowOrigins"));
  }

  const write = Boolean(opts.capabilityToken) && opts.readOnly === false;
  const requested = grantedForMode({
    requested: opts.capabilities,
    readOnly: opts.readOnly !== false,
    writeAuthorized: write,
  });

  const container = resolveContainer(opts.container);
  if (container && typeof document !== "undefined" && !opts.transport) {
    iframe = document.createElement("iframe");
    iframe.src = built.url;
    iframe.title = "Folio 設計編輯器";
    iframe.setAttribute("data-testid", "folio-sdk-frame");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    iframe.style.width = "100%";
    iframe.style.height = "100%";
    iframe.style.border = "0";
    iframe.style.minHeight = "480px";
    iframe.addEventListener("error", () => fail("iframe_failed"));
    container.replaceChildren(iframe);
  }

  const getWindow = () => iframe?.contentWindow ?? null;
  const transport = opts.transport ?? iframeTransport(getWindow);
  const live = stubDoc(opts.documentId);

  const host: BridgeHost = createBridgeHost({
    sourceId: `embed:${opts.documentId}`,
    editorOrigin: parentOrigin,
    targetOrigin: editorOrigin,
    allowOrigins: [editorOrigin],
    requested,
    documentId: opts.documentId,
    readOnly: opts.readOnly !== false,
    sdkVersion: FOLIO_SDK_VERSION,
    capabilityToken: write ? opts.capabilityToken : undefined,
    viewport:
      opts.viewport && typeof opts.viewport === "object"
        ? { width: opts.viewport.width, height: opts.viewport.height, name: opts.viewport.name }
        : undefined,
    transport,
    getDoc: () => ({ doc: live, source: live.sources![0]! }),
    hooks: {
      onStatus: (s, detail) => {
        if (s === "ready") setStatus("ready", detail);
        else if (s === "denied") {
          fail("embed_denied", detail || "網站拒絕被嵌入或編輯器拒絕協作");
        } else if (s === "offline") fail("timeout", detail || "沒有收到握手。可能被 frame-ancestors 擋住，或 iframe 載入失敗。");
        else if (s === "disconnected") setStatus("closed", detail);
        else if (s === "handshaking") setStatus("connecting", detail);
      },
      onReady: (info) => {
        nodes = info.nodes;
        tokens = info.tokens;
        if (loadTimer) clearTimeout(loadTimer);
        if (pingTimer) clearTimeout(pingTimer);
        opts.onReady?.(info);
        emit({ type: "ready", nodes, tokens, granted: info.granted, metadata: info.metadata });
      },
      onDenied: (reason) => fail("embed_denied", reason),
      onSelect: (node) => {
        opts.onSelect?.(node);
        emit({ type: "select", node });
      },
      onNodes: (next) => {
        nodes = next;
      },
      onTokens: (next) => {
        tokens = next;
      },
      onChange: (change) => {
        opts.onChange?.(change);
        emit({ type: "change", change });
        if (change.phase === "rejected") fail("patch_rejected", change.error || "變更被拒絕");
      },
      onError: (code, message) => {
        fail(mapBridgeCode(code), message);
      },
    },
  });

  setStatus("connecting", "正在載入編輯器");
  const armTimer = () => {
    if (loadTimer) clearTimeout(loadTimer);
    loadTimer = setTimeout(() => {
      if (status === "connecting" || status === "idle") fail("timeout", "沒有收到編輯器握手。可能被 frame-ancestors 擋住，或 iframe 載入失敗。");
    }, HANDSHAKE_TIMEOUT_MS);
  };
  armTimer();
  let helloTicks = 0;
  const ping = () => {
    if (status === "ready" || status === "closed" || status === "denied" || status === "error") return;
    host.hello();
    helloTicks += 1;
    if (helloTicks < 10) pingTimer = setTimeout(ping, 500);
  };
  if (iframe) iframe.addEventListener("load", ping);
  if (opts.transport) host.hello();
  else ping();

  const toSdk = (result: ReturnType<BridgeHost["preview"]>) => {
    if ("ok" in result && result.ok === false) {
      return fail(mapBridgeCode(result.code), result.message);
    }
    emit({ type: "change", change: result as never });
    return result as never;
  };

  const session: FolioSession = {
    version: FOLIO_SDK_VERSION,
    protocol: FOLIO_SDK_PROTOCOL,
    status: () => status,
    granted: () => host.granted(),
    getNode: (id) => nodes.find((n) => n.id === id) ?? null,
    getNodes: () => nodes,
    getTokens: () => tokens,
    select: (node) => {
      const id = !node ? null : typeof node === "string" ? node : node.id;
      host.setSelection(id);
    },
    updateToken: (name, value, kind) => session.previewPatch("updateToken", { name, value, kind }),
    previewPatch: (capability: MutationCapability, patch) => {
      if (opts.readOnly !== false && !write) return fail("read_only");
      return toSdk(host.preview(capability, patch));
    },
    confirmPatch: (changeId) => toSdk(host.confirm(changeId)),
    rejectPatch: (changeId, reason) => toSdk(host.reject(changeId, reason)),
    exportSnapshot: () => {
      host.requestSnapshot();
    },
    reconnect: () => {
      setStatus("connecting", "重新連線");
      helloTicks = 0;
      armTimer();
      if (iframe) iframe.src = built.url;
      ping();
    },
    disconnect: (reason) => {
      host.disconnect(reason || "使用者關閉編輯器");
      setStatus("closed", reason || "editor_closed");
      emit({ type: "close", reason: reason || "editor_closed" });
    },
    destroy: () => {
      if (loadTimer) clearTimeout(loadTimer);
      if (pingTimer) clearTimeout(pingTimer);
      host.dispose();
      iframe?.remove();
      iframe = null;
      setStatus("closed", "editor_closed");
      emit({ type: "close", reason: "editor_closed" });
      listeners.clear();
    },
    on: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return session;

  function closedSession(err: SdkError): FolioSession {
    return {
      version: FOLIO_SDK_VERSION,
      protocol: FOLIO_SDK_PROTOCOL,
      status: () => "error",
      granted: () => [],
      getNode: () => null,
      getNodes: () => [],
      getTokens: () => [],
      select: () => undefined,
      updateToken: () => err,
      previewPatch: () => err,
      confirmPatch: () => err,
      rejectPatch: () => err,
      exportSnapshot: () => undefined,
      reconnect: () => undefined,
      disconnect: () => undefined,
      destroy: () => undefined,
      on: () => () => undefined,
    };
  }
}

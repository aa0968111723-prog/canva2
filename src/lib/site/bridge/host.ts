import { uid } from "@/lib/utils";
import type { FolioCommand } from "@/lib/commands/types";
import type { CoopNode, CoopToken, ExternalSource, FolioDoc } from "@/lib/documents/types";
import {
  DEFAULT_REQUESTED_CAPABILITIES,
  DESIGN_BRIDGE_VERSION,
  HANDSHAKE_TIMEOUT_MS,
  type BridgeCapability,
  type MutationCapability,
  isMutationCapability,
} from "./protocol.ts";
import { buildEnvelope, parseEnvelope, type ParseFail } from "./envelope.ts";
import { originAllowed, parseAllowlist } from "./origin.ts";
import { changeSummary, translateSiteChange } from "./translate.ts";
import { nextPhase, type BridgeChange } from "./session.ts";
import type { BridgeMetadata, BridgeNode, BridgeToken, ChangePayload, HelloAckPayload } from "./schema.ts";

export type BridgeHostStatus = "idle" | "handshaking" | "ready" | "denied" | "offline" | "disconnected";

export type BridgeTransport = {
  post: (data: unknown, origin: string) => void;
  subscribe: (handler: (ev: { data: unknown; origin: string }) => void) => () => void;
};

export type BridgeHostHooks = {
  onStatus?: (status: BridgeHostStatus, detail?: string) => void;
  onReady?: (info: { granted: BridgeCapability[]; metadata: BridgeMetadata; nodes: BridgeNode[]; tokens: BridgeToken[] }) => void;
  onDenied?: (reason: string) => void;
  onSelect?: (node: BridgeNode | null) => void;
  onNodes?: (nodes: BridgeNode[]) => void;
  onTokens?: (tokens: BridgeToken[]) => void;
  onChange?: (change: BridgeChange) => void;
  onSnapshot?: (image: string, size?: { width?: number; height?: number }) => void;
  onError?: (code: string, message: string) => void;
  onCommands?: (commands: FolioCommand[], change: BridgeChange) => void;
};

export type BridgeHost = {
  sourceId: string;
  status: () => BridgeHostStatus;
  granted: () => BridgeCapability[];
  changes: () => BridgeChange[];
  hello: () => void;
  requestMetadata: () => string;
  requestNodes: () => string;
  setSelection: (nodeId: string | null) => string;
  preview: (capability: MutationCapability, patch: unknown) => BridgeChange | ParseFail;
  confirm: (changeId: string) => BridgeChange | ParseFail;
  reject: (changeId: string, reason?: string) => BridgeChange | ParseFail;
  undo: (changeId: string) => BridgeChange | ParseFail;
  requestSnapshot: () => string;
  disconnect: (reason?: string) => void;
  dispose: () => void;
};

function newId() {
  return uid();
}

export function iframeTransport(getWindow: () => Window | null): BridgeTransport {
  return {
    post: (data, origin) => {
      const win = getWindow();
      if (!win || !origin || origin === "*") return;
      try {
        win.postMessage(data, origin);
      } catch {
        /* closed frame */
      }
    },
    subscribe: (handler) => {
      const onMsg = (ev: MessageEvent) => handler({ data: ev.data, origin: ev.origin });
      window.addEventListener("message", onMsg);
      return () => window.removeEventListener("message", onMsg);
    },
  };
}

export function parentWindowTransport(): BridgeTransport {
  return {
    post: (data, origin) => {
      if (!origin || origin === "*") return;
      if (typeof window === "undefined" || window.parent === window) return;
      try {
        window.parent.postMessage(data, origin);
      } catch {
        /* closed */
      }
    },
    subscribe: (handler) => {
      const onMsg = (ev: MessageEvent) => handler({ data: ev.data, origin: ev.origin });
      window.addEventListener("message", onMsg);
      return () => window.removeEventListener("message", onMsg);
    },
  };
}

export function createBridgeHost(opts: {
  sourceId: string;
  editorOrigin: string;
  targetOrigin: string;
  allowOrigins?: readonly string[];
  requested?: readonly BridgeCapability[];
  documentId?: string;
  readOnly?: boolean;
  viewport?: { width: number; height: number; name?: "phone" | "tablet" | "desktop" | "custom" };
  sdkVersion?: string;
  capabilityToken?: string;
  transport: BridgeTransport;
  getDoc: () => { doc: FolioDoc | null; source: ExternalSource | null };
  hooks?: BridgeHostHooks;
}): BridgeHost {
  const allowOrigins = parseAllowlist(opts.allowOrigins ?? [opts.targetOrigin]);
  const requested = [...(opts.requested ?? DEFAULT_REQUESTED_CAPABILITIES)];
  let status: BridgeHostStatus = "idle";
  let granted: BridgeCapability[] = [];
  let handshake = false;
  const changes = new Map<string, BridgeChange>();
  const hooks = opts.hooks ?? {};

  const setStatus = (next: BridgeHostStatus, detail?: string) => {
    status = next;
    hooks.onStatus?.(next, detail);
  };

  const post = (type: Parameters<typeof buildEnvelope>[0]["type"], payload: unknown, capability?: BridgeCapability, requestId?: string) => {
    const env = buildEnvelope({
      requestId: requestId ?? newId(),
      source: "editor",
      origin: opts.editorOrigin,
      type,
      capability,
      payload,
    });
    opts.transport.post(env, opts.targetOrigin);
    return env.requestId;
  };

  let timeout: ReturnType<typeof setTimeout> | null = null;
  const armTimeout = () => {
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => {
      if (status === "handshaking" || status === "idle") setStatus("offline", "沒有收到握手");
    }, HANDSHAKE_TIMEOUT_MS);
  };

  const applyRemoteChange = (payload: ChangePayload, from: "preview" | "confirm" | "acknowledged" | "rejected") => {
    const live = opts.getDoc();
    if (!live.doc || !live.source) return;
    if (!isMutationCapability(payload.capability)) return;
    let change = changes.get(payload.changeId);
    if (!change) {
      const commands = translateSiteChange(live.doc, live.source, payload.capability, payload.patch);
      change = {
        id: payload.changeId,
        capability: payload.capability,
        phase: "preview",
        patch: payload.patch,
        commands,
        summary: payload.summary || changeSummary(payload.capability, payload.patch),
        createdAt: Date.now(),
        source: "site",
      };
      changes.set(change.id, change);
    }
    const stepped = nextPhase(change.phase, from);
    if (!stepped.ok) {
      hooks.onError?.(stepped.code, stepped.message);
      return;
    }
    change = { ...change, phase: stepped.phase };
    if (from === "rejected") change = { ...change, error: "網站拒絕此變更" };
    changes.set(change.id, change);
    hooks.onChange?.(change);
    if (change.phase === "acknowledged" && change.commands.length) {
      hooks.onCommands?.(change.commands, change);
    }
  };

  const unsub = opts.transport.subscribe((ev) => {
    if (!originAllowed(ev.origin, allowOrigins)) {
      if (ev.data && typeof ev.data === "object" && (ev.data as { channel?: unknown }).channel === "folio-design-bridge") {
        hooks.onError?.("unknown_origin", "拒絕未知來源");
      }
      return;
    }
    const parsed = parseEnvelope(ev.data, {
      allowOrigins,
      expectedSource: "site",
      handshakeComplete: handshake,
      granted,
    });
    if (!parsed.ok) {
      if (parsed.code !== "wrong_channel") hooks.onError?.(parsed.code, parsed.message);
      return;
    }
    const env = parsed.envelope;
    if (env.type === "helloAck") {
      const payload = env.payload as HelloAckPayload;
      granted = payload.granted;
      handshake = true;
      if (timeout) clearTimeout(timeout);
      setStatus("ready");
      hooks.onReady?.({
        granted,
        metadata: payload.metadata,
        nodes: payload.nodes ?? [],
        tokens: payload.tokens ?? [],
      });
      return;
    }
    if (env.type === "denied") {
      handshake = false;
      granted = [];
      const reason = (env.payload as { reason?: string }).reason ?? "網站拒絕協作";
      setStatus("denied", reason);
      hooks.onDenied?.(reason);
      return;
    }
    if (env.type === "disconnect") {
      handshake = false;
      setStatus("disconnected", (env.payload as { reason?: string }).reason);
      return;
    }
    if (env.type === "error") {
      const err = env.payload as { code: string; message: string };
      hooks.onError?.(err.code, err.message);
      return;
    }
    if (env.type === "preview" || env.type === "confirm" || env.type === "acknowledged" || env.type === "rejected") {
      applyRemoteChange(env.payload as ChangePayload, env.type);
      return;
    }
    if (env.type === "event") {
      if (env.capability === "selection") {
        const p = env.payload as { node?: BridgeNode; nodeId?: string | null };
        hooks.onSelect?.(p.node ?? (p.nodeId ? { id: p.nodeId, name: p.nodeId } : null));
      } else if (env.capability === "nodes") {
        hooks.onNodes?.((env.payload as { nodes: BridgeNode[] }).nodes);
      } else if (env.capability === "status") {
        const p = env.payload as { state: string; message?: string };
        if (p.state === "offline" || p.state === "disconnected") setStatus("disconnected", p.message);
      } else if (env.capability === "exportSnapshot") {
        const p = env.payload as { image: string; width?: number; height?: number };
        hooks.onSnapshot?.(p.image, { width: p.width, height: p.height });
      }
      return;
    }
    if (env.type === "response") {
      const p = env.payload as {
        ok: boolean;
        status?: BridgeChange["phase"];
        changeId?: string;
        metadata?: BridgeMetadata;
        nodes?: BridgeNode[];
        tokens?: BridgeToken[];
        snapshot?: { image: string; width?: number; height?: number };
        error?: { code: string; message: string };
      };
      if (!p.ok && p.error) hooks.onError?.(p.error.code, p.error.message);
      if (p.nodes) hooks.onNodes?.(p.nodes);
      if (p.tokens) hooks.onTokens?.(p.tokens);
      if (p.snapshot) hooks.onSnapshot?.(p.snapshot.image, p.snapshot);
      if (p.changeId && p.status) {
        const change = changes.get(p.changeId);
        if (change) {
          const stepped = nextPhase(change.phase, p.status);
          if (stepped.ok) {
            const next = { ...change, phase: stepped.phase };
            changes.set(next.id, next);
            hooks.onChange?.(next);
            if (next.phase === "acknowledged" && next.source === "editor" && next.commands.length) {
              hooks.onCommands?.(next.commands, next);
            }
          }
        }
      }
    }
  });

  const host: BridgeHost = {
    sourceId: opts.sourceId,
    status: () => status,
    granted: () => granted,
    changes: () => [...changes.values()],
    hello: () => {
      handshake = false;
      granted = [];
      setStatus("handshaking");
      armTimeout();
      post("hello", {
        sourceId: opts.sourceId,
        requested,
        editorOrigin: opts.editorOrigin,
        sdkVersion: opts.sdkVersion,
        documentId: opts.documentId,
        readOnly: opts.readOnly,
        viewport: opts.viewport,
        capabilityToken: opts.capabilityToken,
      }, undefined);
    },
    requestMetadata: () => post("request", {}, "metadata"),
    requestNodes: () => post("request", {}, "nodes"),
    setSelection: (nodeId) => post("request", { nodeId }, "selection"),
    preview: (capability, patch) => {
      if (!handshake) return { ok: false, code: "no_handshake", message: "尚未完成握手" };
      if (!granted.includes(capability) || !granted.includes("preview")) {
        return { ok: false, code: "capability_denied", message: `未授權 ${capability}` };
      }
      const live = opts.getDoc();
      if (!live.doc || !live.source) return { ok: false, code: "not_found", message: "找不到文件" };
      const parsed = parseEnvelope(
        buildEnvelope({
          requestId: newId(),
          source: "editor",
          origin: opts.editorOrigin,
          type: "preview",
          capability: "preview",
          payload: { changeId: "tmp", capability, phase: "preview", patch },
        }),
        { allowOrigins: [opts.editorOrigin], handshakeComplete: true, granted, expectedSource: "editor" },
      );
      if (!parsed.ok) return parsed;
      const change: BridgeChange = {
        id: newId(),
        capability,
        phase: "preview",
        patch,
        commands: translateSiteChange(live.doc, live.source, capability, patch),
        summary: changeSummary(capability, patch),
        createdAt: Date.now(),
        source: "editor",
      };
      changes.set(change.id, change);
      post("preview", { changeId: change.id, capability, phase: "preview", patch, summary: change.summary }, "preview", change.id);
      hooks.onChange?.(change);
      return change;
    },
    confirm: (changeId) => {
      const change = changes.get(changeId);
      if (!change) return { ok: false, code: "not_found", message: "找不到這筆變更" };
      if (!granted.includes("apply")) {
        return { ok: false, code: "capability_denied", message: "沒有套用權限，請用短效 capability token" };
      }
      const stepped = nextPhase(change.phase, "confirm");
      if (!stepped.ok) return stepped;
      const next = { ...change, phase: stepped.phase };
      changes.set(changeId, next);
      post("confirm", { changeId, capability: change.capability, phase: "confirm", patch: change.patch }, "apply", changeId);
      hooks.onChange?.(next);
      return next;
    },
    reject: (changeId, reason) => {
      const change = changes.get(changeId);
      if (!change) return { ok: false, code: "not_found", message: "找不到這筆變更" };
      const next = { ...change, phase: "rejected" as const, error: reason || "已拒絕" };
      changes.set(changeId, next);
      post("rejected", { changeId, capability: change.capability, phase: "rejected", patch: change.patch }, change.capability, changeId);
      hooks.onChange?.(next);
      return next;
    },
    undo: (changeId) => {
      const change = changes.get(changeId);
      if (!change) return { ok: false, code: "not_found", message: "找不到這筆變更" };
      post("request", { changeId, capability: change.capability, phase: "preview", patch: change.patch }, "undo", changeId);
      return change;
    },
    requestSnapshot: () => post("request", {}, "exportSnapshot"),
    disconnect: (reason) => {
      post("disconnect", { reason: reason || "編輯器中斷連線" }, "disconnect");
      handshake = false;
      setStatus("disconnected", reason);
    },
    dispose: () => {
      if (timeout) clearTimeout(timeout);
      unsub();
    },
  };

  void DESIGN_BRIDGE_VERSION;
  return host;
}

const hosts = new Map<string, BridgeHost>();

export function registerBridgeHost(sourceId: string, host: BridgeHost) {
  hosts.get(sourceId)?.dispose();
  hosts.set(sourceId, host);
}

export function unregisterBridgeHost(sourceId: string) {
  const cur = hosts.get(sourceId);
  cur?.dispose();
  hosts.delete(sourceId);
}

export function getBridgeHost(sourceId: string) {
  return hosts.get(sourceId) ?? null;
}

export function nodesToCoop(nodes: BridgeNode[]): CoopNode[] {
  return nodes.map((n) => ({
    id: n.id,
    name: n.name,
    role: n.role,
    width: n.width,
    height: n.height,
    x: n.x,
    y: n.y,
  }));
}

export function tokensToCoop(tokens: BridgeToken[]): CoopToken[] {
  return tokens.map((t) => ({ name: t.name, value: t.value, kind: t.kind }));
}

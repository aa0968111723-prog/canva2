import { uid } from "@/lib/utils";
import {
  DEFAULT_GRANTED_CAPABILITIES,
  HANDSHAKE_TIMEOUT_MS,
  type BridgeCapability,
  type MutationCapability,
  isMutationCapability,
} from "./protocol.ts";
import { buildEnvelope, parseEnvelope, negotiateCapabilities, type ParseFail } from "./envelope.ts";
import { originAllowed, parseAllowlist } from "./origin.ts";
import { nextPhase, type BridgeChange } from "./session.ts";
import type { BridgeMetadata, BridgeNode, BridgeToken, ChangePayload, HelloPayload } from "./schema.ts";
import type { BridgeTransport } from "./host.ts";

export type GuestApplyResult = { status: "preview" | "acknowledged" | "rejected"; reason?: string };

export type BridgeGuestHooks = {
  getMetadata: () => BridgeMetadata;
  getNodes: () => BridgeNode[];
  getTokens: () => BridgeToken[];
  onPreview?: (change: BridgeChange) => GuestApplyResult;
  onConfirm?: (change: BridgeChange) => GuestApplyResult;
  onUndo?: (change: BridgeChange) => GuestApplyResult;
  onSelect?: (nodeId: string | null) => void;
  onSnapshot?: () => { image: string; width?: number; height?: number } | null;
  onHello?: (
    editorOrigin: string,
    hello?: HelloPayload,
  ) => void | { capabilities?: BridgeCapability[] } | Promise<void | { capabilities?: BridgeCapability[] }>;
  onDisconnect?: (reason?: string) => void;
  onStatus?: (status: "idle" | "ready" | "denied" | "disconnected", detail?: string) => void;
};

export type BridgeGuest = {
  allow: (opts?: { capabilities?: BridgeCapability[] }) => void;
  deny: (reason: string) => void;
  select: (node: BridgeNode) => void;
  notifyStatus: (state: "ready" | "busy" | "error" | "offline" | "disconnected", message?: string) => void;
  previewChange: (capability: MutationCapability, patch: unknown) => BridgeChange | ParseFail;
  reportError: (code: string, message: string) => void;
  disconnect: (reason?: string) => void;
  exportSnapshot: (image: string, size?: { width?: number; height?: number }) => void;
  reconnect: () => void;
  dispose: () => void;
  ready: () => boolean;
  getNodes: () => BridgeNode[];
  getNode: (id: string) => BridgeNode | null;
};

export function createBridgeGuest(opts: {
  siteOrigin: string;
  allowOrigins: readonly string[];
  capabilities?: readonly BridgeCapability[];
  transport: BridgeTransport;
  hooks: BridgeGuestHooks;
}): BridgeGuest {
  const allowOrigins = parseAllowlist(opts.allowOrigins);
  const offered = [...(opts.capabilities ?? DEFAULT_GRANTED_CAPABILITIES)];
  let allowed = false;
  let handshake = false;
  let granted: BridgeCapability[] = [];
  let editorOrigin: string | null = null;
  const changes = new Map<string, BridgeChange>();

  const post = (type: Parameters<typeof buildEnvelope>[0]["type"], payload: unknown, capability?: BridgeCapability, requestId?: string) => {
    const target = editorOrigin || allowOrigins[0];
    if (!target) return;
    const env = buildEnvelope({
      requestId: requestId ?? uid(),
      source: "site",
      origin: opts.siteOrigin,
      type,
      capability,
      payload,
    });
    opts.transport.post(env, target);
  };

  const deny = (reason: string, code = "denied") => {
    handshake = false;
    granted = [];
    opts.hooks.onStatus?.("denied", reason);
    post("denied", { reason, code });
  };

  const ackHello = (hello: HelloPayload) => {
    granted = negotiateCapabilities(hello.requested, offered);
    handshake = true;
    editorOrigin = hello.editorOrigin;
    opts.hooks.onStatus?.("ready");
    const meta = opts.hooks.getMetadata();
    post("helloAck", {
      granted,
      metadata: meta,
      nodes: opts.hooks.getNodes(),
      tokens: opts.hooks.getTokens(),
      size: { width: meta.width ?? 0, height: meta.height ?? 0 },
    });
  };

  const handleChange = (payload: ChangePayload, kind: "preview" | "confirm" | "rejected") => {
    if (!isMutationCapability(payload.capability)) {
      post("rejected", { ...payload, phase: "rejected" }, "apply", payload.changeId);
      return;
    }
    let change = changes.get(payload.changeId);
    if (!change) {
      change = {
        id: payload.changeId,
        capability: payload.capability,
        phase: "preview",
        patch: payload.patch,
        commands: [],
        summary: payload.summary ?? payload.capability,
        createdAt: Date.now(),
        source: "editor",
      };
    }
    const stepped = nextPhase(change.phase, kind);
    if (!stepped.ok) {
      post("error", { code: stepped.code, message: stepped.message, requestId: payload.changeId }, "error");
      return;
    }
    change = { ...change, phase: stepped.phase };
    let result: GuestApplyResult = { status: "preview" };
    if (kind === "preview") result = opts.hooks.onPreview?.(change) ?? { status: "preview" };
    if (kind === "confirm") result = opts.hooks.onConfirm?.(change) ?? { status: "acknowledged" };
    if (kind === "rejected") {
      opts.hooks.onUndo?.(change);
      result = { status: "rejected" };
    }
    if (result.status === "rejected") change = { ...change, phase: "rejected", error: result.reason };
    else if (result.status === "acknowledged") change = { ...change, phase: "acknowledged" };
    else change = { ...change, phase: "preview" };
    changes.set(change.id, change);
    if (change.phase === "rejected") {
      post("rejected", { changeId: change.id, capability: change.capability, phase: "rejected", patch: change.patch }, change.capability, change.id);
    } else if (change.phase === "acknowledged") {
      post("acknowledged", { changeId: change.id, capability: change.capability, phase: "acknowledged", patch: change.patch }, change.capability, change.id);
    } else {
      post("response", { ok: true, status: "preview", changeId: change.id }, "preview", change.id);
    }
  };

  const unsub = opts.transport.subscribe((ev) => {
    if (!originAllowed(ev.origin, allowOrigins)) return;
    const parsed = parseEnvelope(ev.data, {
      allowOrigins,
      expectedSource: "editor",
      handshakeComplete: handshake,
      granted,
    });
    if (!parsed.ok) {
      if (parsed.code === "wrong_channel") return;
      if (parsed.code === "unknown_origin") return;
      if (handshake) post("error", { code: parsed.code, message: parsed.message }, "error");
      return;
    }
    const env = parsed.envelope;
    if (env.type === "hello") {
      const hello = env.payload as HelloPayload;
      opts.hooks.onStatus?.("idle", "收到 hello");
      if (!allowed) {
        editorOrigin = hello.editorOrigin;
        opts.hooks.onHello?.(hello.editorOrigin, hello);
        deny("網站尚未允許協作");
        return;
      }
      if (!originAllowed(ev.origin, allowOrigins) || hello.editorOrigin !== ev.origin) {
        editorOrigin = ev.origin;
        opts.hooks.onHello?.(hello.editorOrigin, hello);
        deny("來源不在 allowlist", "unknown_origin");
        return;
      }
      editorOrigin = ev.origin;
      const finish = (extra?: void | { capabilities?: BridgeCapability[] }) => {
        if (extra?.capabilities?.length) {
          offered.length = 0;
          offered.push(...extra.capabilities);
        }
        ackHello(hello);
      };
      const ret = opts.hooks.onHello?.(hello.editorOrigin, hello);
      if (ret && typeof (ret as Promise<unknown>).then === "function") {
        void Promise.resolve(ret)
          .then(finish)
          .catch(() => deny("無法驗證寫入權限"));
        return;
      }
      finish(ret as void | { capabilities?: BridgeCapability[] });
      return;
    }
    if (env.type === "disconnect") {
      handshake = false;
      opts.hooks.onStatus?.("disconnected", (env.payload as { reason?: string }).reason);
      opts.hooks.onDisconnect?.((env.payload as { reason?: string }).reason);
      return;
    }
    if (env.type === "preview") {
      handleChange(env.payload as ChangePayload, "preview");
      return;
    }
    if (env.type === "confirm") {
      handleChange(env.payload as ChangePayload, "confirm");
      return;
    }
    if (env.type === "rejected") {
      handleChange(env.payload as ChangePayload, "rejected");
      return;
    }
    if (env.type === "request") {
      if (env.capability === "metadata") {
        post("response", { ok: true, metadata: opts.hooks.getMetadata() }, "metadata", env.requestId);
      } else if (env.capability === "nodes") {
        post("response", { ok: true, nodes: opts.hooks.getNodes() }, "nodes", env.requestId);
      } else if (env.capability === "selection") {
        const nodeId = (env.payload as { nodeId?: string | null }).nodeId ?? null;
        opts.hooks.onSelect?.(nodeId);
        post("response", { ok: true }, "selection", env.requestId);
      } else if (env.capability === "exportSnapshot") {
        const snap = opts.hooks.onSnapshot?.();
        if (!snap) {
          post("response", { ok: false, error: { code: "not_found", message: "網站無法匯出 snapshot" } }, "exportSnapshot", env.requestId);
        } else {
          post("response", { ok: true, snapshot: snap }, "exportSnapshot", env.requestId);
        }
      } else if (env.capability === "undo") {
        const p = env.payload as ChangePayload;
        const change = changes.get(p.changeId);
        if (!change) {
          post("response", { ok: false, error: { code: "not_found", message: "找不到變更" } }, "undo", env.requestId);
          return;
        }
        const result = opts.hooks.onUndo?.(change) ?? { status: "acknowledged" as const };
        post("response", { ok: result.status !== "rejected", status: result.status === "rejected" ? "rejected" : "acknowledged", changeId: change.id }, "undo", env.requestId);
      }
    }
  });

  void HANDSHAKE_TIMEOUT_MS;

  return {
    allow: (next) => {
      allowed = true;
      if (next?.capabilities) {
        offered.splice(0, offered.length, ...next.capabilities);
      }
    },
    deny: (reason) => {
      allowed = false;
      deny(reason);
    },
    select: (node) => {
      if (!handshake) return;
      post("event", { node, nodeId: node.id }, "selection");
    },
    notifyStatus: (state, message) => {
      if (!handshake && state !== "disconnected") return;
      post("event", { state, message }, "status");
    },
    previewChange: (capability, patch) => {
      if (!handshake) return { ok: false, code: "no_handshake", message: "尚未完成握手" };
      const change: BridgeChange = {
        id: uid(),
        capability,
        phase: "preview",
        patch,
        commands: [],
        summary: capability,
        createdAt: Date.now(),
        source: "site",
      };
      changes.set(change.id, change);
      post("preview", { changeId: change.id, capability, phase: "preview", patch }, "preview", change.id);
      return change;
    },
    reportError: (code, message) => post("error", { code, message }, "error"),
    disconnect: (reason) => {
      post("disconnect", { reason: reason || "網站中斷連線" }, "disconnect");
      handshake = false;
      opts.hooks.onStatus?.("disconnected", reason);
    },
    exportSnapshot: (image, size) => {
      post("event", { image, width: size?.width, height: size?.height }, "exportSnapshot");
    },
    dispose: () => unsub(),
    ready: () => handshake,
    getNodes: () => opts.hooks.getNodes(),
    getNode: (id) => opts.hooks.getNodes().find((n) => n.id === id) ?? null,
    reconnect: () => {
      handshake = false;
      opts.hooks.onStatus?.("idle", "等候重新握手");
    },
  };
}

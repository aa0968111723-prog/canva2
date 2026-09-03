/**
 * Compatibility aliases for the Design Embed Bridge.
 * New code should import from `@/lib/site/bridge`.
 * Channel is `folio-design-bridge`, not the Grok preview bridge.
 */

import type { CoopNode, CoopToken } from "@/lib/documents/types";
import {
  DESIGN_BRIDGE_CHANNEL,
  DESIGN_BRIDGE_VERSION,
  buildEnvelope,
  parseEnvelope,
} from "@/lib/site/bridge/index";
import type { BridgeNode, BridgeToken } from "@/lib/site/bridge/index";

export const FOLIO_CHANNEL = DESIGN_BRIDGE_CHANNEL;
export const FOLIO_PROTOCOL = DESIGN_BRIDGE_VERSION;

export type FolioHello = {
  channel: typeof DESIGN_BRIDGE_CHANNEL;
  type: "hello";
  protocol: number;
  sourceId: string;
};

export type FolioCommandMsg = {
  channel: typeof DESIGN_BRIDGE_CHANNEL;
  type: "command";
  protocol: number;
  sourceId: string;
  command: Record<string, unknown>;
};

export type FolioInbound =
  | { type: "ready"; nodes?: CoopNode[]; tokens?: CoopToken[]; size?: { width: number; height: number }; origin?: string }
  | { type: "denied"; reason?: string }
  | { type: "select"; node?: CoopNode }
  | { type: "nodes"; nodes?: CoopNode[] }
  | { type: "tokens"; tokens?: CoopToken[] }
  | { type: "ack"; command?: Record<string, unknown> }
  | { type: "pong" }
  | { type: "error"; message?: string };

export function folioHello(sourceId: string): FolioHello {
  return { channel: DESIGN_BRIDGE_CHANNEL, type: "hello", protocol: DESIGN_BRIDGE_VERSION, sourceId };
}

export function folioCommand(sourceId: string, command: Record<string, unknown>): FolioCommandMsg {
  return { channel: DESIGN_BRIDGE_CHANNEL, type: "command", protocol: DESIGN_BRIDGE_VERSION, sourceId, command };
}

function asNodes(nodes: BridgeNode[] | undefined): CoopNode[] {
  return (nodes ?? []).map((n) => ({
    id: n.id,
    name: n.name,
    role: n.role,
    width: n.width,
    height: n.height,
    x: n.x,
    y: n.y,
  }));
}

function asTokens(tokens: BridgeToken[] | undefined): CoopToken[] {
  return (tokens ?? []).map((t) => ({ name: t.name, value: t.value, kind: t.kind }));
}

/** Best-effort adapter for tests that still inspect inbound messages. Prefer parseEnvelope. */
export function parseFolioInbound(data: unknown): FolioInbound | null {
  const parsed = parseEnvelope(data, {
    allowOrigins: data && typeof data === "object" && typeof (data as { origin?: unknown }).origin === "string"
      ? [(data as { origin: string }).origin]
      : [],
    handshakeComplete: true,
    granted: undefined,
  });
  if (!parsed.ok) return null;
  const env = parsed.envelope;
  if (env.type === "helloAck") {
    const p = env.payload as { nodes?: BridgeNode[]; tokens?: BridgeToken[]; size?: { width: number; height: number }; metadata?: { url?: string } };
    return { type: "ready", nodes: asNodes(p.nodes), tokens: asTokens(p.tokens), size: p.size, origin: p.metadata?.url };
  }
  if (env.type === "denied") return { type: "denied", reason: (env.payload as { reason?: string }).reason };
  if (env.type === "event" && env.capability === "selection") {
    return { type: "select", node: (env.payload as { node?: CoopNode }).node };
  }
  if (env.type === "event" && env.capability === "nodes") {
    return { type: "nodes", nodes: asNodes((env.payload as { nodes?: BridgeNode[] }).nodes) };
  }
  if (env.type === "error") return { type: "error", message: (env.payload as { message?: string }).message };
  if (env.type === "response") return { type: "ack" };
  return null;
}

export function designHelloEnvelope(sourceId: string, editorOrigin: string, requested: string[] = []) {
  return buildEnvelope({
    requestId: sourceId,
    source: "editor",
    origin: editorOrigin,
    type: "hello",
    payload: { sourceId, requested, editorOrigin },
  });
}

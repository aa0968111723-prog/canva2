/** Design Embed Bridge — independent of the Grok preview host bridge. */

export const DESIGN_BRIDGE_CHANNEL = "folio-design-bridge" as const;
export const DESIGN_BRIDGE_VERSION = 1 as const;

/** Grok preview chrome channel. This protocol must ignore it. */
export const GROK_PREVIEW_CHANNEL = "grok-preview-bridge" as const;

export const BRIDGE_CAPABILITIES = [
  "metadata",
  "nodes",
  "selection",
  "updateText",
  "updateColor",
  "updateToken",
  "updateSize",
  "updateSpacing",
  "exportSnapshot",
  "status",
  "preview",
  "apply",
  "undo",
  "error",
  "disconnect",
] as const;

export type BridgeCapability = (typeof BRIDGE_CAPABILITIES)[number];

export const BRIDGE_MESSAGE_TYPES = [
  "hello",
  "helloAck",
  "denied",
  "request",
  "response",
  "event",
  "preview",
  "confirm",
  "acknowledged",
  "rejected",
  "error",
  "disconnect",
] as const;

export type BridgeMessageType = (typeof BRIDGE_MESSAGE_TYPES)[number];

export const BRIDGE_SOURCES = ["editor", "site"] as const;
export type BridgeSource = (typeof BRIDGE_SOURCES)[number];

export const CHANGE_PHASES = ["preview", "confirm", "acknowledged", "rejected"] as const;
export type ChangePhase = (typeof CHANGE_PHASES)[number];

export const REJECT_CODES = [
  "wrong_channel",
  "wrong_version",
  "unknown_type",
  "unknown_origin",
  "oversized",
  "invalid_schema",
  "no_handshake",
  "capability_denied",
  "invalid_patch",
  "not_found",
  "timeout",
] as const;

export type RejectCode = (typeof REJECT_CODES)[number];

export const MAX_ENVELOPE_BYTES = 64 * 1024;
export const MAX_SNAPSHOT_BYTES = 1_500_000;
export const HANDSHAKE_TIMEOUT_MS = 8000;

export const MUTATION_CAPABILITIES = [
  "updateText",
  "updateColor",
  "updateToken",
  "updateSize",
  "updateSpacing",
] as const;

export type MutationCapability = (typeof MUTATION_CAPABILITIES)[number];

export function isBridgeCapability(value: string): value is BridgeCapability {
  return (BRIDGE_CAPABILITIES as readonly string[]).includes(value);
}

export function isMutationCapability(value: string): value is MutationCapability {
  return (MUTATION_CAPABILITIES as readonly string[]).includes(value);
}

export function isBridgeMessageType(value: string): value is BridgeMessageType {
  return (BRIDGE_MESSAGE_TYPES as readonly string[]).includes(value);
}

export const DEFAULT_REQUESTED_CAPABILITIES: BridgeCapability[] = [...BRIDGE_CAPABILITIES];

export const DEFAULT_GRANTED_CAPABILITIES: BridgeCapability[] = [...BRIDGE_CAPABILITIES];

export {
  DESIGN_BRIDGE_CHANNEL,
  DESIGN_BRIDGE_VERSION,
  GROK_PREVIEW_CHANNEL,
  BRIDGE_CAPABILITIES,
  DEFAULT_REQUESTED_CAPABILITIES,
  DEFAULT_GRANTED_CAPABILITIES,
  MAX_ENVELOPE_BYTES,
  HANDSHAKE_TIMEOUT_MS,
  type BridgeCapability,
  type BridgeMessageType,
  type ChangePhase,
  type MutationCapability,
  type RejectCode,
} from "./protocol.ts";
export { parseEnvelope, buildEnvelope, isGrokPreviewMessage, negotiateCapabilities, envelopeBytes } from "./envelope.ts";
export { originAllowed, parseAllowlist, normalizeOrigin, canHandshakeOrigin, isHttpOrigin } from "./origin.ts";
export { translateSiteChange, changeSummary, proposeFromChange } from "./translate.ts";
export { nextPhase, canConfirm, canReject, canUndo, type BridgeChange } from "./session.ts";
export {
  createBridgeHost,
  iframeTransport,
  parentWindowTransport,
  registerBridgeHost,
  unregisterBridgeHost,
  getBridgeHost,
  nodesToCoop,
  tokensToCoop,
  type BridgeHost,
  type BridgeHostStatus,
  type BridgeTransport,
} from "./host.ts";
export { createBridgeGuest, type BridgeGuest } from "./guest.ts";
export type { BridgeNode, BridgeToken, BridgeMetadata } from "./schema.ts";

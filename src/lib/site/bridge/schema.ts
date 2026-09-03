import { z } from "zod";
import {
  BRIDGE_CAPABILITIES,
  BRIDGE_MESSAGE_TYPES,
  BRIDGE_SOURCES,
  CHANGE_PHASES,
  DESIGN_BRIDGE_CHANNEL,
  type BridgeCapability,
  type BridgeMessageType,
  type BridgeSource,
} from "./protocol.ts";

const cap = z.enum(BRIDGE_CAPABILITIES);
const msgType = z.enum(BRIDGE_MESSAGE_TYPES);
const source = z.enum(BRIDGE_SOURCES);
const phase = z.enum(CHANGE_PHASES);
const MAX_SNAPSHOT_STRING = 2_000_000;

export const EnvelopeSchema = z.object({
  channel: z.literal(DESIGN_BRIDGE_CHANNEL),
  version: z.number().int().positive(),
  requestId: z.string().min(1).max(80),
  source,
  origin: z.string().min(1).max(200),
  timestamp: z.number().finite(),
  type: z.string().min(1).max(40),
  capability: z.string().max(40).optional(),
  payload: z.unknown(),
});

export type RawEnvelope = z.infer<typeof EnvelopeSchema>;

export const NodeSchema = z.object({
  id: z.string().min(1).max(128),
  name: z.string().min(1).max(80),
  role: z.string().max(64).optional(),
  width: z.number().finite().min(0).max(20000).optional(),
  height: z.number().finite().min(0).max(20000).optional(),
  x: z.number().finite().min(-20000).max(20000).optional(),
  y: z.number().finite().min(-20000).max(20000).optional(),
  bindKey: z.string().max(64).optional(),
  text: z.string().max(4000).optional(),
});

export const TokenSchema = z.object({
  name: z.string().min(1).max(64),
  value: z.string().min(1).max(256),
  kind: z.enum(["color", "font", "spacing", "radius", "shadow", "type"]).optional(),
});

export const MetadataSchema = z.object({
  title: z.string().min(1).max(80),
  description: z.string().max(240).optional(),
  themeColor: z.string().max(32).optional(),
  url: z.string().max(500).optional(),
  width: z.number().finite().min(0).max(20000).optional(),
  height: z.number().finite().min(0).max(20000).optional(),
});

export const SizeSchema = z.object({
  width: z.number().finite().min(0).max(20000),
  height: z.number().finite().min(0).max(20000),
});

export const ViewportHintSchema = z.object({
  width: z.number().finite().min(1).max(20000),
  height: z.number().finite().min(1).max(20000),
  name: z.enum(["phone", "tablet", "desktop", "custom"]).optional(),
});

export const HelloPayloadSchema = z.object({
  sourceId: z.string().min(1).max(80),
  requested: z.array(cap).max(24),
  editorOrigin: z.string().min(1).max(200),
  sdkVersion: z.string().max(32).optional(),
  documentId: z.string().max(80).optional(),
  readOnly: z.boolean().optional(),
  viewport: ViewportHintSchema.optional(),
  capabilityToken: z.string().max(160).optional(),
});

export const DeniedPayloadSchema = z.object({
  reason: z.string().min(1).max(240),
  code: z.string().max(40).optional(),
});

export const TextPatchSchema = z.object({
  nodeId: z.string().min(1).max(128),
  text: z.string().max(4000),
});

export const ColorPatchSchema = z
  .object({
    nodeId: z.string().min(1).max(128).optional(),
    token: z.string().max(64).optional(),
    color: z.string().regex(/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/),
  })
  .refine((v) => Boolean(v.nodeId || v.token), { message: "需要 nodeId 或 token" });

export const TokenPatchSchema = z.object({
  name: z.string().min(1).max(64),
  value: z.string().min(1).max(256),
  kind: z.enum(["color", "font", "spacing", "radius", "shadow", "type"]).optional(),
});

export const SizePatchSchema = z
  .object({
    nodeId: z.string().min(1).max(128).optional(),
    width: z.number().finite().min(1).max(20000).optional(),
    height: z.number().finite().min(1).max(20000).optional(),
  })
  .refine((v) => v.width != null || v.height != null, { message: "需要 width 或 height" });

export const SpacingPatchSchema = z
  .object({
    nodeId: z.string().min(1).max(128),
    padding: z.number().finite().min(0).max(400).optional(),
    margin: z.number().finite().min(0).max(400).optional(),
    gap: z.number().finite().min(0).max(400).optional(),
  })
  .refine((v) => v.padding != null || v.margin != null || v.gap != null, { message: "需要 padding、margin 或 gap" });

export const SnapshotPayloadSchema = z.object({
  image: z.string().min(16).max(MAX_SNAPSHOT_STRING),
  width: z.number().finite().min(1).max(20000).optional(),
  height: z.number().finite().min(1).max(20000).optional(),
  mime: z.string().max(40).optional(),
});

export const StatusPayloadSchema = z.object({
  state: z.enum(["ready", "busy", "error", "offline", "disconnected"]),
  message: z.string().max(240).optional(),
});

export const ErrorPayloadSchema = z.object({
  code: z.string().min(1).max(40),
  message: z.string().min(1).max(240),
  requestId: z.string().max(80).optional(),
});

export const SelectionPayloadSchema = z.object({
  nodeId: z.string().max(128).nullable().optional(),
  node: NodeSchema.optional(),
});

export const ChangePayloadSchema = z.object({
  changeId: z.string().min(1).max(80),
  capability: z.enum(["updateText", "updateColor", "updateToken", "updateSize", "updateSpacing"]),
  phase: phase,
  patch: z.unknown(),
  summary: z.string().max(240).optional(),
});

export const DisconnectPayloadSchema = z.object({
  reason: z.string().max(240).optional(),
});

export const ResponsePayloadSchema = z.object({
  ok: z.boolean(),
  status: phase.optional(),
  changeId: z.string().max(80).optional(),
  metadata: MetadataSchema.optional(),
  nodes: z.array(NodeSchema).max(80).optional(),
  tokens: z.array(TokenSchema).max(80).optional(),
  snapshot: SnapshotPayloadSchema.optional(),
  error: ErrorPayloadSchema.optional(),
  granted: z.array(cap).max(24).optional(),
});

export const SnapshotRequestSchema = z.object({
  width: z.number().finite().min(1).max(20000).optional(),
  height: z.number().finite().min(1).max(20000).optional(),
});

export const PATCH_SCHEMAS = {
  updateText: TextPatchSchema,
  updateColor: ColorPatchSchema,
  updateToken: TokenPatchSchema,
  updateSize: SizePatchSchema,
  updateSpacing: SpacingPatchSchema,
} as const;

export function payloadSchemaFor(type: BridgeMessageType, capability?: string) {
  switch (type) {
    case "hello":
      return HelloPayloadSchema;
    case "helloAck":
      return HelloAckPayloadSchema;
    case "denied":
      return DeniedPayloadSchema;
    case "preview":
    case "confirm":
    case "acknowledged":
    case "rejected":
      return ChangePayloadSchema;
    case "error":
      return ErrorPayloadSchema;
    case "disconnect":
      return DisconnectPayloadSchema;
    case "event":
      if (capability === "selection") return SelectionPayloadSchema;
      if (capability === "status") return StatusPayloadSchema;
      if (capability === "nodes") return z.object({ nodes: z.array(NodeSchema).max(80) });
      if (capability === "metadata") return MetadataSchema;
      if (capability === "exportSnapshot") return SnapshotPayloadSchema;
      return z.record(z.string(), z.unknown());
    case "request":
      if (capability === "updateText") return TextPatchSchema;
      if (capability === "updateColor") return ColorPatchSchema;
      if (capability === "updateToken") return TokenPatchSchema;
      if (capability === "updateSize") return SizePatchSchema;
      if (capability === "updateSpacing") return SpacingPatchSchema;
      if (capability === "selection") return SelectionPayloadSchema;
      if (capability === "exportSnapshot") return SnapshotRequestSchema;
      if (capability === "metadata" || capability === "nodes") return z.object({});
      return z.record(z.string(), z.unknown());
    case "response":
      return ResponsePayloadSchema;
    default:
      return z.unknown();
  }
}

void msgType;

export type BridgeNode = z.infer<typeof NodeSchema>;
export type BridgeToken = z.infer<typeof TokenSchema>;
export type BridgeMetadata = z.infer<typeof MetadataSchema>;
export type TextPatch = z.infer<typeof TextPatchSchema>;
export type ColorPatch = z.infer<typeof ColorPatchSchema>;
export type TokenPatch = z.infer<typeof TokenPatchSchema>;
export type SizePatch = z.infer<typeof SizePatchSchema>;
export type SpacingPatch = z.infer<typeof SpacingPatchSchema>;
export type ChangePayload = z.infer<typeof ChangePayloadSchema>;
export type HelloPayload = z.infer<typeof HelloPayloadSchema>;
export type HelloAckPayload = z.infer<typeof HelloAckPayloadSchema>;
export const HelloAckPayloadSchema = z.object({
  granted: z.array(cap).max(24),
  metadata: MetadataSchema,
  nodes: z.array(NodeSchema).max(80).optional(),
  tokens: z.array(TokenSchema).max(80).optional(),
  size: SizeSchema.optional(),
  sdkVersion: z.string().max(32).optional(),
  readOnly: z.boolean().optional(),
  documentId: z.string().max(80).optional(),
});

export type DesignEnvelope = {
  channel: typeof DESIGN_BRIDGE_CHANNEL;
  version: number;
  requestId: string;
  source: BridgeSource;
  origin: string;
  timestamp: number;
  type: BridgeMessageType;
  capability?: BridgeCapability;
  payload: unknown;
};

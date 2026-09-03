import {
  DESIGN_BRIDGE_CHANNEL,
  DESIGN_BRIDGE_VERSION,
  GROK_PREVIEW_CHANNEL,
  MAX_ENVELOPE_BYTES,
  MAX_SNAPSHOT_BYTES,
  type BridgeCapability,
  type BridgeMessageType,
  type BridgeSource,
  type RejectCode,
  isBridgeCapability,
  isBridgeMessageType,
} from "./protocol.ts";
import { EnvelopeSchema, payloadSchemaFor, type DesignEnvelope } from "./schema.ts";
import { canHandshakeOrigin, originAllowed } from "./origin.ts";

export type ParseFail = { ok: false; code: RejectCode; message: string };
export type ParseOk = { ok: true; envelope: DesignEnvelope };
export type ParseResult = ParseOk | ParseFail;

export type ValidateContext = {
  allowOrigins: readonly string[];
  expectedSource?: BridgeSource;
  handshakeComplete: boolean;
  granted?: readonly string[];
  localOrigin?: string;
};

function byteLength(data: unknown): number {
  try {
    const json = JSON.stringify(data);
    if (typeof json !== "string") return Number.POSITIVE_INFINITY;
    if (typeof TextEncoder !== "undefined") return new TextEncoder().encode(json).length;
    return json.length;
  } catch {
    return Number.POSITIVE_INFINITY;
  }
}

export function envelopeBytes(data: unknown) {
  return byteLength(data);
}

export function isGrokPreviewMessage(data: unknown): boolean {
  if (!data || typeof data !== "object") return false;
  return (data as { channel?: unknown }).channel === GROK_PREVIEW_CHANNEL;
}

export function buildEnvelope(opts: {
  requestId: string;
  source: BridgeSource;
  origin: string;
  type: BridgeMessageType;
  capability?: BridgeCapability;
  payload?: unknown;
  timestamp?: number;
}): DesignEnvelope {
  return {
    channel: DESIGN_BRIDGE_CHANNEL,
    version: DESIGN_BRIDGE_VERSION,
    requestId: opts.requestId,
    source: opts.source,
    origin: opts.origin,
    timestamp: opts.timestamp ?? Date.now(),
    type: opts.type,
    capability: opts.capability,
    payload: opts.payload ?? {},
  };
}

export function parseEnvelope(data: unknown, ctx: ValidateContext): ParseResult {
  if (isGrokPreviewMessage(data)) {
    return { ok: false, code: "wrong_channel", message: "忽略 Grok 預覽橋接訊息" };
  }
  if (!data || typeof data !== "object") {
    return { ok: false, code: "invalid_schema", message: "訊息不是物件" };
  }
  const rec = data as { channel?: unknown };
  if (rec.channel !== DESIGN_BRIDGE_CHANNEL) {
    return { ok: false, code: "wrong_channel", message: "未知通道" };
  }

  const size = byteLength(data);
  const maybeType = (data as { type?: unknown }).type;
  const snapshot =
    maybeType === "event" && (data as { capability?: unknown }).capability === "exportSnapshot";
  const limit = snapshot ? MAX_SNAPSHOT_BYTES : MAX_ENVELOPE_BYTES;
  if (size > limit) {
    return { ok: false, code: "oversized", message: `訊息過大（${size} > ${limit} bytes）` };
  }

  const parsed = EnvelopeSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, code: "invalid_schema", message: "envelope 不符合 schema" };
  }
  const env = parsed.data;
  if (env.version !== DESIGN_BRIDGE_VERSION) {
    return { ok: false, code: "wrong_version", message: `不支援的協定版本 ${env.version}` };
  }
  if (!isBridgeMessageType(env.type)) {
    return { ok: false, code: "unknown_type", message: `未知訊息型別 ${env.type}` };
  }
  if (env.capability != null && !isBridgeCapability(env.capability)) {
    return { ok: false, code: "capability_denied", message: `未知 capability ${env.capability}` };
  }
  if (!canHandshakeOrigin(env.origin) || !originAllowed(env.origin, ctx.allowOrigins)) {
    return { ok: false, code: "unknown_origin", message: "來源不在 allowlist" };
  }
  if (ctx.expectedSource && env.source !== ctx.expectedSource) {
    return { ok: false, code: "invalid_schema", message: "source 與角色不符" };
  }

  const openTypes = new Set(["hello", "helloAck", "denied", "error", "disconnect"]);
  if (!ctx.handshakeComplete && !openTypes.has(env.type)) {
    return { ok: false, code: "no_handshake", message: "尚未完成握手" };
  }
  if (env.capability && ctx.handshakeComplete && ctx.granted && !openTypes.has(env.type)) {
    if (!ctx.granted.includes(env.capability)) {
      return { ok: false, code: "capability_denied", message: `未授權 ${env.capability}` };
    }
  }

  const payloadSchema = payloadSchemaFor(env.type, env.capability);
  const payload = payloadSchema.safeParse(env.payload ?? {});
  if (!payload.success) {
    const code = env.type === "preview" || env.type === "confirm" || env.type === "request" ? "invalid_patch" : "invalid_schema";
    return { ok: false, code, message: "payload 不符合 schema" };
  }

  if (env.type === "preview" || env.type === "confirm" || env.type === "acknowledged" || env.type === "rejected") {
    const change = payload.data as { capability: string; patch: unknown };
    const patchSchema = payloadSchemaFor("request", change.capability);
    const patch = patchSchema.safeParse(change.patch);
    if (!patch.success) {
      return { ok: false, code: "invalid_patch", message: "變更內容不符合 schema" };
    }
  }

  return {
    ok: true,
    envelope: {
      channel: DESIGN_BRIDGE_CHANNEL,
      version: env.version,
      requestId: env.requestId,
      source: env.source,
      origin: env.origin,
      timestamp: env.timestamp,
      type: env.type,
      capability: env.capability as BridgeCapability | undefined,
      payload: payload.data,
    },
  };
}

export function negotiateCapabilities(requested: readonly string[], offered: readonly string[]): BridgeCapability[] {
  const offer = new Set(offered);
  const out: BridgeCapability[] = [];
  for (const cap of requested) {
    if (isBridgeCapability(cap) && offer.has(cap) && !out.includes(cap)) out.push(cap);
  }
  return out;
}

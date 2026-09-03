import { DESIGN_BRIDGE_CHANNEL, DESIGN_BRIDGE_VERSION } from "@/lib/site/bridge/protocol.ts";

/** Public SDK semver. Minor adds optional fields; major follows a protocol bump. */
export const FOLIO_SDK_VERSION = "1.0.0";
export const FOLIO_SDK_PROTOCOL = DESIGN_BRIDGE_VERSION;
export const FOLIO_SDK_CHANNEL = DESIGN_BRIDGE_CHANNEL;
export const FOLIO_SDK_NAME = "folio-design-sdk";

export const SDK_COMPAT = {
  minProtocol: 1,
  maxProtocol: 1,
  sdk: FOLIO_SDK_VERSION,
} as const;

export function protocolSupported(version: number) {
  return version >= SDK_COMPAT.minProtocol && version <= SDK_COMPAT.maxProtocol;
}

import type { BridgeCapability, MutationCapability } from "@/lib/site/bridge/protocol.ts";
import type { BridgeMetadata, BridgeNode, BridgeToken } from "@/lib/site/bridge/schema.ts";
import type { BridgeChange } from "@/lib/site/bridge/session.ts";
import type { SdkError, SdkErrorCode } from "./errors.ts";
import type { SdkViewportName } from "./url.ts";

export type FolioSessionStatus =
  | "idle"
  | "connecting"
  | "ready"
  | "denied"
  | "offline"
  | "error"
  | "closed";

export type FolioSessionEvent =
  | { type: "status"; status: FolioSessionStatus; detail?: string }
  | { type: "error"; code: SdkErrorCode; message: string }
  | { type: "ready"; nodes: BridgeNode[]; tokens: BridgeToken[]; metadata?: BridgeMetadata; granted: BridgeCapability[] }
  | { type: "select"; node: BridgeNode | null }
  | { type: "change"; change: BridgeChange }
  | { type: "close"; reason?: string };

export type FolioSessionListener = (event: FolioSessionEvent) => void;

export type ViewportInput = SdkViewportName | { width: number; height: number; name?: SdkViewportName };

export type GuestInitOptions = {
  allowOrigins: readonly string[];
  capabilities?: readonly BridgeCapability[];
  readOnly?: boolean;
  viewport?: ViewportInput;
  documentId?: string;
  metadata?: BridgeMetadata;
  nodes?: BridgeNode[];
  tokens?: BridgeToken[];
  getMetadata?: () => BridgeMetadata;
  getNodes?: () => BridgeNode[];
  getTokens?: () => BridgeToken[];
  onPreview?: (change: BridgeChange) => { status: "preview" | "acknowledged" | "rejected"; reason?: string };
  onConfirm?: (change: BridgeChange) => { status: "preview" | "acknowledged" | "rejected"; reason?: string };
  onUndo?: (change: BridgeChange) => { status: "preview" | "acknowledged" | "rejected"; reason?: string };
  onSelect?: (nodeId: string | null) => void;
  onSnapshot?: () => { image: string; width?: number; height?: number } | null;
  onStatus?: (status: FolioSessionStatus, detail?: string) => void;
  onError?: (error: SdkError) => void;
  onClose?: (reason?: string) => void;
};

export type EmbedInitOptions = {
  editorUrl: string;
  documentId: string;
  container?: HTMLElement | string | null;
  allowOrigins?: readonly string[];
  viewport?: ViewportInput;
  readOnly?: boolean;
  capabilities?: readonly BridgeCapability[];
  /** Short-lived, document-scoped write token. Never placed in the iframe URL. */
  capabilityToken?: string;
  onStatus?: (status: FolioSessionStatus, detail?: string) => void;
  onError?: (error: SdkError) => void;
  onReady?: (info: { granted: BridgeCapability[]; nodes: BridgeNode[]; tokens: BridgeToken[] }) => void;
  onSelect?: (node: BridgeNode | null) => void;
  onChange?: (change: BridgeChange) => void;
  onClose?: (reason?: string) => void;
};

export type FolioSession = {
  version: string;
  protocol: number;
  status: () => FolioSessionStatus;
  granted: () => BridgeCapability[];
  getNode: (id: string) => BridgeNode | null;
  getNodes: () => BridgeNode[];
  getTokens: () => BridgeToken[];
  select: (node: BridgeNode | string | null) => void;
  updateToken: (name: string, value: string, kind?: BridgeToken["kind"]) => BridgeChange | SdkError;
  previewPatch: (capability: MutationCapability, patch: unknown) => BridgeChange | SdkError;
  confirmPatch: (changeId: string) => BridgeChange | SdkError;
  rejectPatch: (changeId: string, reason?: string) => BridgeChange | SdkError;
  exportSnapshot: () => void;
  reconnect: () => void;
  disconnect: (reason?: string) => void;
  destroy: () => void;
  on: (listener: FolioSessionListener) => () => void;
};

export type { BridgeNode, BridgeToken, BridgeMetadata, BridgeCapability, MutationCapability, BridgeChange };

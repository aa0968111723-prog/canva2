export type FolioSdkStatus = "idle" | "connecting" | "ready" | "denied" | "offline" | "error" | "closed";

export type FolioSdkNode = {
  id: string;
  name: string;
  role?: string;
  width?: number;
  height?: number;
  x?: number;
  y?: number;
  bindKey?: string;
  text?: string;
};

export type FolioSdkToken = { name: string; value: string; kind?: string };

export type FolioSdkSession = {
  version: string;
  protocol: number;
  status: () => FolioSdkStatus;
  granted: () => string[];
  getNode: (id: string) => FolioSdkNode | null;
  getNodes: () => FolioSdkNode[];
  getTokens: () => FolioSdkToken[];
  select: (node: FolioSdkNode | string | null) => void;
  updateToken: (name: string, value: string, kind?: string) => unknown;
  previewPatch: (capability: string, patch: unknown) => unknown;
  confirmPatch: (changeId: string) => unknown;
  rejectPatch: (changeId: string, reason?: string) => unknown;
  exportSnapshot: () => void;
  reconnect: () => void;
  disconnect: (reason?: string) => void;
  destroy: () => void;
};

export type FolioDesign = FolioSdkSession & {
  channel: "folio-design-bridge";
  sdkVersion: string;
  init: (opts: Record<string, unknown>) => FolioSdkSession;
  allow: (opts: Record<string, unknown>) => void;
  deny: (reason?: string) => void;
  scan: (root?: ParentNode) => { nodes: FolioSdkNode[]; tokens: FolioSdkToken[] };
  embed: (opts: {
    editorUrl: string;
    documentId: string;
    container?: HTMLElement | string | null;
    allowOrigins?: string[];
    viewport?: string | { width: number; height: number };
    readOnly?: boolean;
    capabilities?: string[];
    capabilityToken?: string;
    onStatus?: (status: FolioSdkStatus, detail?: string) => void;
    onError?: (error: { code: string; message: string }) => void;
    onReady?: (info: { granted: string[]; nodes: FolioSdkNode[]; tokens: FolioSdkToken[] }) => void;
    onSelect?: (node: FolioSdkNode | null) => void;
    onChange?: (change: unknown) => void;
    onClose?: (reason?: string) => void;
  }) => FolioSdkSession;
};

declare global {
  interface Window {
    FolioDesign: FolioDesign;
    FolioStudio: Pick<FolioDesign, "allow" | "deny" | "select"> & { version: number; setNodes: FolioDesign["select"]; setTokens: (tokens: FolioSdkToken[]) => void };
  }
}

export {};

export const SDK_ERROR_CODES = [
  "invalid_config",
  "iframe_failed",
  "embed_denied",
  "origin_mismatch",
  "version_mismatch",
  "permission_denied",
  "patch_rejected",
  "editor_closed",
  "timeout",
  "read_only",
  "not_found",
  "no_handshake",
] as const;

export type SdkErrorCode = (typeof SDK_ERROR_CODES)[number];

export const SDK_ERROR_LABEL: Record<SdkErrorCode, string> = {
  invalid_config: "設定無效",
  iframe_failed: "編輯器 iframe 載入失敗",
  embed_denied: "網站拒絕被嵌入",
  origin_mismatch: "來源不在 allowlist",
  version_mismatch: "協定版本不符",
  permission_denied: "權限不足",
  patch_rejected: "變更被拒絕",
  editor_closed: "編輯器已關閉",
  timeout: "連線逾時",
  read_only: "目前為唯讀",
  not_found: "找不到對象",
  no_handshake: "尚未完成握手",
};

export type SdkError = { code: SdkErrorCode; message: string };

export function sdkError(code: SdkErrorCode, message?: string): SdkError {
  return { code, message: message || SDK_ERROR_LABEL[code] };
}

export function isSdkError(value: unknown): value is SdkError {
  if (!value || typeof value !== "object") return false;
  const rec = value as { code?: unknown; message?: unknown };
  return typeof rec.code === "string" && (SDK_ERROR_CODES as readonly string[]).includes(rec.code) && typeof rec.message === "string";
}

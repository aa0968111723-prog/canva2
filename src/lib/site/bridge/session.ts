import type { FolioCommand } from "@/lib/commands/types";
import type { ChangePhase, MutationCapability, RejectCode } from "./protocol.ts";

export type BridgeChange = {
  id: string;
  capability: MutationCapability;
  phase: ChangePhase;
  patch: unknown;
  commands: FolioCommand[];
  summary: string;
  createdAt: number;
  source: "editor" | "site";
  error?: string;
};

export function nextPhase(
  current: ChangePhase,
  event: "preview" | "confirm" | "acknowledged" | "rejected",
): { ok: true; phase: ChangePhase } | { ok: false; code: RejectCode; message: string } {
  if (event === "rejected") return { ok: true, phase: "rejected" };
  if (event === "preview") {
    if (current === "preview" || current === "confirm") return { ok: true, phase: "preview" };
    if (current === "acknowledged" || current === "rejected") {
      return { ok: false, code: "invalid_patch", message: "已結束的變更不能再預覽" };
    }
    return { ok: true, phase: "preview" };
  }
  if (event === "confirm") {
    if (current !== "preview") return { ok: false, code: "invalid_patch", message: "只能確認預覽中的變更" };
    return { ok: true, phase: "confirm" };
  }
  if (event === "acknowledged") {
    if (current !== "confirm" && current !== "preview") {
      return { ok: false, code: "invalid_patch", message: "尚未確認，不能標記為已套用" };
    }
    return { ok: true, phase: "acknowledged" };
  }
  return { ok: false, code: "unknown_type", message: "未知狀態" };
}

export function canUndo(change: BridgeChange) {
  return change.phase === "acknowledged";
}

export function canConfirm(change: BridgeChange) {
  return change.phase === "preview";
}

export function canReject(change: BridgeChange) {
  return change.phase === "preview" || change.phase === "confirm";
}

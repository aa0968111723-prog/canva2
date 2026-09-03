import { applyCommand, commandToMcpText, mcpCommandPayload } from "@/lib/commands/apply";
import { parseCommand } from "@/lib/commands/parse";
import { extractSite, type SiteExtract } from "@/lib/commands/site";
import { COMMAND_LABEL, type ApplyContext, type CommandApplyResult, type FolioCommand } from "@/lib/commands/types";
import { summarizeDoc } from "@/lib/commands/walk";
import type { FolioDoc, FrameStatus } from "@/lib/documents/types";

export type SiteProbe = SiteExtract & {
  sanitizedUrl: string;
  origin: string;
  frame: FrameStatus;
  stripped: string[];
};

export type CommandEffects = {
  publish?: (name: string, doc: FolioDoc) => Promise<{ id: string; name: string; writeToken?: string }>;
  fetchSite?: (url: string) => Promise<SiteExtract>;
  probeSite?: (url: string) => Promise<SiteProbe>;
};

function failIo(op: string, message: string, before = ""): CommandApplyResult {
  return {
    ok: false,
    op,
    label: COMMAND_LABEL[op as keyof typeof COMMAND_LABEL] ?? op,
    before,
    after: before,
    affectedIds: [],
    error: { code: "io", message },
  };
}

export async function runCommand(
  doc: FolioDoc,
  command: FolioCommand,
  ctx: ApplyContext = {},
  effects: CommandEffects = {},
): Promise<CommandApplyResult> {
  const before = summarizeDoc(doc);
  if (command.op === "publish") {
    if (!effects.publish) return applyCommand(doc, command, ctx);
    try {
      const pub = await effects.publish(command.name?.trim() || doc.name, doc);
      return {
        ok: true,
        op: "publish",
        label: COMMAND_LABEL.publish,
        before,
        after: `已發布「${pub.name}」`,
        affectedIds: [],
        result: { id: pub.id, name: pub.name, writeToken: pub.writeToken },
      };
    } catch (e) {
      return failIo("publish", e instanceof Error ? e.message : "發布失敗", before);
    }
  }
  if (command.op === "importSite") {
    const hasMeta = !!(command.title || command.themeColor || (command.headings && command.headings.length) || (command.colors && command.colors.length));
    if (!hasMeta && command.html) {
      return applyCommand(doc, { ...command, ...extractSite(command.html, command.url) }, ctx);
    }
    const wantsProbe = (command.mode === "live" || command.mode === "cooperative") && !command.frameStatus && !!command.url;
    if (wantsProbe && effects.probeSite) {
      try {
        const probe = await effects.probeSite(command.url);
        return applyCommand(
          doc,
          {
            ...command,
            url: probe.sanitizedUrl || command.url,
            title: command.title || probe.title,
            description: command.description || probe.description,
            themeColor: command.themeColor || probe.themeColor,
            headings: command.headings ?? probe.headings,
            colors: command.colors ?? probe.colors,
            frameStatus: probe.frame,
          },
          ctx,
        );
      } catch (e) {
        return failIo("importSite", e instanceof Error ? e.message : "無法探測網站", before);
      }
    }
    if (!hasMeta && command.url && command.mode !== "snapshot") {
      if (!effects.fetchSite && !effects.probeSite) return failIo("importSite", "沒有網站抓取實作，無法匯入", before);
      try {
        if (effects.probeSite) {
          const probe = await effects.probeSite(command.url);
          return applyCommand(doc, { ...command, ...probe, url: probe.sanitizedUrl, frameStatus: probe.frame }, ctx);
        }
        const meta = await effects.fetchSite!(command.url);
        return applyCommand(doc, { ...command, ...meta }, ctx);
      } catch (e) {
        return failIo("importSite", e instanceof Error ? e.message : "無法抓取網站", before);
      }
    }
  }
  return applyCommand(doc, command, ctx);
}

export function parseAndApply(doc: FolioDoc, input: unknown, ctx: ApplyContext = {}): CommandApplyResult {
  const parsed = parseCommand(input);
  if (!parsed.ok) {
    return {
      ok: false,
      op: "invalid",
      label: "無效指令",
      before: summarizeDoc(doc),
      after: summarizeDoc(doc),
      affectedIds: [],
      error: parsed.error,
    };
  }
  return applyCommand(doc, parsed.command, ctx);
}

export { commandToMcpText, mcpCommandPayload, parseCommand };

import { useState } from "react";
import { Check, Eye, EyeOff, List, Undo2, X } from "lucide-react";
import { COMMAND_LABEL, type CommandOp } from "@/lib/commands/types";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function ProposalBanner() {
  const proposal = useEditor((s) => s.proposal);
  const preview = useEditor((s) => s.proposalPreview);
  const [open, setOpen] = useState(false);
  if (!proposal) return null;
  return (
    <div
      className="pointer-events-auto absolute inset-x-0 top-0 z-30 flex justify-center px-3 pt-3"
      data-testid="proposal-banner"
    >
      <div className="w-full max-w-xl rounded-lg border border-border bg-elevated/95 p-3 shadow-xl backdrop-blur-sm">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium">建議：{proposal.title}</p>
            <p className="mt-0.5 text-2xs leading-relaxed text-muted">
              {proposal.summary || `將變更 ${proposal.affectedIds.length || proposal.commands.length} 處。確認後才寫入稿件。`}
            </p>
            <p className="mt-1 font-mono text-micro text-subtle" data-testid="proposal-after">
              套用後：{proposal.previewAfter}
            </p>
          </div>
          <button
            type="button"
            aria-label="拒絕建議"
            className="flex size-11 shrink-0 items-center justify-center rounded-md text-muted hover:bg-surface hover:text-fg"
            onClick={() => useEditor.getState().rejectProposal()}
          >
            <X className="size-4" />
          </button>
        </div>
        {open ? (
          <ul className="mt-2 max-h-36 overflow-y-auto rounded-md border border-hairline bg-surface p-2 text-2xs text-muted">
            {proposal.commands.map((c, i) => (
              <li key={`${c.op}-${i}`} className="truncate py-0.5">
                {COMMAND_LABEL[c.op as CommandOp] ?? c.op}
              </li>
            ))}
            <li className="mt-1 font-mono text-micro text-subtle">套用後：{proposal.previewAfter}</li>
          </ul>
        ) : null}
        <div className="mt-2 flex flex-wrap gap-1">
          <Action
            testId="proposal-apply"
            onClick={() => useEditor.getState().applyProposal()}
            primary
          >
            <Check className="size-3.5" />
            套用
          </Action>
          <Action testId="proposal-reject" onClick={() => useEditor.getState().rejectProposal()}>
            <X className="size-3.5" />
            拒絕
          </Action>
          <Action onClick={() => useEditor.getState().setProposalPreview(!preview)}>
            {preview ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
            {preview ? "看原稿" : "看預覽"}
          </Action>
          <Action onClick={() => setOpen((v) => !v)}>
            <List className="size-3.5" />
            變更內容
          </Action>
          <Action
            onClick={() => {
              useEditor.getState().rejectProposal();
              useEditor.getState().undo();
            }}
          >
            <Undo2 className="size-3.5" />
            撤銷
          </Action>
        </div>
      </div>
    </div>
  );
}

function Action({
  onClick,
  children,
  primary,
  testId,
}: {
  onClick: () => void;
  children: React.ReactNode;
  primary?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      onClick={onClick}
      className={cn(
        "flex h-11 flex-1 items-center justify-center gap-1 rounded-md px-2 text-2xs font-medium",
        primary ? "bg-accent text-accent-fg" : "bg-surface text-fg hover:bg-panel",
      )}
    >
      {children}
    </button>
  );
}

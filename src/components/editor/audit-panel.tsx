import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { auditDoc, auditSummary, collectFixCommands, type AuditIssue, type AuditKind } from "@/lib/design/audit";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

const KIND_LABEL: Record<AuditKind, string> = {
  contrast: "對比",
  "text-size": "字級",
  overflow: "溢出",
  misalign: "對齊",
  spacing: "間距",
  "safe-area": "安全區",
  "pixel-res": "解析度",
  "missing-font": "字體",
  "brand-drift": "品牌色",
};

const SEV_LABEL = { error: "錯誤", warn: "警告", info: "提示" } as const;

export function AuditPanel() {
  const doc = useEditor((s) => s.doc);
  const tick = useEditor((s) => s.tick);
  const past = useEditor((s) => s.past.length);
  void tick;
  void past;
  const issues = useMemo(() => (doc ? auditDoc(doc) : []), [doc, tick, past, doc?.updatedAt]);
  const sum = auditSummary(issues);
  const [filter, setFilter] = useState<"all" | "error" | "warn" | "info">("all");
  const shown = filter === "all" ? issues : issues.filter((i) => i.severity === filter);
  const grouped = groupByKind(shown);

  if (!doc) return <p className="text-sm text-muted">文件載入中…</p>;

  return (
    <div className="flex flex-col gap-4" data-testid="audit-panel">
      <div>
        <p className="text-sm font-medium">設計檢查</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          {sum.total
            ? `${sum.error} 個錯誤、${sum.warn} 個警告、${sum.info} 個提示。問題都寫出位置，修正走同一套指令。`
            : "目前沒有檢查問題。"}
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        {(
          [
            ["all", `全部 ${sum.total}`],
            ["error", `錯誤 ${sum.error}`],
            ["warn", `警告 ${sum.warn}`],
            ["info", `提示 ${sum.info}`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setFilter(id)}
            className={cn("h-11 rounded-md px-3 text-2xs", filter === id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
          >
            {label}
          </button>
        ))}
      </div>
      {issues.some((i) => i.fix) ? (
        <div className="flex gap-1">
          <button
            type="button"
            data-testid="audit-fix-all"
            className="h-11 flex-1 rounded-md bg-accent text-xs font-medium text-accent-fg"
            onClick={() => {
              const commands = collectFixCommands(filter === "all" ? issues : shown);
              if (!commands.length) return;
              const r = useEditor.getState().dispatch({ op: "batch", commands, label: "修正檢查問題" }, "canvas");
              if (!r.ok) toast.error(r.error?.message ?? "無法修正");
              else toast.success("已套用修正，可用復原撤銷");
            }}
          >
            修正可見問題
          </button>
          <button
            type="button"
            className="h-11 rounded-md border border-border px-3 text-xs"
            onClick={() => {
              const commands = collectFixCommands(filter === "all" ? issues : shown);
              if (!commands.length) return;
              useEditor.getState().dispatch(
                { op: "proposeChanges", title: "檢查修正", summary: "預覽後再套用，可拒絕或撤銷。", commands },
                "canvas",
              );
            }}
          >
            先預覽
          </button>
        </div>
      ) : null}
      {shown.length ? (
        <div className="flex flex-col gap-4">
          {grouped.map(([kind, list]) => (
            <section key={kind}>
              <p className="mb-1.5 text-2xs font-medium tracking-wider text-subtle uppercase">{KIND_LABEL[kind]}</p>
              <ul className="flex flex-col gap-2">
                {list.map((issue) => (
                  <IssueCard key={issue.id} issue={issue} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-md border border-hairline px-3 py-4 text-sm text-muted">
          <CheckCircle2 className="size-4 text-accent" />
          這個篩選沒有問題。
        </div>
      )}
    </div>
  );
}

function IssueCard({ issue }: { issue: AuditIssue }) {
  const Icon = issue.severity === "error" ? XCircle : issue.severity === "warn" ? AlertTriangle : Info;
  const color = issue.severity === "error" ? "text-danger" : issue.severity === "warn" ? "text-accent" : "text-muted";
  return (
    <li className="rounded-md border border-hairline bg-elevated/30 p-2.5" data-testid={`audit-issue-${issue.kind}`}>
      <div className="flex items-start gap-2">
        <Icon className={cn("mt-0.5 size-3.5 shrink-0", color)} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{issue.title}</p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted">{issue.detail}</p>
          <p className="mt-1 font-mono text-micro text-subtle">
            {SEV_LABEL[issue.severity]}
            {issue.objectIds.length ? ` · ${issue.objectIds.length} 個物件` : ""}
          </p>
        </div>
      </div>
      <div className="mt-2 flex gap-1">
        {issue.objectIds[0] ? (
          <button
            type="button"
            className="h-11 flex-1 rounded-md bg-surface text-2xs text-fg hover:bg-elevated"
            onClick={() => useEditor.getState().select(issue.objectIds)}
          >
            選取位置
          </button>
        ) : null}
        {issue.fix ? (
          <button
            type="button"
            data-testid={`audit-fix-${issue.id}`}
            className="h-11 flex-1 rounded-md bg-elevated text-2xs font-medium text-fg"
            onClick={() => {
              const r = useEditor.getState().dispatch(
                issue.fix!.commands.length === 1
                  ? issue.fix!.commands[0]!
                  : { op: "batch", commands: issue.fix!.commands, label: issue.fix!.label },
                "canvas",
              );
              if (!r.ok) toast.error(r.error?.message ?? "無法修正");
            }}
          >
            {issue.fix.label}
          </button>
        ) : null}
      </div>
    </li>
  );
}

function groupByKind(issues: AuditIssue[]): [AuditKind, AuditIssue[]][] {
  const map = new Map<AuditKind, AuditIssue[]>();
  for (const i of issues) {
    const list = map.get(i.kind) ?? [];
    list.push(i);
    map.set(i.kind, list);
  }
  return [...map.entries()];
}

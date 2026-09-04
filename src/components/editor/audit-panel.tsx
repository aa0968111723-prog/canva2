import { useMemo, useState } from "react";
import { toast } from "sonner";
import { AlertTriangle, CheckCircle2, Info, XCircle } from "lucide-react";
import { revealAuditIssue } from "@/components/editor/use-layout";
import {
  AUDIT_HONESTY,
  AUDIT_KIND_LABEL,
  auditDoc,
  auditSummary,
  collectFixCommands,
  filterIgnoredIssues,
  issueToProposal,
  type AuditIssue,
  type AuditKind,
} from "@/lib/design/audit";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

const SEV_LABEL = { error: "錯誤", warn: "警告", info: "提示" } as const;

export function AuditPanel() {
  const doc = useEditor((s) => s.doc);
  const tick = useEditor((s) => s.tick);
  const past = useEditor((s) => s.past.length);
  const ignored = useEditor((s) => s.ignoredAuditIds);
  void tick;
  void past;
  const raw = useMemo(() => (doc ? auditDoc(doc) : []), [doc, tick, past, doc?.updatedAt]);
  const issues = useMemo(() => filterIgnoredIssues(raw, ignored), [raw, ignored]);
  const sum = auditSummary(issues);
  const ignoredCount = raw.length - issues.length;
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
            ? `${sum.error} 個錯誤、${sum.warn} 個警告、${sum.info} 個提示。每個問題都能定位到畫布，修正走同一套指令。`
            : ignoredCount
              ? "可見問題都已忽略。"
              : "目前沒有檢查問題。"}
        </p>
      </div>
      <p
        className="rounded-md border border-hairline bg-elevated/40 px-3 py-2 text-2xs leading-relaxed text-muted"
        data-testid="audit-honesty"
      >
        {AUDIT_HONESTY}列出的是對比、字級、對齊、觸控與輸出等規則，不能當成「看起來沒問題」的證明。AI 的大幅排版修正只會進預覽，不會直接寫入。
      </p>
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
                {
                  op: "proposeChanges",
                  title: "檢查修正",
                  summary: `${AUDIT_HONESTY}預覽後再套用，可拒絕或撤銷。`,
                  commands,
                },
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
              <p className="mb-1.5 text-2xs font-medium tracking-wider text-subtle uppercase">{AUDIT_KIND_LABEL[kind]}</p>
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
      {ignoredCount ? (
        <button
          type="button"
          className="h-11 rounded-md border border-hairline text-2xs text-muted hover:bg-elevated hover:text-fg"
          data-testid="audit-restore-ignored"
          onClick={() => useEditor.getState().restoreIgnoredAudits()}
        >
          已忽略 {ignoredCount} 則 · 全部恢復
        </button>
      ) : null}
    </div>
  );
}

function IssueCard({ issue }: { issue: AuditIssue }) {
  const [reasonOpen, setReasonOpen] = useState(false);
  const Icon = issue.severity === "error" ? XCircle : issue.severity === "warn" ? AlertTriangle : Info;
  const color = issue.severity === "error" ? "text-danger" : issue.severity === "warn" ? "text-accent" : "text-muted";
  const locatable = issue.objectIds.length > 0 || !!issue.artboardId;
  return (
    <li className="rounded-md border border-hairline bg-elevated/30 p-2.5" data-testid={`audit-issue-${issue.kind}`}>
      <div className="flex items-start gap-2">
        <Icon className={cn("mt-0.5 size-3.5 shrink-0", color)} />
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{issue.title}</p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted">{issue.detail}</p>
          <p className="mt-1 font-mono text-micro text-subtle">
            {SEV_LABEL[issue.severity]}
            {issue.objectIds.length ? ` · ${issue.objectIds.length} 個物件` : issue.artboardId ? " · 畫板" : ""}
            {issue.layoutImpact ? " · 會改排版" : ""}
            {issue.visualVerified ? "" : " · 未驗證視覺品質"}
          </p>
        </div>
      </div>
      {reasonOpen ? (
        <div className="mt-2 rounded-md bg-surface px-2.5 py-2 text-2xs leading-relaxed text-muted" data-testid={`audit-reason-body-${issue.id}`}>
          <p>{issue.reason ?? issue.detail}</p>
          {issue.rule ? <p className="mt-1 font-mono text-micro text-subtle">{issue.rule}</p> : null}
          {issue.metrics ? (
            <p className="mt-1 font-mono text-micro text-subtle">
              {Object.entries(issue.metrics)
                .map(([k, v]) => `${k} ${v}`)
                .join(" · ")}
            </p>
          ) : null}
          <p className="mt-1 text-micro text-subtle">{AUDIT_HONESTY}</p>
        </div>
      ) : null}
      <div className="mt-2 flex flex-wrap gap-1">
        {locatable ? (
          <button
            type="button"
            data-testid={`audit-locate-${issue.id}`}
            className="h-11 min-w-[4.5rem] flex-1 rounded-md bg-surface text-2xs text-fg hover:bg-elevated"
            onClick={() => revealAuditIssue(issue.objectIds, issue.artboardId)}
          >
            選取位置
          </button>
        ) : null}
        <button
          type="button"
          data-testid={`audit-reason-${issue.id}`}
          className="h-11 min-w-[4.5rem] flex-1 rounded-md bg-surface text-2xs text-fg hover:bg-elevated"
          onClick={() => setReasonOpen((v) => !v)}
        >
          {reasonOpen ? "收起原因" : "查看原因"}
        </button>
        {issue.fix ? (
          <>
            <button
              type="button"
              data-testid={`audit-preview-${issue.id}`}
              className="h-11 min-w-[4.5rem] flex-1 rounded-md bg-surface text-2xs text-fg hover:bg-elevated"
              onClick={() => {
                const proposal = issueToProposal(issue);
                if (!proposal) return;
                useEditor.getState().dispatch(proposal, "canvas");
              }}
            >
              預覽修正
            </button>
            <button
              type="button"
              data-testid={`audit-fix-${issue.id}`}
              className="h-11 min-w-[4.5rem] flex-1 rounded-md bg-elevated text-2xs font-medium text-fg"
              onClick={() => {
                const r = useEditor.getState().dispatch(
                  issue.fix!.commands.length === 1
                    ? issue.fix!.commands[0]!
                    : { op: "batch", commands: issue.fix!.commands, label: issue.fix!.label },
                  "canvas",
                );
                if (!r.ok) toast.error(r.error?.message ?? "無法修正");
                else toast.success("已套用修正");
              }}
            >
              套用修正
            </button>
          </>
        ) : null}
        <button
          type="button"
          data-testid={`audit-ignore-${issue.id}`}
          className="h-11 min-w-[4.5rem] flex-1 rounded-md border border-hairline text-2xs text-muted hover:bg-elevated hover:text-fg"
          onClick={() => useEditor.getState().ignoreAudit(issue.id)}
        >
          忽略
        </button>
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
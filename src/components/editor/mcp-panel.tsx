import { useEffect, useState } from "react";
import { Loader2, Plug, PlugZap, ShieldAlert, Square, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { mcpStatusLabel, useMcp } from "@/lib/editor/mcp-store";
import type { McpConnectionView, McpPublicTool } from "@/lib/mcp/types";
import { cn } from "@/lib/utils";

export function McpPanel() {
  const servers = useMcp((s) => s.servers);
  const selectedId = useMcp((s) => s.selectedId);
  const logs = useMcp((s) => s.logs);
  const pending = useMcp((s) => s.pending);
  const lastResource = useMcp((s) => s.lastResource);
  const lastPatch = useMcp((s) => s.lastPatch);
  const busy = useMcp((s) => s.busy);
  const error = useMcp((s) => s.error);
  const hydrated = useMcp((s) => s.hydrated);
  const selected = servers.find((s) => s.id === selectedId) ?? servers[0] ?? null;

  useEffect(() => {
    if (!hydrated) void useMcp.getState().hydrate();
  }, [hydrated]);

  useEffect(() => {
    return () => {
      useMcp.getState().stopSession();
    };
  }, []);

  return (
    <div className="flex flex-col gap-5" data-testid="mcp-panel">
      <div>
        <p className="text-sm font-medium">MCP 代理</p>
        <p className="mt-1 text-sm leading-relaxed text-muted">
          連到外部 MCP 搜尋參考、讀品牌規範、檢查設計。密鑰只留在伺服器。修改一定先預覽，確認後才寫入稿件。
        </p>
        <div className="mt-2 flex gap-1">
          <button
            type="button"
            data-testid="mcp-stop"
            className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated px-2 text-2xs text-fg"
            onClick={() => useMcp.getState().stopSession()}
          >
            <Square className="size-3.5" />
            停止 AI
          </button>
          <button
            type="button"
            data-testid="mcp-clear"
            className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-elevated px-2 text-2xs text-fg"
            onClick={() => useMcp.getState().clearTranscript()}
          >
            清空對話
          </button>
        </div>
      </div>

      {error ? (
        <p className="rounded-md border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger" role="alert" data-testid="mcp-error">
          {error}
        </p>
      ) : null}

      {!hydrated || (busy && !servers.length) ? (
        <p className="flex items-center gap-2 text-sm text-muted">
          <Loader2 className="size-4 animate-spin" />
          載入連線…
        </p>
      ) : null}

      <AddServerForm />

      <div>
        <p className="mb-2 text-2xs font-medium tracking-wider text-subtle uppercase">伺服器</p>
        {servers.length ? (
          <ul className="flex flex-col gap-1">
            {servers.map((s) => (
              <li key={s.id}>
                <ServerRow server={s} active={selected?.id === s.id} />
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">尚未連線。先連內建「Folio 設計參考」。 </p>
        )}
      </div>

      {selected ? <ServerDetail server={selected} busy={busy} /> : null}

      {pending ? <ConfirmCall /> : null}

      {lastPatch && !pending ? (
        <div className="rounded-md border border-hairline bg-surface px-3 py-2" data-testid="mcp-last-patch">
          <p className="text-2xs font-medium tracking-wider text-subtle uppercase">上次結果</p>
          <p className="mt-1 text-sm">{lastPatch.title}</p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted">{lastPatch.summary}</p>
          {!lastPatch.verified ? (
            <p className="mt-1 text-2xs text-danger">未驗證，未套用。</p>
          ) : lastPatch.commands.length ? (
            <p className="mt-1 text-2xs text-muted">已送出設計變更預覽，請在畫布上套用或拒絕。</p>
          ) : null}
        </div>
      ) : null}

      {lastResource ? (
        <div className="rounded-md border border-hairline bg-surface px-3 py-2" data-testid="mcp-resource-view">
          <p className="text-2xs font-medium tracking-wider text-subtle uppercase">資源</p>
          <p className="mt-1 font-mono text-2xs text-muted">{lastResource.uri}</p>
          <pre className="mt-2 max-h-32 overflow-auto whitespace-pre-wrap font-mono text-micro text-muted">{lastResource.text.slice(0, 800)}</pre>
        </div>
      ) : null}

      <div>
        <p className="mb-2 text-2xs font-medium tracking-wider text-subtle uppercase">執行紀錄</p>
        {logs.length ? (
          <ul className="flex flex-col gap-1" data-testid="mcp-log">
            {logs.slice(0, 12).map((row) => (
              <li key={row.id} className="rounded-md border border-hairline px-2 py-2">
                <div className="flex items-baseline justify-between gap-2">
                  <span className={cn("truncate text-xs", row.ok ? "text-fg" : "text-danger")}>
                    {row.tool || row.resource || row.kind}
                  </span>
                  <span className="shrink-0 font-mono text-micro text-subtle">{row.durationMs}ms</span>
                </div>
                <p className="mt-0.5 truncate text-2xs text-muted">{row.outputSummary}</p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {!row.verified ? <Badge tone="danger">未驗證</Badge> : null}
                  {row.proposed ? <Badge>待確認</Badge> : null}
                  {row.citations[0] ? <Badge>{row.citations[0].title}</Badge> : null}
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">還沒有執行。連線後呼叫工具會留下紀錄、摘要與來源。</p>
        )}
      </div>
    </div>
  );
}

function ServerRow({ server, active }: { server: McpConnectionView; active: boolean }) {
  return (
    <button
      type="button"
      data-testid={`mcp-server-${server.id}`}
      aria-pressed={active}
      onClick={() => useMcp.getState().select(server.id)}
      className={cn(
        "flex w-full items-start gap-2 rounded-md px-2 py-2 text-left",
        active ? "bg-elevated" : "hover:bg-elevated/60",
      )}
    >
      {server.status === "connected" ? <PlugZap className="mt-0.5 size-4 shrink-0 text-fg" /> : <Plug className="mt-0.5 size-4 shrink-0 text-muted" />}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium">{server.name}</span>
        <span className="mt-0.5 block truncate font-mono text-micro text-subtle">
          {mcpStatusLabel(server.status)} · {server.origin}
        </span>
      </span>
    </button>
  );
}

function ServerDetail({ server, busy }: { server: McpConnectionView; busy: boolean }) {
  const connected = server.status === "connected";
  return (
    <div className="flex flex-col gap-3" data-testid="mcp-server-detail">
      <div className="flex flex-wrap gap-1">
        <Badge tone={connected ? "on" : server.status === "error" || server.status === "timeout" ? "danger" : "mute"}>
          {mcpStatusLabel(server.status)}
        </Badge>
        <Badge>{server.origin}</Badge>
        {server.hasAuth ? <Badge>已保存密鑰</Badge> : null}
        {server.scopes.map((s) => (
          <Badge key={s}>{s === "write" ? "可提變更" : "唯讀"}</Badge>
        ))}
      </div>
      {server.lastError ? <p className="text-2xs text-danger">{server.lastError}</p> : null}
      {server.lastTool && server.lastDurationMs != null ? (
        <p className="font-mono text-micro text-subtle">
          上次 {server.lastTool} · {server.lastDurationMs}ms
        </p>
      ) : null}

      <div className="flex flex-wrap gap-1">
        {connected ? (
          <Mini testId="mcp-disconnect" disabled={busy} onClick={() => void useMcp.getState().disconnect(server.id)}>
            斷線
          </Mini>
        ) : (
          <Mini testId="mcp-connect" disabled={busy || !server.enabled} onClick={() => void useMcp.getState().connect(server.id)}>
            {busy ? "連線中…" : "連線"}
          </Mini>
        )}
        <Mini testId="mcp-toggle" onClick={() => void useMcp.getState().setEnabled(server.id, !server.enabled)}>
          {server.enabled ? "停用" : "啟用"}
        </Mini>
        {!server.builtin ? (
          <Mini testId="mcp-remove" onClick={() => void useMcp.getState().remove(server.id)}>
            <Trash2 className="size-3.5" />
            刪除
          </Mini>
        ) : null}
      </div>

      <div>
        <p className="mb-1.5 text-2xs font-medium tracking-wider text-subtle uppercase">工具</p>
        {connected && server.tools.length ? (
          <ul className="flex flex-col gap-1">
            {server.tools.map((t) => (
              <ToolRow key={t.name} serverId={server.id} tool={t} disabled={busy} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{connected ? "這台伺服器沒有工具。" : "連線後才會列出工具。"}</p>
        )}
      </div>

      <div>
        <p className="mb-1.5 text-2xs font-medium tracking-wider text-subtle uppercase">資源</p>
        {connected && server.resources.length ? (
          <ul className="flex flex-col gap-1">
            {server.resources.map((r) => (
              <li key={r.uri} className="flex items-center gap-1">
                <span className="min-w-0 flex-1 truncate text-xs">{r.name}</span>
                <Mini testId={`mcp-read-${r.uri}`} disabled={busy} onClick={() => void useMcp.getState().readResource(server.id, r.uri)}>
                  讀取
                </Mini>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted">{connected ? "沒有資源。" : "連線後才會列出資源。"}</p>
        )}
      </div>
    </div>
  );
}

function ToolRow({ serverId, tool, disabled }: { serverId: string; tool: McpPublicTool; disabled: boolean }) {
  return (
    <li className="rounded-md border border-hairline px-2 py-2">
      <div className="flex items-start gap-2">
        <div className="min-w-0 flex-1">
          <p className="text-xs font-medium">{tool.title}</p>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted">{tool.description}</p>
          <div className="mt-1 flex flex-wrap gap-1">
            <Badge>{tool.readOnly ? "讀取" : "可能修改"}</Badge>
            {tool.destructive ? <Badge tone="danger">破壞性</Badge> : null}
          </div>
        </div>
        <Mini
          testId={`mcp-tool-${tool.name}`}
          disabled={disabled}
          onClick={() => void useMcp.getState().prepareCall(serverId, tool.name, tool.name === "propose_caption" ? { text: "青田市集 · 開放日" } : {})}
        >
          執行
        </Mini>
      </div>
    </li>
  );
}

function ConfirmCall() {
  const pending = useMcp((s) => s.pending);
  const busy = useMcp((s) => s.busy);
  if (!pending) return null;
  return (
    <div className="rounded-md border border-border bg-elevated p-3" data-testid="mcp-confirm">
      <p className="text-sm font-medium">即將呼叫「{pending.tool.title}」</p>
      <p className="mt-1 text-2xs leading-relaxed text-muted">{pending.warning}</p>
      {pending.reads.length ? (
        <p className="mt-2 text-xs">
          將讀取：<span className="text-muted">{pending.reads.join("、")}</span>
        </p>
      ) : null}
      {pending.writes.length ? (
        <p className="mt-1 flex items-start gap-1 text-xs">
          <ShieldAlert className="mt-0.5 size-3.5 shrink-0" />
          可能修改：{pending.writes.join("、")}。仍須你確認預覽才寫入。
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted">不會直接改稿。</p>
      )}
      <div className="mt-3 flex gap-1">
        <Button className="flex-1" data-testid="mcp-confirm-run" disabled={busy} onClick={() => void useMcp.getState().confirmCall()}>
          {busy ? "執行中…" : "確認執行"}
        </Button>
        <Button variant="outline" className="flex-1" data-testid="mcp-confirm-cancel" onClick={() => useMcp.getState().cancelCall()}>
          取消
        </Button>
      </div>
    </div>
  );
}

function AddServerForm() {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [url, setUrl] = useState("");
  const [token, setToken] = useState("");
  const busy = useMcp((s) => s.busy);
  if (!open) {
    return (
      <button
        type="button"
        data-testid="mcp-add-open"
        className="h-11 rounded-md border border-border text-sm hover:bg-elevated"
        onClick={() => setOpen(true)}
      >
        新增 MCP 伺服器
      </button>
    );
  }
  return (
    <form
      className="flex flex-col gap-2 rounded-md border border-hairline p-3"
      data-testid="mcp-add-form"
      onSubmit={(e) => {
        e.preventDefault();
        void useMcp.getState().addServer(name, url, token).then((ok) => {
          if (ok) {
            setOpen(false);
            setName("");
            setUrl("");
            setToken("");
          }
        });
      }}
    >
      <label className="text-2xs text-muted">
        名稱
        <Input className="mt-1" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} placeholder="品牌規範" />
      </label>
      <label className="text-2xs text-muted">
        HTTPS 網址
        <Input
          className="mt-1"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          required
          maxLength={2048}
          placeholder="https://…"
          data-testid="mcp-add-url"
        />
      </label>
      <label className="text-2xs text-muted">
        密鑰（選填，不會回到瀏覽器）
        <Input className="mt-1" type="password" autoComplete="off" value={token} onChange={(e) => setToken(e.target.value)} maxLength={512} />
      </label>
      <p className="text-micro leading-relaxed text-subtle">內網、本機、metadata 與檔案路徑會被拒絕。測試請用內建 Folio 設計參考。</p>
      <div className="flex gap-1">
        <Button type="submit" className="flex-1" disabled={busy || !name.trim() || !url.trim()}>
          加入允許清單
        </Button>
        <Button type="button" variant="outline" className="flex-1" onClick={() => setOpen(false)}>
          取消
        </Button>
      </div>
    </form>
  );
}

function Mini({
  children,
  onClick,
  disabled,
  testId,
}: {
  children: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <button
      type="button"
      data-testid={testId}
      disabled={disabled}
      onClick={onClick}
      className="inline-flex h-11 items-center justify-center gap-1 rounded-md bg-surface px-3 text-2xs font-medium text-fg hover:bg-elevated disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function Badge({ children, tone = "mute" }: { children: React.ReactNode; tone?: "mute" | "on" | "danger" }) {
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center rounded-sm px-1.5 font-mono text-micro tracking-wide",
        tone === "on" ? "bg-elevated text-fg" : tone === "danger" ? "bg-danger/15 text-danger" : "bg-surface text-subtle",
      )}
    >
      {children}
    </span>
  );
}

export function McpStatusChip() {
  const servers = useMcp((s) => s.servers);
  const live = servers.filter((s) => s.status === "connected" && s.enabled).length;
  if (!live) return null;
  return (
    <span className="font-mono uppercase tracking-wider" data-testid="status-mcp">
      MCP {live}
    </span>
  );
}

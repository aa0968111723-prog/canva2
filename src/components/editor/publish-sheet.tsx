import { useEffect, useState } from "react";
import { Check, Copy, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { collectBindings } from "@/lib/editor/svg";
import { useEditor } from "@/lib/editor/store";
import { toast } from "sonner";

export function PublishSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const doc = useEditor((s) => s.doc);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ id: string; origin: string; writeToken?: string } | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setDone(null);
    setCopied(null);
    setError(null);
    setName(doc?.name ?? "");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose, doc?.name]);

  if (!open || !doc) return null;

  const binds = collectBindings(doc);
  const origin = typeof window !== "undefined" ? window.location.origin : "";
  const mcpUrl = done ? `${done.origin}/mcp/${done.id}` : "";
  const embedUrl = done ? `${done.origin}/embed/${done.id}` : "";
  const iframe = done
    ? `<iframe src="${embedUrl}" title="${name}" style="border:0;width:100%;max-width:${doc.width}px;aspect-ratio:${doc.width}/${doc.height}"></iframe>`
    : "";

  const copy = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(key);
      toast.success("已複製");
    } catch {
      toast.error("無法複製");
    }
  };

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      const res = await useEditor.getState().publishNow(name.trim() || doc.name);
      if (!res.ok) {
        const message = res.error?.message ?? "發布失敗";
        setError(message);
        toast.error(message);
        return;
      }
      const id = typeof res.result?.id === "string" ? res.result.id : "";
      if (!id) {
        const message = "發布沒有回傳編號";
        setError(message);
        toast.error(message);
        return;
      }
      const writeToken = typeof res.result?.writeToken === "string" ? res.result.writeToken : undefined;
      setDone({ id, origin, writeToken });
    } catch (e) {
      const message = e instanceof Error ? e.message : "發布失敗";
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" className="absolute inset-0 bg-bg/70" aria-label="關閉" onClick={onClose} />
      <div
        role="dialog"
        aria-labelledby="publish-title"
        data-testid="publish-sheet"
        className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-border bg-surface sm:rounded-xl"
      >
        <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div>
            <p className="text-micro uppercase tracking-[0.18em] text-subtle">發布</p>
            <h2 id="publish-title" className="text-lg font-medium tracking-tight">
              MCP 與內嵌網站
            </h2>
          </div>
          <button type="button" onClick={onClose} className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg" aria-label="關閉">
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {!done ? (
            <>
              <label className="block">
                <span className="text-2xs font-medium uppercase tracking-wider text-subtle">名稱</span>
                <Input className="mt-1.5" value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <p className="mt-4 text-2xs font-medium uppercase tracking-wider text-subtle">文字參數</p>
              {binds.length ? (
                <ul className="mt-2 flex flex-col gap-1.5">
                  {binds.map((b) => (
                    <li key={b.key} className="flex items-baseline justify-between rounded-md bg-elevated px-3 py-2">
                      <span className="font-mono text-xs text-fg">{b.key}</span>
                      <span className="ml-3 truncate text-2xs text-muted">{b.sample}</span>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-sm text-muted">選取文字後在工具列填「參數」，Spark 就能替換這段字。</p>
              )}
              <p className="mt-4 text-sm leading-relaxed text-muted">
                發布後 MCP 網址公開唯讀。寫入（改稿、刪除、匯入網站）需要一次性的 capability token，請妥善保存。內嵌頁不含 token。請勿放私人資料。
              </p>
              {error ? (
                <p className="mt-3 rounded-md bg-danger/10 px-3 py-2 text-sm text-danger" data-testid="publish-error" role="alert">
                  {error}
                </p>
              ) : null}
            </>
          ) : (
            <div className="flex flex-col gap-4">
              <CopyRow label="MCP · 給 Spark（唯讀）" value={mcpUrl} copied={copied === "mcp"} onCopy={() => void copy("mcp", mcpUrl)} testid="publish-mcp-url" />
              {done.writeToken ? (
                <CopyRow
                  label="寫入 token · 只顯示一次"
                  value={done.writeToken}
                  copied={copied === "token"}
                  onCopy={() => void copy("token", done.writeToken!)}
                  testid="publish-write-token"
                />
              ) : null}
              <CopyRow label="內嵌網頁" value={embedUrl} copied={copied === "embed"} onCopy={() => void copy("embed", embedUrl)} testid="publish-embed-url" />
              <CopyRow label="iframe" value={iframe} copied={copied === "iframe"} onCopy={() => void copy("iframe", iframe)} testid="publish-iframe" />
              <p className="text-sm leading-relaxed text-muted">
                Spark：貼上 MCP 網址即可讀取。若要改稿，在 Authorization Bearer 帶入寫入 token。token 不會出現在內嵌頁或資料庫明文。
              </p>
            </div>
          )}
        </div>

        <footer className="flex gap-2 border-t border-hairline px-5 py-4">
          <Button variant="ghost" className="flex-1" onClick={onClose}>
            {done ? "完成" : "取消"}
          </Button>
          {!done ? (
            <Button data-testid="publish-run" className="flex-1" disabled={busy} onClick={() => void run()}>
              {busy ? "發布中…" : "發布"}
            </Button>
          ) : (
            <Button className="flex-1" onClick={() => window.open(embedUrl, "_blank", "noopener")}>
              預覽內嵌
            </Button>
          )}
        </footer>
      </div>
    </div>
  );
}

function CopyRow({
  label,
  value,
  copied,
  onCopy,
  testid,
}: {
  label: string;
  value: string;
  copied: boolean;
  onCopy: () => void;
  testid: string;
}) {
  return (
    <div>
      <p className="text-2xs font-medium uppercase tracking-wider text-subtle">{label}</p>
      <div className="mt-1.5 flex items-center gap-1 rounded-md border border-border bg-elevated pr-1">
        <p className="min-w-0 flex-1 truncate px-3 py-2 font-mono text-2xs text-fg" data-testid={testid}>
          {value}
        </p>
        <button type="button" onClick={onCopy} className="flex size-10 shrink-0 items-center justify-center rounded-md text-muted hover:text-fg" aria-label="複製">
          {copied ? <Check className="size-4" /> : <Copy className="size-4" />}
        </button>
      </div>
    </div>
  );
}

import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useEditor } from "@/lib/editor/store";
import { getBridgeHost, type BridgeChange } from "@/lib/site/bridge/index";
import { frameStateLabel } from "@/lib/site/frame";
import { SITE_MODE_META, SITE_VIEWPORTS, sourceOfArtboard, viewportSize } from "@/lib/site/source";
import type { ExternalSource, SiteMode } from "@/lib/documents/types";
import { cn } from "@/lib/utils";

export function SitePanel({ source }: { source: ExternalSource }) {
  const [notes, setNotes] = useState(source.notes);
  const meta = SITE_MODE_META[source.mode];

  const patch = (next: {
    mode?: SiteMode;
    viewport?: ExternalSource["viewport"];
    width?: number;
    height?: number;
    zoom?: number;
    interactive?: boolean;
    notes?: string;
  }) => {
    const result = useEditor.getState().updateWebsite(source.id, next);
    if (!result.ok) toast.error(result.error?.message ?? "無法更新來源");
  };

  return (
    <section className="flex flex-col gap-3" data-testid="site-panel" data-site-mode={source.mode}>
      <div>
        <p className="text-2xs font-medium uppercase tracking-wider text-subtle">外部網站</p>
        <p className="mt-1 text-sm font-medium">{source.name}</p>
        <p className="font-mono text-2xs text-muted">
          {source.origin && source.origin !== "local-upload"
            ? source.origin.replace(/^https?:\/\//, "")
            : source.url?.startsWith("/")
              ? "同來源測試站"
              : source.url
                ? source.url
                : "本機上傳"}
        </p>
      </div>
      <div className="flex flex-wrap gap-1">
        {(Object.keys(SITE_MODE_META) as SiteMode[]).map((m) => (
          <button
            key={m}
            type="button"
            title={SITE_MODE_META[m].hint}
            data-testid={`site-mode-${m}`}
            onClick={() => patch({ mode: m, interactive: m === "cooperative" })}
            className={cn("h-11 rounded-md px-3 text-2xs font-medium", source.mode === m ? "bg-elevated text-fg" : "bg-surface text-muted")}
          >
            {SITE_MODE_META[m].short}
          </button>
        ))}
      </div>
      <p className="text-sm leading-relaxed text-muted">{meta.hint}</p>
      {source.frameStatus && source.mode !== "snapshot" ? (
        <p className={cn("text-2xs leading-relaxed", source.frameStatus.state === "ok" ? "text-muted" : "text-danger")} data-testid="site-probe-status">
          {frameStateLabel(source.frameStatus.state)} · {source.frameStatus.reason}
        </p>
      ) : null}
      {source.frameStatus && source.mode !== "snapshot" && source.frameStatus.state !== "ok" ? (
        <Button
          variant="outline"
          className="h-11"
          data-testid="site-panel-fallback-snapshot"
          onClick={() => patch({ mode: "snapshot", interactive: false })}
        >
          改用 Snapshot 上傳截圖
        </Button>
      ) : null}
      {source.mode === "cooperative" ? (
        <p className="text-2xs text-muted" data-testid="site-coop-status">
          {source.coopStatus === "connected"
            ? `已握手 · ${source.coopCapabilities?.length ?? 0} 項 capability`
            : source.coopStatus === "denied"
              ? "網站已安裝 SDK，但拒絕協作。"
              : source.coopStatus === "offline"
                ? "沒有收到握手。對方可能未安裝 SDK，或被 iframe 擋下。未安裝 SDK 時只能用 iframe 或 Snapshot，Folio 不會讀取跨來源 DOM。"
                : "等候 Design Embed Bridge 握手…"}
        </p>
      ) : null}

      <div>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">Viewport</span>
        <div className="flex flex-wrap gap-1">
          {SITE_VIEWPORTS.filter((v) => v.id !== "custom").map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                const s = viewportSize(v.id);
                patch({ viewport: v.id, width: s.width, height: s.height });
              }}
              className={cn("h-11 rounded-md px-3 text-2xs", source.viewport === v.id ? "bg-elevated text-fg" : "bg-surface text-muted")}
            >
              {v.label}
            </button>
          ))}
        </div>
        <p className="mt-1 font-mono text-2xs text-muted" data-testid="site-measure-panel">
          {Math.round(source.width)} × {Math.round(source.height)} px · {Math.round(source.zoom * 100)}%
        </p>
      </div>

      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">縮放 {Math.round(source.zoom * 100)}%</span>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={source.zoom}
          className="folio-slider w-full"
          onChange={(e) => patch({ zoom: Number(e.target.value) })}
        />
      </label>

      {source.mode === "snapshot" ? (
        <p className="text-2xs leading-relaxed text-muted">
          在畫布上標註、框選與測量。填色工具會從截圖取色，不會假裝去截 iframe。
        </p>
      ) : null}
      {(source.palette ?? []).length ? (
        <div>
          <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">配色</span>
          <div className="flex flex-wrap gap-1" data-testid="site-palette">
            {(source.palette ?? []).map((c) => (
              <button
                key={c}
                type="button"
                title={c}
                aria-label={`套用 ${c}`}
                className="flex h-11 items-center gap-1.5 rounded-md bg-elevated px-2 font-mono text-2xs"
                onClick={() => {
                  const st = useEditor.getState();
                  st.setFill({ kind: "solid", color: c, opacity: 1 });
                  if (st.selectedIds.length) {
                    const r = st.dispatch({ op: "updateColor", ids: st.selectedIds, target: "fill", color: c }, "canvas");
                    if (!r.ok) toast.error(r.error?.message ?? "無法套用顏色");
                  }
                }}
              >
                <span className="size-4 rounded-xs border border-border" style={{ background: c }} />
                {c}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {source.mode !== "snapshot" ? (
        <label className="flex h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={source.interactive}
            onChange={(e) => patch({ interactive: e.target.checked })}
            className="size-4"
          />
          允許 iframe 互動
        </label>
      ) : (
        <SnapshotReplace source={source} />
      )}

      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">備註</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          onBlur={() => {
            if (notes !== source.notes) patch({ notes });
          }}
          rows={2}
          className="w-full rounded-md border border-border bg-elevated px-3 py-2 text-sm outline-none focus:border-accent"
        />
      </label>

      {source.mode === "cooperative" && source.coopStatus === "connected" ? <CoopBits source={source} /> : null}

      {source.url ? (
        <a
          className="flex h-11 items-center justify-center rounded-md bg-elevated text-xs font-medium"
          href={`/preview-site?url=${encodeURIComponent(source.url)}&name=${encodeURIComponent(source.name)}&mode=${source.mode}&viewport=${source.viewport}`}
          target="_blank"
          rel="noreferrer"
          data-testid="open-preview-site"
        >
          開啟 Live 檢視（非 /embed）
        </a>
      ) : null}
    </section>
  );
}

function SnapshotReplace({ source }: { source: ExternalSource }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-2xs font-medium uppercase tracking-wider text-subtle">更換截圖</span>
      <input
        type="file"
        accept="image/*"
        className="text-sm text-muted file:mr-3 file:h-11 file:rounded-md file:border-0 file:bg-elevated file:px-3 file:text-fg"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            const data = typeof reader.result === "string" ? reader.result : "";
            if (!data) return;
            const result = useEditor.getState().updateWebsite(source.id, { snapshotImage: data });
            if (!result.ok) toast.error(result.error?.message ?? "無法更新截圖");
            else toast.success("已更換截圖");
          };
          reader.readAsDataURL(file);
        }}
      />
    </label>
  );
}

function phaseLabel(phase: BridgeChange["phase"]) {
  if (phase === "preview") return "預覽";
  if (phase === "confirm") return "確認中";
  if (phase === "acknowledged") return "已套用";
  return "已拒絕";
}

function CoopBits({ source }: { source: ExternalSource }) {
  const selected = source.coopNodes?.find((n) => n.id === source.coopSelectedId);
  const [, bump] = useState(0);
  const host = getBridgeHost(source.id);
  const changes = host?.changes() ?? [];
  const pending = changes.filter((c) => c.phase === "preview" || c.phase === "confirm");
  const lastAck = [...changes].reverse().find((c) => c.phase === "acknowledged");

  const run = (fn: () => unknown, okMsg: string) => {
    const result = fn();
    if (result && typeof result === "object" && "ok" in result && (result as { ok: boolean }).ok === false) {
      toast.error((result as { message?: string }).message ?? "橋接失敗");
      return;
    }
    bump((n) => n + 1);
    toast.message(okMsg);
  };

  return (
    <div className="flex flex-col gap-2 border-t border-hairline pt-3" data-testid="bridge-panel">
      <p className="text-2xs font-medium uppercase tracking-wider text-subtle">Design Embed Bridge</p>
      {selected ? (
        <p className="text-sm">
          {selected.name}
          <span className="ml-2 font-mono text-2xs text-muted">
            {selected.role ?? "node"}
            {selected.width ? ` · ${selected.width}×${selected.height}` : ""}
          </span>
        </p>
      ) : (
        <p className="text-sm text-muted">在 iframe 內點選節點。Folio 只顯示對方 SDK 主動送來、且通過 handshake 的資料。</p>
      )}
      {source.coopCapabilities?.length ? (
        <p className="font-mono text-micro text-subtle" data-testid="bridge-caps">
          {source.coopCapabilities.join(" · ")}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-1">
        {(source.coopTokens ?? []).slice(0, 8).map((t) => (
          <span key={t.name} className="flex h-11 items-center gap-1 rounded-md bg-elevated px-2 font-mono text-2xs">
            {t.kind === "color" ? <span className="size-3 rounded-xs border border-border" style={{ background: t.value }} /> : null}
            {t.name}
          </span>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        {pending.length ? (
          pending.map((c) => (
            <div key={c.id} className="rounded-md bg-surface px-2 py-2" data-testid="bridge-change" data-phase={c.phase}>
              <p className="text-2xs">
                {phaseLabel(c.phase)} · {c.summary}
              </p>
              <div className="mt-1 flex flex-wrap gap-1">
                {c.phase === "preview" ? (
                  <Button
                    variant="outline"
                    className="h-11"
                    data-testid="bridge-confirm"
                    onClick={() =>
                      run(() => host?.confirm(c.id), "已送出確認，等待網站 acknowledged")
                    }
                  >
                    套用
                  </Button>
                ) : null}
                <Button variant="outline" className="h-11" onClick={() => run(() => host?.reject(c.id), "已拒絕")}>
                  拒絕
                </Button>
              </div>
            </div>
          ))
        ) : (
          <p className="text-2xs text-muted">沒有待確認的網站變更。</p>
        )}
      </div>
      <div className="flex flex-wrap gap-1">
        <Button
          variant="outline"
          data-testid="bridge-preview-text"
          onClick={() => {
            const nodeId = selected?.id ?? "hero";
            run(() => host?.preview("updateText", { nodeId, text: `${selected?.name ?? "青田市集"} · 預覽` }), "已送出文字預覽");
          }}
        >
          預覽改文字
        </Button>
        <Button
          variant="outline"
          data-testid="bridge-preview-token"
          onClick={() => {
            const token = (source.coopTokens ?? []).find((t) => t.kind === "color") ?? { name: "brand", value: "#1b3a2f" };
            run(() => host?.preview("updateToken", { name: token.name, value: token.value, kind: "color" }), "已送出 token 預覽");
          }}
        >
          預覽 token
        </Button>
        {(source.coopTokens ?? []).some((t) => t.kind === "color") ? (
          <Button
            variant="outline"
            onClick={() => {
              const colors = (source.coopTokens ?? []).filter((t) => t.kind === "color" || /^#/.test(t.value));
              for (const t of colors) {
                const r = useEditor.getState().dispatch(
                  {
                    op: "updateToken",
                    token: { id: `coop-${source.id.slice(0, 6)}-${t.name}`, name: `${source.name} / ${t.name}`, kind: "color", value: t.value },
                  },
                  "bridge",
                );
                if (!r.ok) {
                  toast.error(r.error?.message ?? "無法寫入 token");
                  return;
                }
              }
              toast.success("已寫入對方提供的色彩 token");
            }}
          >
            寫入色彩 token
          </Button>
        ) : null}
        <Button
          variant="outline"
          data-testid="bridge-snapshot"
          onClick={() => {
            host?.requestSnapshot();
            toast.message("已要求網站匯出 snapshot（由對方 SDK 產生，不是跨來源截圖）");
          }}
        >
          要求 Snapshot
        </Button>
        {lastAck ? (
          <Button
            variant="outline"
            data-testid="bridge-undo"
            onClick={() => {
              host?.undo(lastAck.id);
              useEditor.getState().undo();
              toast.message("已要求撤銷");
              bump((n) => n + 1);
            }}
          >
            撤銷
          </Button>
        ) : null}
        <Button
          variant="outline"
          data-testid="bridge-disconnect"
          onClick={() => {
            host?.disconnect("編輯器中斷");
            bump((n) => n + 1);
          }}
        >
          中斷連線
        </Button>
      </div>
    </div>
  );
}

export function SiteListHint() {
  const doc = useEditor((s) => s.doc);
  const abId = useEditor((s) => s.selectedArtboardId);
  const board = doc?.artboards?.find((a) => a.id === abId);
  const source = board && doc ? sourceOfArtboard(doc, board) : null;
  if (source) return <SitePanel key={source.id} source={source} />;
  const sources = doc?.sources ?? [];
  if (!sources.length) return null;
  return (
    <section className="flex flex-col gap-2">
      <p className="text-2xs font-medium uppercase tracking-wider text-subtle">文件中的網站來源</p>
      {sources.map((s) => (
        <p key={s.id} className="text-sm">
          {s.name}
          <span className="ml-2 font-mono text-2xs text-muted">{SITE_MODE_META[s.mode].short}</span>
        </p>
      ))}
    </section>
  );
}

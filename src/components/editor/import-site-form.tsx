import { useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { SiteMode, SiteViewport } from "@/lib/documents/types";
import { useEditor } from "@/lib/editor/store";
import { fetchWebsiteProbe } from "@/lib/publish/website";
import { frameStateLabel } from "@/lib/site/frame";
import { SITE_MODE_META, SITE_VIEWPORTS, viewportSize } from "@/lib/site/source";
import { mockSiteSnapshotDataUrl } from "@/lib/site/snapshot";
import { originOf, sanitizeSiteUrl } from "@/lib/site/url";
import { cn } from "@/lib/utils";
import type { SiteProbe } from "@/lib/publish/website";

const MAX_SNAPSHOT = 2_500_000;

const MODES: SiteMode[] = ["live", "snapshot", "cooperative"];

function focusImportedBoard(artboardId?: string) {
  if (!artboardId) return;
  const host = document.querySelector("[data-canvas-host]");
  const r = host?.getBoundingClientRect();
  if (r) useEditor.getState().focusArtboard(artboardId, r.width, r.height);
}

export function ImportSiteForm({ onDone }: { onDone?: () => void }) {
  const [mode, setMode] = useState<SiteMode>("live");
  const [url, setUrl] = useState("");
  const [name, setName] = useState("");
  const [viewport, setViewport] = useState<SiteViewport>("phone");
  const [width, setWidth] = useState(390);
  const [height, setHeight] = useState(844);
  const [background, setBackground] = useState("#f3f1ec");
  const [zoom, setZoom] = useState(1);
  const [interactive, setInteractive] = useState(false);
  const [notes, setNotes] = useState("");
  const [snapshot, setSnapshot] = useState<string | null>(null);
  const [reconstruct, setReconstruct] = useState(false);
  const [probe, setProbe] = useState<SiteProbe | null>(null);
  const [probing, setProbing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const mockUrl = useMemo(() => (typeof window !== "undefined" ? `${window.location.origin}/mock-site` : "/mock-site"), []);
  const typedOrigin = url.trim() ? originOf(url.trim()) || originOf(mockUrl) : "";

  const runProbe = async (raw: string) => {
    const allowOrigin = window.location.origin;
    const clean = sanitizeSiteUrl(raw, { allowOrigin });
    if (!clean.ok) {
      setError(clean.message);
      setProbe(null);
      return;
    }
    setProbing(true);
    setError(null);
    try {
      const next = await fetchWebsiteProbe({ data: { url: clean.url.toString(), allowOrigin } });
      setProbe(next);
      if (!name) setName(next.title);
      if (next.stripped.length) toast.message(`已移除敏感參數：${next.stripped.join("、")}`);
    } catch (e) {
      setProbe(null);
      setError(e instanceof Error ? e.message : "無法探測網站");
    } finally {
      setProbing(false);
    }
  };

  const onFile = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("請上傳圖片（截圖、設計稿或匯出 PNG/JPG）");
      return;
    }
    if (file.size > MAX_SNAPSHOT) {
      setError("圖片太大（上限約 2.5 MB）");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const data = typeof reader.result === "string" ? reader.result : "";
      if (data.length > MAX_SNAPSHOT) {
        setError("圖片太大（上限約 2.5 MB）");
        return;
      }
      setSnapshot(data);
      setError(null);
    };
    reader.onerror = () => setError("讀取圖片失敗");
    reader.readAsDataURL(file);
  };

  const submitOne = async (opts: {
    mode: SiteMode;
    url: string;
    name?: string;
    snapshotImage?: string;
    interactive?: boolean;
    notes?: string;
    reconstruct?: boolean;
  }) => {
    const result = await useEditor.getState().importWebsite({
      url: opts.url,
      mode: opts.mode,
      name: opts.name ?? (name.trim() || undefined),
      viewport,
      width,
      height,
      background,
      zoom,
      interactive: opts.interactive ?? (opts.mode === "cooperative" ? true : interactive),
      notes: opts.notes ?? notes,
      snapshotImage: opts.snapshotImage,
      reconstruct: opts.reconstruct ?? (mode === "snapshot" ? reconstruct : false),
    });
    if (result.ok) {
      const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : undefined;
      focusImportedBoard(artboardId);
    }
    return result;
  };

  return (
    <form
      className="flex flex-col gap-4"
      data-testid="import-site-form"
      onSubmit={async (e) => {
        e.preventDefault();
        if (mode === "snapshot" && !snapshot) {
          setError("Snapshot 需要你上傳截圖或設計稿。Folio 不會去截跨來源 iframe。");
          return;
        }
        if (mode !== "snapshot" && !url.trim()) {
          setError("請輸入網站網址");
          return;
        }
        setBusy(true);
        setError(null);
        try {
          const result = await submitOne({
            mode,
            url: url.trim() || mockUrl,
            snapshotImage: snapshot ?? undefined,
          });
          if (!result.ok) {
            setError(result.error?.message ?? "匯入失敗");
            toast.error(result.error?.message ?? "匯入失敗");
            return;
          }
          toast.success(result.label);
          onDone?.();
        } finally {
          setBusy(false);
        }
      }}
    >
      <div className="grid grid-cols-3 gap-1 rounded-md bg-elevated p-1">
        {MODES.map((m) => (
          <button
            key={m}
            type="button"
            data-testid={`import-mode-${m}`}
            onClick={() => {
              setMode(m);
              setInteractive(m === "cooperative");
              setError(null);
            }}
            className={cn("h-11 rounded-sm text-2xs font-medium", mode === m ? "bg-surface text-fg" : "text-muted")}
          >
            {SITE_MODE_META[m].short}
          </button>
        ))}
      </div>
      <p className="text-sm leading-relaxed text-muted">{SITE_MODE_META[mode].hint}</p>

      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">網址</span>
        <Input
          value={url}
          placeholder={mockUrl}
          onChange={(e) => setUrl(e.target.value)}
          onBlur={() => {
            if (url.trim()) void runProbe(url.trim());
          }}
          data-testid="import-site-url"
          id="import-site-url"
          autoCapitalize="off"
          autoCorrect="off"
          aria-label="網站網址"
        />
      </label>
      {typedOrigin ? <p className="font-mono text-2xs text-muted">來源網域 {typedOrigin}</p> : null}
      <div className="flex flex-wrap gap-1">
        <button
          type="button"
          className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
          onClick={() => {
            setUrl(mockUrl);
            void runProbe(mockUrl);
          }}
        >
          測試站（允許嵌入）
        </button>
        <button
          type="button"
          className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
          onClick={() => {
            const next = `${mockUrl}?embed=deny`;
            setUrl(next);
            void runProbe(next);
          }}
        >
          測試站（拒絕嵌入）
        </button>
        <button
          type="button"
          className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
          onClick={() => {
            const next = `${mockUrl}?csp=none`;
            setUrl(next);
            void runProbe(next);
          }}
        >
          測試站（CSP 拒絕）
        </button>
        <button
          type="button"
          className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
          onClick={() => {
            const next = `${mockUrl}?coop=off`;
            setUrl(next);
            setMode("cooperative");
            void runProbe(next);
          }}
        >
          測試站（拒絕協作）
        </button>
        <button
          type="button"
          className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
          onClick={() => {
            const next = `${mockUrl}?offline=1`;
            setUrl(next);
            void runProbe(next);
          }}
        >
          測試站（離線）
        </button>
      </div>

      {probing ? <p className="text-sm text-muted">探測標頭與標題中…</p> : null}
      {probe ? (
        <div className="rounded-md border border-border bg-elevated px-3 py-2 text-sm" data-testid="import-site-probe">
          <p className="font-medium">{probe.title}</p>
          <p className="mt-0.5 font-mono text-2xs text-muted">{probe.origin}</p>
          <p className={cn("mt-1 text-2xs", probe.frame.state === "ok" ? "text-muted" : "text-danger")}>
            {frameStateLabel(probe.frame.state)} · {probe.frame.reason}
          </p>
        </div>
      ) : null}

      {mode === "snapshot" ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-2xs font-medium uppercase tracking-wider text-subtle">截圖 / 設計稿</span>
          <input
            type="file"
            accept="image/*"
            data-testid="import-site-snapshot"
            className="text-sm text-muted file:mr-3 file:h-11 file:rounded-md file:border-0 file:bg-elevated file:px-3 file:text-sm file:text-fg"
            onChange={(e) => onFile(e.target.files?.[0] ?? null)}
          />
          <button
            type="button"
            data-testid="import-site-mock-snapshot"
            className="h-11 rounded-md bg-elevated px-3 text-2xs text-muted"
            onClick={() => {
              setSnapshot(mockSiteSnapshotDataUrl(width, height));
              if (!url.trim()) setUrl(mockUrl);
              if (!name) setName("青田市集（截圖）");
              setError(null);
            }}
          >
            使用測試截圖（青田市集）
          </button>
          {snapshot ? <p className="text-2xs text-muted">已附上圖片，會放到畫板像素層供標註。</p> : null}
          <label className="flex h-11 items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={reconstruct}
              onChange={(e) => setReconstruct(e.target.checked)}
              className="size-4"
              data-testid="import-site-reconstruct"
            />
            同時放上可編輯色票與標題（不是讀 iframe DOM）
          </label>
        </label>
      ) : null}

      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">網站名稱</span>
        <Input value={name} placeholder="探測後自動帶入" onChange={(e) => setName(e.target.value)} data-testid="import-site-name" />
      </label>

      <div>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">裝置尺寸</span>
        <div className="grid grid-cols-2 gap-1 rounded-md bg-elevated p-1 sm:grid-cols-4">
          {SITE_VIEWPORTS.map((v) => (
            <button
              key={v.id}
              type="button"
              onClick={() => {
                setViewport(v.id);
                if (v.id !== "custom") {
                  const s = viewportSize(v.id);
                  setWidth(s.width);
                  setHeight(s.height);
                }
              }}
              className={cn("h-11 rounded-sm text-2xs font-medium", viewport === v.id ? "bg-surface text-fg" : "text-muted")}
            >
              {v.label}
            </button>
          ))}
        </div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label>
          <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">寬</span>
          <Input
            type="number"
            min={8}
            value={width}
            onChange={(e) => {
              setViewport("custom");
              setWidth(Number(e.target.value) || 8);
            }}
          />
        </label>
        <label>
          <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">高</span>
          <Input
            type="number"
            min={8}
            value={height}
            onChange={(e) => {
              setViewport("custom");
              setHeight(Number(e.target.value) || 8);
            }}
          />
        </label>
      </div>
      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">背景</span>
        <Input value={background} onChange={(e) => setBackground(e.target.value)} />
      </label>
      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">縮放 {Math.round(zoom * 100)}%</span>
        <input
          type="range"
          min={0.5}
          max={2}
          step={0.05}
          value={zoom}
          className="folio-slider w-full"
          onChange={(e) => setZoom(Number(e.target.value))}
        />
      </label>
      {mode !== "snapshot" ? (
        <label className="flex h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={interactive}
            onChange={(e) => setInteractive(e.target.checked)}
            className="size-4"
          />
          允許在 iframe 內互動（關閉時可在畫布上標註）
        </label>
      ) : null}
      <label>
        <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">備註</span>
        <textarea
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          rows={2}
          className="w-full rounded-md border border-border bg-elevated px-3 py-2 text-sm text-fg outline-none focus:border-accent"
          placeholder="給協作者看的說明，不會寫進網址"
        />
      </label>
      {error ? (
        <p className="text-sm text-danger" data-testid="import-site-error">
          {error}
        </p>
      ) : null}
      <Button type="submit" data-testid="import-site-run" className="h-12 w-full" disabled={busy || probing}>
        {busy ? "匯入中…" : `以 ${SITE_MODE_META[mode].short} 匯入`}
      </Button>
      <Button
        type="button"
        variant="outline"
        data-testid="import-all-mock-modes"
        className="h-12 w-full"
        disabled={busy || probing}
        onClick={async () => {
          setBusy(true);
          setError(null);
          try {
            const live = await submitOne({
              mode: "live",
              url: mockUrl,
              name: "青田 · Live",
              notes: "Live iframe 實測。跨來源無法讀 DOM。",
            });
            const snap = await submitOne({
              mode: "snapshot",
              url: mockUrl,
              name: "青田 · Snapshot",
              snapshotImage: mockSiteSnapshotDataUrl(390, 844),
              notes: "上傳的測試截圖，供標註與配色。",
            });
            const coop = await submitOne({
              mode: "cooperative",
              url: mockUrl,
              name: "青田 · Cooperative",
              interactive: true,
              notes: "已安裝 Folio SDK，可交換節點與 token。",
            });
            const failed = [live, snap, coop].filter((r) => !r.ok);
            if (failed.length) {
              setError(failed[0]?.error?.message ?? "部分模式匯入失敗");
              toast.error("部分模式匯入失敗");
              return;
            }
            toast.success("已匯入 Live、Snapshot、Cooperative 三塊畫板");
            onDone?.();
          } finally {
            setBusy(false);
          }
        }}
      >
        一次匯入三種模式（青田測試站）
      </Button>
    </form>
  );
}
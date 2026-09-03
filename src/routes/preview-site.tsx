import { useMemo, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { SITE_MODE_META, SITE_VIEWPORTS } from "@/lib/site/source";
import { sanitizeSiteUrl } from "@/lib/site/url";
import type { SiteMode, SiteViewport } from "@/lib/documents/types";

type Search = {
  url?: string;
  name?: string;
  mode?: SiteMode;
  viewport?: SiteViewport;
};

export const Route = createFileRoute("/preview-site")({
  ssr: false,
  validateSearch: (s: Record<string, unknown>): Search => ({
    url: typeof s.url === "string" ? s.url : undefined,
    name: typeof s.name === "string" ? s.name : undefined,
    mode: s.mode === "live" || s.mode === "cooperative" || s.mode === "snapshot" ? s.mode : "live",
    viewport: s.viewport === "desktop" || s.viewport === "tablet" || s.viewport === "phone" || s.viewport === "custom" ? s.viewport : "phone",
  }),
  component: PreviewSitePage,
});

function PreviewSitePage() {
  const search = Route.useSearch();
  const allowOrigin = typeof window !== "undefined" ? window.location.origin : undefined;
  const checked = useMemo(() => (search.url ? sanitizeSiteUrl(search.url, { allowOrigin }) : null), [search.url, allowOrigin]);
  const size = SITE_VIEWPORTS.find((v) => v.id === (search.viewport ?? "phone")) ?? SITE_VIEWPORTS[0]!;
  const mode = search.mode ?? "live";
  const meta = SITE_MODE_META[mode];
  const [key, setKey] = useState(0);

  return (
    <main className="flex min-h-dvh flex-col bg-bg text-fg" data-testid="preview-site">
      <header className="flex flex-wrap items-center gap-3 border-b border-hairline bg-surface px-4 py-3">
        <Link to="/" className="text-sm text-muted hover:text-fg">
          文件櫃
        </Link>
        <span className="text-subtle">/</span>
        <p className="text-sm font-medium">{search.name || "外部網站"}</p>
        <span
          className="rounded-sm border border-border px-2 py-0.5 font-mono text-micro uppercase tracking-wider text-muted"
          data-testid="preview-site-mode"
        >
          {meta.short}
        </span>
        <p className="hidden text-2xs text-muted sm:block">{meta.hint}</p>
        <button
          type="button"
          className="ml-auto h-11 rounded-md bg-elevated px-3 text-xs font-medium"
          onClick={() => setKey((n) => n + 1)}
        >
          重新整理
        </button>
      </header>
      <div className="flex min-h-0 flex-1 items-start justify-center overflow-auto bg-paste p-4">
        {!search.url ? (
          <p className="max-w-sm text-sm text-muted">這是外部網站的 Live 檢視，不是已發布設計的內嵌頁。請從編輯器匯入網站後再開啟。</p>
        ) : !checked || !checked.ok ? (
          <p className="max-w-sm text-sm text-danger">{checked && !checked.ok ? checked.message : "網址無效"}</p>
        ) : mode === "snapshot" ? (
          <p className="max-w-sm text-sm text-muted">Snapshot 模式沒有 Live iframe。請回到畫布看你上傳的截圖與標註。</p>
        ) : (
          <div
            className="overflow-hidden rounded-md bg-paper shadow-lg"
            style={{ width: Math.min(size.width, 1280), height: Math.min(size.height, 900), maxWidth: "100%" }}
          >
            <iframe
              key={key}
              title={search.name || "外部網站"}
              src={checked.url.toString()}
              className="size-full border-0"
              sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
              referrerPolicy="no-referrer"
              data-testid="preview-site-frame"
            />
          </div>
        )}
      </div>
      <p className="border-t border-hairline px-4 py-2 font-mono text-micro text-subtle">
        此頁是外部網站預覽（/preview-site），與已發布設計輸出 /embed/$id 分開。
      </p>
    </main>
  );
}

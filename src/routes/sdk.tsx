import { useMemo } from "react";
import { createFileRoute } from "@tanstack/react-router";
import { FolioEditor } from "@/lib/site/sdk/react";
import { FOLIO_SDK_CHANNEL, FOLIO_SDK_PROTOCOL, FOLIO_SDK_VERSION } from "@/lib/site/sdk/version";
import { SDK_ERROR_CODES, SDK_ERROR_LABEL } from "@/lib/site/sdk/errors";

export const Route = createFileRoute("/sdk")({
  ssr: false,
  component: SdkDocsPage,
});

function SdkDocsPage() {
  const origin = useMemo(() => (typeof window !== "undefined" ? window.location.origin : ""), []);

  return (
    <main className="min-h-dvh bg-bg text-fg">
      <header className="border-b border-hairline bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap items-end justify-between gap-4 px-5 py-8">
          <div>
            <p className="text-micro font-medium uppercase tracking-[0.28em] text-subtle">Folio Design SDK {FOLIO_SDK_VERSION}</p>
            <h1 className="mt-1 text-3xl font-medium tracking-tight">把編輯器接到自架網站</h1>
            <p className="mt-2 max-w-xl text-sm leading-relaxed text-muted">
              零依賴 script 或薄型 React wrapper。協定是 <code className="font-mono text-fg">{FOLIO_SDK_CHANNEL}</code>
              ，版本 {FOLIO_SDK_PROTOCOL}。不會把寫入 token 放進 URL，也不會讀取跨來源 iframe 的 DOM。
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href="/mock-host"
              className="inline-flex h-11 items-center rounded-md border border-border px-4 text-sm text-fg hover:bg-elevated"
            >
              看嵌入示範
            </a>
            <a
              href="/mock-site"
              className="inline-flex h-11 items-center rounded-md border border-border px-4 text-sm text-fg hover:bg-elevated"
            >
              看 Cooperative 示範
            </a>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-5xl gap-10 px-5 py-10 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <article className="min-w-0 space-y-10 text-sm leading-relaxed">
          <section>
            <h2 className="text-lg font-medium">兩種接法</h2>
            <ol className="mt-3 list-decimal space-y-2 pl-5 text-muted">
              <li>
                <span className="text-fg">嵌入編輯器。</span> 自架網站 iframe Folio <code className="font-mono">/studio/:id</code>
                ，用 <code className="font-mono">FolioDesign.embed()</code> 選取、預覽、確認。
              </li>
              <li>
                <span className="text-fg">被編輯器控制。</span> 把網站匯入 Folio 的 Cooperative 模式，頁面載入{" "}
                <code className="font-mono">/folio-sdk.js</code> 並 <code className="font-mono">init()</code> 標出可設計節點。
              </li>
            </ol>
            <p className="mt-3 text-muted">
              Vue、Svelte 或其他框架直接載入 script，不必另裝套件。已發布稿輸出仍是{" "}
              <code className="font-mono">/embed/:id</code>，SDK 不會改它。
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium">版本策略</h2>
            <ul className="mt-3 space-y-2 text-muted">
              <li>SDK semver {FOLIO_SDK_VERSION}：新增可選欄位走 minor，破壞性變更走 major。</li>
              <li>Wire protocol 目前為整數 {FOLIO_SDK_PROTOCOL}。未知版本回 <code className="font-mono">version_mismatch</code>，不套用變更。</li>
              <li>能力用 handshake 協商。沒有授與的 capability 會被拒絕。</li>
              <li>Grok 預覽通道 <code className="font-mono">grok-preview-bridge</code> 一律忽略。</li>
              <li>目標 origin 必須是明確的 http(s)，正式訊息禁止 <code className="font-mono">postMessage("*")</code>。</li>
            </ul>
          </section>

          <section>
            <h2 className="text-lg font-medium">API</h2>
            <div className="mt-3 overflow-x-auto">
              <table className="w-full min-w-[32rem] border-collapse text-left text-2xs">
                <thead>
                  <tr className="border-b border-hairline text-muted">
                    <th className="py-2 pr-3 font-medium">方法</th>
                    <th className="py-2 font-medium">用途</th>
                  </tr>
                </thead>
                <tbody className="font-mono text-fg">
                  {[
                    ["init / allow", "Cooperative：允許握手、origin、capabilities"],
                    ["embed", "初始化、editorUrl、documentId、viewport、readOnly"],
                    ["status / granted / on", "連線狀態與已授與能力"],
                    ["select / getNode / getNodes", "選取與讀取節點"],
                    ["getTokens / updateToken", "讀取或預覽 token"],
                    ["previewPatch / confirmPatch", "預覽 / 確認 patch"],
                    ["exportSnapshot", "匯出目前畫面"],
                    ["reconnect / disconnect / destroy", "斷線重連或關閉"],
                  ].map(([m, d]) => (
                    <tr key={m} className="border-b border-hairline/80">
                      <td className="py-2 pr-3 align-top">{m}</td>
                      <td className="py-2 font-sans text-muted">{d}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section>
            <h2 className="text-lg font-medium">原生 JavaScript</h2>
            <pre className="mt-3 max-w-full overflow-x-auto rounded-lg bg-elevated p-4 font-mono text-2xs text-fg">
{`<script src="${origin || ""}/folio-sdk.js"></script>
<script>
  const session = FolioDesign.embed({
    editorUrl: ${JSON.stringify(origin || "https://folio.example")},
    documentId: "demo",
    container: document.getElementById("studio"),
    allowOrigins: [location.origin],
    viewport: "phone",
    readOnly: true,
    onStatus: (s, detail) => console.log(s, detail),
  });
</script>`}
            </pre>
            <p className="mt-3 text-muted">Cooperative 網站（被 Folio 框起來）這樣標節點：</p>
            <pre className="mt-3 max-w-full overflow-x-auto rounded-lg bg-elevated p-4 font-mono text-2xs text-fg">
{`<h1 data-folio-node="title" data-folio-role="text">青田市集</h1>
<button data-folio-node="cta" data-folio-role="button">報名</button>
<img data-folio-node="poster" data-folio-role="image" alt="">
<div data-folio-token="brand" data-folio-kind="color" data-folio-value="#1b3a2f"></div>
<script src="/folio-sdk.js"></script>
<script>
  FolioDesign.init({
    allowOrigins: [location.ancestorOrigins?.[0] || location.origin],
    nodes: FolioDesign.scan().nodes,
    tokens: FolioDesign.scan().tokens,
    onPreview: (change) => { /* 畫草稿 */ return { status: "preview" }; },
    onConfirm: (change) => { /* 提交 */ return { status: "acknowledged" }; },
  });
</script>`}
            </pre>
          </section>

          <section>
            <h2 className="text-lg font-medium">React</h2>
            <pre className="mt-3 max-w-full overflow-x-auto rounded-lg bg-elevated p-4 font-mono text-2xs text-fg">
{`import { FolioEditor, useFolioGuest } from "@/lib/site/sdk";

<FolioEditor
  editorUrl={window.location.origin}
  documentId="demo"
  readOnly
  viewport="phone"
/>

function Site() {
  useFolioGuest({
    allowOrigins: [window.location.origin],
    nodes: [{ id: "hero", name: "頂欄", role: "header" }],
    onPreview: () => ({ status: "preview" }),
    onConfirm: () => ({ status: "acknowledged" }),
  });
  return <h1 data-folio-node="hero">青田</h1>;
}`}
            </pre>
            <p className="mt-3 text-muted">
              Vue / Svelte 用同一份 <code className="font-mono">/folio-sdk.js</code>
              ，在 <code className="font-mono">onMounted</code> 呼叫 <code className="font-mono">embed()</code> 或{" "}
              <code className="font-mono">init()</code>，並在卸載時 <code className="font-mono">destroy()</code>。
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium">寫入權限</h2>
            <p className="mt-3 text-muted">
              前端不要放資料庫密鑰。唯讀是預設。若要寫入，由你的後端把發布時一次性顯示的{" "}
              <code className="font-mono">folio_write_…</code> 換成短效、限定文件與 scope 的{" "}
              <code className="font-mono">folio_cap_…</code>，經 postMessage 在握手後交給編輯器，
              <span className="text-fg">永遠不要放進 iframe src 或 query</span>。示範稿可向{" "}
              <code className="font-mono">/api/sdk/capability?documentId=demo</code> 取公開的{" "}
              <code className="font-mono">folio_cap_demo_preview</code>，只在記憶體預覽，不會寫入發布庫。
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium">CSP / frame-ancestors</h2>
            <pre className="mt-3 max-w-full overflow-x-auto rounded-lg bg-elevated p-4 font-mono text-2xs text-fg">
{`# 自架網站允許被 Folio 框（Cooperative）
Content-Security-Policy: frame-ancestors 'self' https://your-folio.example;

# Folio 允許被合作網站框（embed /studio）
Content-Security-Policy: frame-ancestors 'self' https://partner.example;

# 拒絕嵌入
Content-Security-Policy: frame-ancestors 'none';
X-Frame-Options: DENY;`}
            </pre>
            <p className="mt-3 text-muted">
              跨來源 iframe 失敗時 SDK 只會報 timeout / iframe_failed，因為瀏覽器不允許讀對方 DOM。
            </p>
          </section>

          <section>
            <h2 className="text-lg font-medium">錯誤</h2>
            <p className="mt-3 text-muted">
              iframe 載入失敗、網站拒絕嵌入、origin 不符、版本不符、權限不足、patch 被拒、使用者關閉編輯器，都會變成明確的{" "}
              <code className="font-mono">status</code> 與 <code className="font-mono">error</code>，而不是假成功。
            </p>
            <ul className="mt-3 space-y-1 text-muted">
              {SDK_ERROR_CODES.map((code) => (
                <li key={code}>
                  <code className="font-mono text-fg">{code}</code>
                  <span> · {SDK_ERROR_LABEL[code]}</span>
                </li>
              ))}
            </ul>
          </section>
        </article>

        <aside className="space-y-4">
          <div>
            <p className="mb-2 text-2xs font-medium uppercase tracking-wider text-subtle">即時嵌入</p>
            {origin ? (
              <FolioEditor
                editorUrl={origin}
                documentId="demo"
                allowOrigins={[origin]}
                readOnly
                viewport="phone"
                className="min-h-[640px]"
              />
            ) : null}
          </div>
          <p className="text-2xs leading-relaxed text-muted">
            右側是 <code className="font-mono">/studio/demo</code>，不是 <code className="font-mono">/embed/:id</code>{" "}
            發布稿。
          </p>
        </aside>
      </div>
    </main>
  );
}

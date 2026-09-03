# Folio｜專精設計編輯器

Folio 是一份可發布、可內嵌、可給代理操作的設計工作台。畫布、快捷鍵、外部網站橋接、MCP server 與 MCP 客戶端都走同一套 typed command layer，沒有第二份文件模型。

## 完成的功能

- 手機優先的編輯器工作台：工具列、畫布、屬性檢查器、底部狀態列；手機改用底部工具列與 Command Sheet。
- 設計系統：顏色／字體／字級／間距／圓角／陰影 token、文字樣式、元件與變體、layout constraints、設計檢查（對比、字級、溢出、對齊、間距、安全區、解析度、字體、品牌色）。
- 外部自架網站三種模式：Live iframe、Snapshot 截圖標註、Cooperative SDK 雙向橋接。不會假裝讀取跨來源 DOM。
- Design Embed Bridge（`folio-design-bridge` v1）：handshake、origin allowlist、capability 協商、zod envelope。與 Grok `grok-preview-bridge` 完全分離。
- 已發布文件的 MCP Server：JSON-RPC 2.0、tools／resources、dry-run 預設、capability token 才寫入。未發布文件不會出現在公開 `/mcp/$id`。
- 編輯器內 MCP 控制中心：連線外部 MCP、預覽後才套用、執行紀錄。密鑰只留在伺服器；SSRF 拒絕內網、本機、metadata、檔案與帳密。
- 發布與內嵌：`/embed/$id` 仍是已發布 SVG 輸出頁，參數綁定不變。

## 尚未支援的限制

- 沒有獨立的點陣「圖片物件」型別；圖片以 pixel layer 或 Snapshot 截圖存在。
- 發布寫入 token（`folio_write_…`）不會過期，重新發布才會輪替。MCP session 30 分鐘後失效。示範 `folio_cap_demo_preview` 不可持久化，也不能用 `folio_cap_demo_*` 變體冒充。
- `apply_command` 不能用來發布新稿或套出寫入 token；發布請用 `publish_document` 並帶 token。
- 外部 MCP 連線存在單一 Node 行程記憶體，多實例部署不會共享。未開帳號時，同一行程內的 MCP 連線是共用的。
- 跨來源網站未安裝 SDK 時，只能 Live iframe 或 Snapshot，無法讀 DOM。
- 公開 MCP CORS 接受任意 http(s) Origin（給 MCP client 用）；沒有 credentials。
- 本產品預設不開帳號系統；文件存在這台裝置的 IndexedDB。發布稿寫入共用資料庫。
- MCP 匯出只有 SVG，PNG／JPG 在編輯器匯出。

## MCP

### 已發布文件（Folio 當 server）

- Endpoint：`POST /mcp/$id`（Streamable HTTP / JSON-RPC 2.0）
- 未發布：`404`，訊息為「未發布」，不含內部路徑。
- 寫入：`Authorization: Bearer folio_write_…` 或工具參數 `capabilityToken`。預設 `dryRun: true`。刪除／套用／發布需要 `confirm: true`。

唯讀工具：`get_document_summary`、`list_artboards`、`get_artboard`、`get_layer_tree`、`get_selection`、`select_objects`、`audit_document`、`list_commands`、`inspect_document`、`get_website_status`、`export_artboard`、`preview_changes`，以及每張畫板的 `render_*`。

寫入工具：`create_object`、`update_object`、`delete_object`、`move_objects`、`align_objects`、`upsert_token`、`apply_token`、`import_website`、`create_version`、`apply_changes`、`apply_command`、`publish_document`。

Resources：`folio://pub/{id}/document|artboards|layers|tokens|sources|versions`。

### 編輯器當 client

內建 mock：`/mock-mcp`（Folio 設計參考）。外部 HTTPS endpoint 需加入允許清單。工具結果必須通過 command 驗證才會變成畫布預覽。

## 外部網站

| 模式 | 行為 |
|---|---|
| Live | iframe 顯示，viewport／縮放／重新整理。XFO／CSP／逾時／離線會說明原因。 |
| Snapshot | 上傳截圖後在畫布標註，不截跨來源畫面。 |
| Cooperative | 對方安裝 SDK 並 handshake 後，才能選節點、改文字／token，預覽→確認。 |

SDK：`/folio-sdk.js`、`/sdk`、React `FolioEditor` / `useFolioGuest`。Mock 站：`/mock-site`。Mock 宿主：`/mock-host`。

## 健康檢查

- `GET /api/health` — 行程存活
- `GET /api/ready` — 可服務
- `GET /api/selftest` — 指令層、SSRF、橋接隔離、長文字／超大圖、iframe 阻擋

啟動流程：`startup.sh` 探測根路徑後才背景啟動 `npm run dev`。不要改 `public/__grok/`、`server/`、`PreviewHostBridge`。

## 環境變數

| 變數 | 用途 |
|---|---|
| `DATABASE_URL` | 發布稿 Postgres；未設定時用本機 PGLite |
| `VITE_AUTH_ENABLED` | 平台注入。Folio 本身不要求登入 |
| `XAI_API_KEY` | 僅 server，本產品未直接呼叫 xAI |

不要把寫入 token、MCP 密鑰或資料庫 URL 放進 client bundle。

## 測試結果

實際跑過（2026-09-03）：

| 閘門 | 結果 |
|---|---|
| `npm run typecheck` | 通過 |
| `npm run lint` | 0 error，7 warning（既有 hook / fast-refresh） |
| `npm run test` | **203** pass / 0 fail |
| `npm run build` | 通過（無 `DATABASE_URL` 時 migrate 略過，PGLite 自行套用） |
| Playwright `scripts/golden-path.mjs` | **ok: true** |

Playwright 覆蓋：健康檢查／selftest 11 項、iframe `X-Frame-Options: DENY`、mock-site 離線 **503**、示範 capability `persist:false`、錯誤 Origin **403**、新文件、多畫板、矩形／文字工具、鍵盤全選與微移、發布並取得 `/embed/$id`、一次匯入 Live／Snapshot／Cooperative、Live 嵌入被拒有說明、MCP SSRF 拒絕 metadata、撤銷與重做、SVG／PNG 匯出、平板 768、手機 390 無橫向溢出、重新整理、瀏覽器返回、內嵌 SVG、未授權 MCP 寫入拒絕、`apply_command` 發布不會漏 write token。

Golden Path（指令層單元測試已跑通）：新文件 → 多畫板 → 文字／形狀／元件／Snapshot 圖片層 → 對齊與 token → store 撤銷與重做 → Live → Snapshot 標註 → Cooperative 握手並套用文字與顏色 → 版本 checkpoint → MCP 讀取與 capability token 預覽／確認 → 禁止未授權發布 → 發布 → SVG 匯出。圖片沒有獨立物件型別，以 pixel layer 或 Snapshot 截圖存在。

`/api/ready` 會檢查 `publishes.write_token_hash` 與 `checkpoints` 欄位；缺欄位回 **503**，避免發布假成功。

## 已知風險與下一步

- 網站匯入的 SSRF 檢查已對齊 MCP（小數 IPv4、metadata、IPv6 ULA）。公開 hostname（如 fd.io）不會被誤擋。DNS rebinding（公網域名解析到內網）仍無法在純 hostname 檢查中完全消除；正式環境請放在可限制 egress 的網路。
- MCP 寫入 token 出現在發布成功畫面一次，之後只存 hash。請複製後自行保管。
- Studio `/studio/$id` 的寫入需 handshake 帶入 token；`?readonly=0` 不再單獨授權套用。
- 下一步可做：寫入 token 期限與輪替、MCP 連線持久化與租戶隔離、原生圖片物件、多實例 session 共享。

---

## Design Editor SDK

Self-hosted sites can **embed the editor** or **be designed in Cooperative mode**. The wire protocol is still `folio-design-bridge` v1 — never `grok-preview-bridge`. Handshake, origin allowlist, and capability negotiation are required before any mutation. `window.postMessage("*")` is not used.

| | Embed editor | Cooperative guest |
|---|---|---|
| Who iframes whom | Your site iframes Folio `/studio/:id` | Folio iframes your site |
| Script | `FolioDesign.embed({ editorUrl, documentId, container })` | `FolioDesign.init({ allowOrigins, nodes, tokens })` |
| React | `<FolioEditor editorUrl documentId />` | `useFolioGuest({ ... })` |
| Vue / Svelte | same `/folio-sdk.js` — no extra package | same `init()` |
| Write | Short-lived `folio_write_…` / `folio_cap_…` via postMessage, never in the URL | Preview then confirm through the command layer |

Zero-dep: `/folio-sdk.js` (also `FolioDesign.allow` for older snippets). Types: `src/lib/site/sdk` and `/folio-sdk.d.ts`. Docs page: `/sdk`. Mock host: `/mock-host`. Mock guest: `/mock-site`. Published SVG output `/embed/:id` is unchanged.

Versioning: SDK semver `1.0.0` tracks the JS API; protocol integer `1` tracks the envelope. Unknown protocol versions are rejected. Additive capabilities are negotiated. Demo write uses public `folio_cap_demo_preview` from `/api/sdk/capability?documentId=demo` — it never persists.

CSP: Cooperative sites should set `frame-ancestors` to the Folio origin. Partners embedding `/studio/:id` should be listed on Folio's `frame-ancestors`. A site that sets `X-Frame-Options: DENY` cannot be framed — the SDK reports that as a handshake timeout, because it will not read a cross-origin iframe DOM.

Vanilla guest:

```html
<script src="/folio-sdk.js"></script>
<script>
  FolioDesign.init({
    allowOrigins: [location.ancestorOrigins?.[0] || location.origin],
    capabilities: ["metadata","nodes","selection","updateText","updateToken","preview","apply","undo"],
    metadata: { title: document.title, themeColor: "#1b3a2f" },
    nodes: FolioDesign.scan().nodes,
    tokens: FolioDesign.scan().tokens,
    onPreview: (change) => { /* paint draft */ return { status: "preview" }; },
    onConfirm: (change) => { /* commit */ return { status: "acknowledged" }; },
    onUndo: () => ({ status: "acknowledged" }),
  });
</script>
```

Mark nodes with `data-folio-node`, `data-folio-role` (`text` / `button` / `image`), and tokens with `data-folio-token` + `data-folio-value`.

Vanilla embed:

```html
<div id="studio"></div>
<script src="/folio-sdk.js"></script>
<script>
  const session = FolioDesign.embed({
    editorUrl: location.origin,
    documentId: "demo",
    container: document.getElementById("studio"),
    allowOrigins: [location.origin],
    viewport: "phone",
    readOnly: true,
  });
  session.select("title");
</script>
```

React:

```tsx
import { FolioEditor, useFolioGuest } from "@/lib/site/sdk";

<FolioEditor editorUrl={origin} documentId="demo" readOnly viewport="phone" />

useFolioGuest({
  allowOrigins: [origin],
  onPreview: () => ({ status: "preview" }),
  onConfirm: () => ({ status: "acknowledged" }),
});
```

Without the SDK the editor can only use Live iframe or Snapshot — it will not read a cross-origin DOM.

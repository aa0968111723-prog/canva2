import { createFileRoute } from "@tanstack/react-router";

function mockHtml(search: URLSearchParams) {
  const embed = search.get("embed") || search.get("frame") || "allow";
  const coop = search.get("coop") ?? "on";
  const denied = embed === "deny";
  const cspNone = search.get("csp") === "none";
  const allowQ = search.get("allow");
  const title = denied ? "青田市集（拒絕嵌入）" : cspNone ? "青田市集（CSP 拒絕）" : "青田市集";
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <meta name="theme-color" content="#1b3a2f" />
  <meta name="description" content="青田工作室的場次看板與內部工具。這是 Folio 用來實測 Design Embed Bridge 的自架網站。" />
  <title>${title}</title>
  <style>
    :root { --ink:#17241e; --paper:#f4efe6; --mute:#6a746e; --line:#d9d2c6; --brand:#1b3a2f; --accent:#c4a574; --pad:16px; --gap:16px; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--paper); color: var(--ink); font-family: "Iwanami", "Songti TC", "Source Han Serif TC", serif; }
    body { min-height: 100dvh; }
    header { background: var(--brand); color: #f4efe6; padding: 28px 24px 24px; }
    header p { margin: 0 0 8px; letter-spacing: 0.28em; font-size: 11px; font-family: ui-sans-serif, system-ui, sans-serif; text-transform: uppercase; opacity: 0.8; }
    h1 { margin: 0; font-size: 32px; font-weight: 600; letter-spacing: -0.03em; }
    .sub { margin-top: 8px; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 13px; opacity: 0.82; }
    main { padding: 24px; display: grid; gap: var(--gap); }
    .card { border: 1px solid var(--line); background: #fffdf8; padding: var(--pad); border-radius: 4px; }
    .poster { height: 140px; border-radius: 4px; background: linear-gradient(160deg, #1b3a2f 0 40%, transparent 40%), linear-gradient(25deg, #c4a574, #efe4d2); position: relative; }
    .poster span { position: absolute; left: 14px; bottom: 10px; color: #f4efe6; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; }
    .card h2 { margin: 0 0 8px; font-size: 18px; }
    .card p, li { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 13px; line-height: 1.55; color: var(--mute); }
    ul { margin: 0; padding-left: 18px; }
    .tokens { display: flex; gap: 8px; flex-wrap: wrap; }
    .swatch { width: 44px; height: 44px; border-radius: 4px; border: 1px solid var(--line); }
    .row { display: flex; justify-content: space-between; gap: 12px; align-items: baseline; }
    .k { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--mute); }
    button.node, button.act { appearance: none; border: 1px solid var(--line); background: transparent; min-height: 44px; padding: 8px 12px; text-align: left; font: inherit; color: inherit; cursor: pointer; }
    button.node { width: 100%; }
    button.act { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 13px; }
    button.node:focus-visible, button.act:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
    button.node:hover, button.act:hover { background: #efe8db; }
    button.node[aria-pressed="true"] { border-color: var(--brand); background: #efe8db; }
    footer { padding: 16px 24px 28px; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; color: var(--mute); }
    .flag { display: inline-block; border: 1px solid currentColor; padding: 2px 8px; font-size: 11px; letter-spacing: 0.08em; }
    .preview-flag { display: none; margin-top: 8px; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; color: var(--brand); }
    body[data-phase="preview"] .preview-flag { display: block; }
    .actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
    #cta { display: inline-flex; align-items: center; justify-content: center; min-height: 48px; min-width: 220px; background: var(--brand); color: #f4efe6; border: 0; padding: 0 20px; font-family: ui-sans-serif, system-ui, sans-serif; }
  </style>
</head>
<body>
  <header data-folio-node="hero" data-folio-name="頂欄" id="hero">
    <p>Self-hosted · Design Embed Bridge</p>
    <h1 id="hero-title">青田市集</h1>
    <div class="sub" id="hero-sub">場次看板 · 9 月開放日 · 這不是 Folio 發布頁，是被匯入的自架網站。</div>
  </header>
  <main>
    <section class="card" data-folio-node="status" data-folio-name="狀態卡" id="status">
      <div class="row">
        <h2>目前模式</h2>
        <span class="flag">${denied ? "EMBED DENY" : cspNone ? "CSP NONE" : "EMBED ALLOW"} · COOP ${coop === "off" ? "OFF" : "ON"}</span>
      </div>
      <p id="status-copy">Live iframe 是否成功，取決於這頁的 X-Frame-Options / CSP。Design Embed Bridge 只有在握手、origin allowlist 與 capability 協商後才會交換節點與 token。</p>
      <p class="preview-flag" id="phase-flag" data-testid="mock-phase">預覽中：變更尚未套用。</p>
      <p class="k" id="bridge-state" data-testid="mock-bridge-state">等候握手</p>
    </section>
    <section class="card" data-folio-node="poster" data-folio-name="主視覺" data-folio-role="image" id="poster">
      <h2>主視覺</h2>
      <div class="poster" role="img" aria-label="市集主視覺" data-testid="mock-poster"><span>開放日主視覺</span></div>
    </section>
    <section class="card" data-folio-node="schedule" data-folio-name="場次" id="schedule">
      <h2>今日場次</h2>
      <ul id="schedule-list">
        <li>14:00 海報檢視</li>
        <li>16:30 品牌色對稿</li>
        <li>19:00 閉幕短講</li>
      </ul>
    </section>
    <section class="card" data-folio-node="tokens" data-folio-name="設計 token" id="tokens">
      <h2>公開 token</h2>
      <div class="tokens">
        <div class="swatch" id="swatch-brand" style="background:#1b3a2f" title="brand"></div>
        <div class="swatch" id="swatch-accent" style="background:#c4a574" title="accent"></div>
        <div class="swatch" id="swatch-paper" style="background:#f4efe6" title="paper"></div>
        <div class="swatch" id="swatch-ink" style="background:#17241e" title="ink"></div>
      </div>
    </section>
    <section class="card">
      <p class="k">可協作節點</p>
      <div style="display:grid;gap:8px;margin-top:8px">
        <button type="button" class="node" data-id="hero" data-name="頂欄" data-role="header" data-testid="mock-node-hero">頂欄 · header</button>
        <button type="button" class="node" data-id="schedule" data-name="場次" data-role="list" data-testid="mock-node-schedule">場次 · list</button>
        <button type="button" class="node" data-id="poster" data-name="主視覺" data-role="image" data-testid="mock-node-poster">主視覺 · image</button>
        <button type="button" class="node" data-id="cta" data-name="報名按鈕" data-role="button" data-testid="mock-node-cta">報名按鈕 · button</button>
      </div>
      <div class="actions">
        <button type="button" class="act" id="cta" data-folio-node="cta" data-folio-name="報名按鈕" data-testid="mock-cta">報名開放日</button>
      </div>
    </section>
    <section class="card">
      <p class="k">橋接測試</p>
      <div class="actions">
        <button type="button" class="act" id="btn-error" data-testid="mock-report-error">回報錯誤</button>
        <button type="button" class="act" id="btn-disconnect" data-testid="mock-disconnect">中斷連線</button>
        <button type="button" class="act" id="btn-reconnect" data-testid="mock-reconnect">重新握手</button>
        <button type="button" class="act" id="btn-site-preview" data-testid="mock-site-preview">由網站預覽改色</button>
      </div>
    </section>
  </main>
  <footer>Folio 測試用自架網站 · /mock-site?embed=deny 拒絕嵌入 · ?coop=off 拒絕握手 · ?allow=none 拒絕來源。</footer>
  <script src="/folio-sdk.js"></script>
  <script>
    (function () {
      var coopOff = ${JSON.stringify(coop === "off")};
      var allowParam = ${JSON.stringify(allowQ)};
      var nodes = [
        { id: "hero", name: "頂欄", role: "header", width: 390, height: 160, bindKey: "hero", text: "青田市集" },
        { id: "poster", name: "主視覺", role: "image", width: 350, height: 140, bindKey: "poster" },
        { id: "schedule", name: "場次", role: "list", width: 350, height: 150, bindKey: "schedule" },
        { id: "cta", name: "報名按鈕", role: "button", width: 220, height: 48, bindKey: "cta", text: "報名開放日" }
      ];
      var tokens = [
        { name: "brand", kind: "color", value: "#1b3a2f" },
        { name: "accent", kind: "color", value: "#c4a574" },
        { name: "paper", kind: "color", value: "#f4efe6" },
        { name: "ink", kind: "color", value: "#17241e" },
        { name: "radius", kind: "radius", value: "4px" },
        { name: "pad", kind: "spacing", value: "16px" }
      ];
      var committed = { title: "青田市集", cta: "報名開放日", brand: "#1b3a2f", pad: 16, width: 220, height: 48 };
      var draft = Object.assign({}, committed);
      var stateEl = document.getElementById("bridge-state");
      var phaseFlag = document.getElementById("phase-flag");

      function parentOrigin() {
        if (location.ancestorOrigins && location.ancestorOrigins.length) return location.ancestorOrigins[0];
        try { if (document.referrer) return new URL(document.referrer).origin; } catch (e) {}
        return location.origin;
      }
      function allowlist() {
        if (allowParam === "none") return [];
        if (allowParam) return allowParam.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
        return [parentOrigin()];
      }
      function setState(text) { if (stateEl) stateEl.textContent = text; }
      function paint() {
        document.getElementById("hero-title").textContent = draft.title;
        document.getElementById("cta").textContent = draft.cta;
        document.documentElement.style.setProperty("--brand", draft.brand);
        document.getElementById("swatch-brand").style.background = draft.brand;
        document.documentElement.style.setProperty("--pad", draft.pad + "px");
        var cta = document.getElementById("cta");
        cta.style.minWidth = draft.width + "px";
        cta.style.minHeight = draft.height + "px";
      }
      function applyPatch(patch, capability) {
        if (capability === "updateText") {
          if (patch.nodeId === "hero") draft.title = patch.text;
          if (patch.nodeId === "cta") draft.cta = patch.text;
        } else if (capability === "updateColor") {
          draft.brand = patch.color;
        } else if (capability === "updateToken") {
          if (patch.name === "brand") draft.brand = patch.value;
          if (patch.name === "pad") draft.pad = parseInt(patch.value, 10) || draft.pad;
        } else if (capability === "updateSize") {
          if (patch.width) draft.width = patch.width;
          if (patch.height) draft.height = patch.height;
        } else if (capability === "updateSpacing") {
          if (patch.padding != null) draft.pad = patch.padding;
        }
        paint();
      }
      function snapshot() {
        var c = document.createElement("canvas");
        c.width = 390; c.height = 220;
        var ctx = c.getContext("2d");
        ctx.fillStyle = "#f4efe6"; ctx.fillRect(0, 0, 390, 220);
        ctx.fillStyle = draft.brand; ctx.fillRect(0, 0, 390, 80);
        ctx.fillStyle = "#f4efe6"; ctx.font = "20px serif";
        ctx.fillText(draft.title, 16, 48);
        ctx.fillStyle = "#17241e"; ctx.font = "13px sans-serif";
        ctx.fillText("snapshot from site SDK", 16, 140);
        return { image: c.toDataURL("image/png"), width: 390, height: 220 };
      }
      if (!window.FolioDesign) {
        setState("沒有 SDK");
        return;
      }
      if (coopOff) {
        window.FolioDesign.allow({ allowOrigins: allowlist() });
        window.FolioDesign.deny("此頁以 coop=off 開啟，拒絕協作");
        setState("已拒絕協作");
        return;
      }
      var allowOrigins = allowlist();
      if (!allowOrigins.length) {
        window.FolioDesign.allow({ allowOrigins: [] });
        window.FolioDesign.deny("allowlist 為空，拒絕握手");
        setState("來源不在 allowlist");
        return;
      }
      window.FolioDesign.allow({
        allowOrigins: allowOrigins,
        capabilities: [
          "metadata","nodes","selection","updateText","updateColor","updateToken",
          "updateSize","updateSpacing","exportSnapshot","status","preview","apply",
          "undo","error","disconnect"
        ],
        metadata: { title: "青田市集", description: "場次看板", themeColor: "#1b3a2f", url: location.href, width: 390, height: 844 },
        nodes: nodes,
        tokens: tokens,
        getMetadata: function () { return { title: draft.title, description: "場次看板", themeColor: draft.brand, url: location.href, width: 390, height: 844 }; },
        getNodes: function () { return nodes; },
        getTokens: function () {
          return tokens.map(function (t) { return t.name === "brand" ? Object.assign({}, t, { value: committed.brand }) : t; });
        },
        onPreview: function (change) {
          applyPatch(change.patch, change.capability);
          document.body.setAttribute("data-phase", "preview");
          phaseFlag.textContent = "預覽中：" + (change.summary || change.capability);
          setState("預覽變更");
          return { status: "preview" };
        },
        onConfirm: function (change) {
          applyPatch(change.patch, change.capability);
          committed = Object.assign({}, draft);
          document.body.setAttribute("data-phase", "acknowledged");
          setState("已套用");
          return { status: "acknowledged" };
        },
        onUndo: function () {
          draft = Object.assign({}, committed);
          paint();
          document.body.setAttribute("data-phase", "");
          setState("已撤銷");
          return { status: "acknowledged" };
        },
        onSelect: function (nodeId) {
          document.querySelectorAll("button.node").forEach(function (btn) {
            btn.setAttribute("aria-pressed", btn.getAttribute("data-id") === nodeId ? "true" : "false");
          });
        },
        onSnapshot: snapshot
      });
      setState("已允許 · 等候編輯器 hello");
      window.addEventListener("message", function (ev) {
        if (!ev.data || ev.data.channel !== "folio-design-bridge") return;
        if (ev.data.type === "helloAck" || ev.data.type === "hello") return;
        if (ev.data.type === "hello") setState("握手中");
      });
      document.querySelectorAll("button.node").forEach(function (btn) {
        btn.addEventListener("click", function () {
          var id = btn.getAttribute("data-id");
          window.FolioDesign.select({
            id: id,
            name: btn.getAttribute("data-name"),
            role: btn.getAttribute("data-role"),
            width: id === "cta" ? draft.width : 350,
            height: id === "cta" ? draft.height : 160
          });
          document.querySelectorAll("button.node").forEach(function (b) {
            b.setAttribute("aria-pressed", b === btn ? "true" : "false");
          });
        });
      });
      document.getElementById("btn-error").addEventListener("click", function () {
        window.FolioDesign.reportError("site_error", "場次資料暫時無法讀取");
        setState("已回報錯誤");
      });
      document.getElementById("btn-disconnect").addEventListener("click", function () {
        window.FolioDesign.disconnect("使用者中斷");
        setState("已中斷");
      });
      document.getElementById("btn-reconnect").addEventListener("click", function () {
        location.reload();
      });
      document.getElementById("btn-site-preview").addEventListener("click", function () {
        window.FolioDesign.previewChange("updateToken", { name: "brand", value: "#5c3d2e", kind: "color" });
        draft.brand = "#5c3d2e";
        paint();
        document.body.setAttribute("data-phase", "preview");
        setState("網站發起預覽");
      });
    })();
  </script>
</body>
</html>`;
}

async function serve({ request }: { request: Request }) {
  const url = new URL(request.url);
  if (url.searchParams.get("offline") === "1") {
    return new Response("offline", { status: 503, headers: { "Cache-Control": "no-store" } });
  }
  const embed = url.searchParams.get("embed") || url.searchParams.get("frame") || "allow";
  const headers: Record<string, string> = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "no-store",
  };
  if (embed === "deny") headers["X-Frame-Options"] = "DENY";
  else if (embed === "sameorigin") headers["X-Frame-Options"] = "SAMEORIGIN";
  if (url.searchParams.get("csp") === "none") headers["Content-Security-Policy"] = "frame-ancestors 'none'";
  return new Response(mockHtml(url.searchParams), { status: 200, headers });
}

export const Route = createFileRoute("/mock-site")({
  server: {
    handlers: {
      GET: serve,
    },
  },
});

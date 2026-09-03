import { createFileRoute } from "@tanstack/react-router";

function html() {
  return `<!doctype html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>青田官網 · 嵌入 Folio</title>
  <style>
    :root { --ink:#17241e; --paper:#f4efe6; --mute:#6a746e; --line:#d9d2c6; --brand:#1b3a2f; --accent:#c4a574; }
    * { box-sizing: border-box; }
    html, body { margin: 0; background: var(--paper); color: var(--ink); font-family: "Iwanami", "Songti TC", "Source Han Serif TC", serif; }
    body { min-height: 100dvh; }
    header { background: var(--brand); color: var(--paper); padding: 24px; }
    header p { margin: 0 0 8px; letter-spacing: 0.28em; font-size: 11px; font-family: ui-sans-serif, system-ui, sans-serif; text-transform: uppercase; opacity: 0.8; }
    h1 { margin: 0; font-size: 32px; font-weight: 600; }
    .layout { display: grid; gap: 0; }
    @media (min-width: 900px) { .layout { grid-template-columns: minmax(280px, 40%) 1fr; min-height: calc(100dvh - 96px); } }
    .site { padding: 24px; display: grid; gap: 16px; }
    .card { border: 1px solid var(--line); background: #fffdf8; padding: 16px; border-radius: 4px; cursor: pointer; }
    .card[aria-pressed="true"] { outline: 2px solid var(--brand); outline-offset: 2px; }
    .k { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 11px; letter-spacing: 0.14em; text-transform: uppercase; color: var(--mute); }
    p, li { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 13px; line-height: 1.55; color: var(--mute); }
    .poster { height: 160px; border-radius: 4px; background:
      linear-gradient(160deg, var(--brand) 0 42%, transparent 42%),
      linear-gradient(20deg, #c4a574 0 30%, #e6dccb 30%);
      position: relative; }
    .poster span { position: absolute; left: 16px; bottom: 12px; color: #f4efe6; font-size: 14px; }
    button { appearance: none; min-height: 44px; padding: 0 16px; border: 1px solid var(--line); background: #fffdf8; font: inherit; cursor: pointer; }
    button.primary { background: var(--brand); color: var(--paper); border: 0; min-width: 180px; }
    button:focus-visible { outline: 2px solid var(--brand); outline-offset: 2px; }
    .row { display: flex; flex-wrap: wrap; gap: 8px; }
    #studio { min-height: 640px; background: #0c0c0e; }
    .status { font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; color: var(--mute); }
    .swatch { width: 36px; height: 36px; border: 1px solid var(--line); }
    .preview-flag { display: none; font-family: ui-sans-serif, system-ui, sans-serif; font-size: 12px; color: var(--brand); }
    body[data-phase="preview"] .preview-flag { display: block; }
  </style>
</head>
<body>
  <header>
    <p>Self-hosted · FolioDesign.embed</p>
    <h1>青田官網</h1>
  </header>
  <div class="layout">
    <section class="site">
      <div class="card" id="node-title" data-folio-node="title" data-folio-name="標題" data-folio-role="text" data-folio-bind="title" data-testid="mock-host-title">
        <p class="k">文字區塊</p>
        <h2 id="title-copy" style="margin:8px 0 0;font-size:28px">青田市集</h2>
        <p class="preview-flag">預覽中，尚未確認</p>
      </div>
      <div class="card" id="node-poster" data-folio-node="poster" data-folio-name="主視覺" data-folio-role="image" data-testid="mock-host-poster">
        <p class="k">圖片區塊</p>
        <div class="poster" role="img" aria-label="市集主視覺"><span>主視覺</span></div>
      </div>
      <div class="card" id="node-cta" data-folio-node="cta" data-folio-name="報名按鈕" data-folio-role="button" data-testid="mock-host-cta-card">
        <p class="k">按鈕</p>
        <button type="button" class="primary" id="cta" data-folio-node="cta-btn" data-folio-role="button">報名開放日</button>
      </div>
      <div class="card" id="node-brand" data-folio-token="brand" data-folio-kind="color" data-folio-value="#1b3a2f" data-testid="mock-host-brand">
        <p class="k">品牌色</p>
        <div class="swatch" id="brand-swatch" style="background:#1b3a2f"></div>
      </div>
      <div class="card" style="cursor:default">
        <p class="k">SDK 控制</p>
        <p class="status" id="sdk-status" data-testid="mock-host-status">尚未連線</p>
        <p class="status" id="sdk-sel" data-testid="mock-host-selection">尚未選取</p>
        <div class="row" style="margin-top:8px">
          <button type="button" id="btn-select" data-testid="mock-host-select">選取標題</button>
          <button type="button" id="btn-text" data-testid="mock-host-text">預覽改文字</button>
          <button type="button" id="btn-size" data-testid="mock-host-size">預覽改尺寸</button>
          <button type="button" id="btn-token" data-testid="mock-host-token">預覽改品牌色</button>
          <button type="button" id="btn-confirm" data-testid="mock-host-confirm">確認變更</button>
          <button type="button" id="btn-snap" data-testid="mock-host-snap">匯出 snapshot</button>
          <button type="button" id="btn-reconnect" data-testid="mock-host-reconnect">重新連線</button>
          <button type="button" id="btn-close" data-testid="mock-host-close">關閉編輯器</button>
        </div>
      </div>
    </section>
    <div id="studio" data-testid="mock-host-studio"></div>
  </div>
  <script src="/folio-sdk.js"></script>
  <script>
    (function () {
      var statusEl = document.getElementById("sdk-status");
      var selEl = document.getElementById("sdk-sel");
      var lastChange = null;
      var draft = { title: "青田市集", cta: "報名開放日", brand: "#1b3a2f", width: 220, height: 48 };
      var committed = Object.assign({}, draft);
      function setStatus(t) { statusEl.textContent = t; }
      function paint() {
        document.getElementById("title-copy").textContent = draft.title;
        document.getElementById("cta").textContent = draft.cta;
        document.getElementById("cta").style.minWidth = draft.width + "px";
        document.getElementById("cta").style.minHeight = draft.height + "px";
        document.documentElement.style.setProperty("--brand", draft.brand);
        document.getElementById("brand-swatch").style.background = draft.brand;
        document.getElementById("node-brand").setAttribute("data-folio-value", draft.brand);
      }
      function applyPatch(change) {
        if (!change || !change.patch) return;
        var p = change.patch;
        var cap = change.capability;
        if (cap === "updateText") {
          if (p.nodeId === "title") draft.title = p.text;
          if (p.nodeId === "cta") draft.cta = p.text;
        } else if (cap === "updateToken") {
          if (p.name === "品牌綠" || p.name === "brand") draft.brand = p.value;
        } else if (cap === "updateColor") {
          draft.brand = p.color || draft.brand;
        } else if (cap === "updateSize") {
          if (p.width) draft.width = p.width;
          if (p.height) draft.height = p.height;
        }
        paint();
      }
      function highlight(id) {
        ["title","poster","cta","brand"].forEach(function (key) {
          var el = document.getElementById("node-" + (key === "cta" ? "cta" : key));
          if (el) el.setAttribute("aria-pressed", id === key || id === key + "-btn" ? "true" : "false");
        });
        selEl.textContent = id ? ("選取 " + id) : "尚未選取";
      }
      if (!window.FolioDesign || typeof window.FolioDesign.embed !== "function") {
        setStatus("SDK 缺少 embed()");
        return;
      }
      function start(token) {
        var session = window.FolioDesign.embed({
          editorUrl: location.origin,
          documentId: "demo",
          container: document.getElementById("studio"),
          allowOrigins: [location.origin],
          viewport: "phone",
          readOnly: false,
          capabilityToken: token,
          capabilities: ["metadata","nodes","selection","updateText","updateToken","updateSize","preview","apply","undo","exportSnapshot","status"],
          onStatus: function (s, detail) { setStatus((s || "") + (detail ? " · " + detail : "")); },
          onError: function (err) { setStatus((err && err.code ? err.code + " · " : "") + ((err && err.message) || "錯誤")); },
          onReady: function (info) {
            setStatus("ready · " + ((info.nodes && info.nodes.length) || 0) + " 個節點");
          },
          onSelect: function (node) {
            highlight(node && node.id);
            selEl.textContent = node ? node.name + " · " + (node.role || "") : "尚未選取";
          },
          onChange: function (change) {
            lastChange = change;
            applyPatch(change);
            if (change && change.phase === "preview") document.body.setAttribute("data-phase", "preview");
            if (change && change.phase === "acknowledged") {
              committed = Object.assign({}, draft);
              document.body.setAttribute("data-phase", "acknowledged");
            }
          },
          onClose: function () { setStatus("編輯器已關閉"); }
        });
        document.getElementById("btn-select").onclick = function () { session.select("title"); highlight("title"); };
        document.getElementById("btn-text").onclick = function () {
          lastChange = session.previewPatch("updateText", { nodeId: "title", text: "九月開放日" });
          applyPatch(lastChange);
          document.body.setAttribute("data-phase", "preview");
        };
        document.getElementById("btn-size").onclick = function () {
          lastChange = session.previewPatch("updateSize", { nodeId: "cta", width: 260, height: 52 });
          applyPatch(lastChange);
          document.body.setAttribute("data-phase", "preview");
        };
        document.getElementById("btn-token").onclick = function () {
          lastChange = session.updateToken("品牌綠", "#5c3d2e", "color");
          applyPatch(lastChange);
          document.body.setAttribute("data-phase", "preview");
        };
        document.getElementById("btn-confirm").onclick = function () {
          if (lastChange && lastChange.id) {
            var done = session.confirmPatch(lastChange.id);
            if (done && done.phase) lastChange = done;
            committed = Object.assign({}, draft);
            document.body.setAttribute("data-phase", "acknowledged");
          }
        };
        document.getElementById("btn-snap").onclick = function () { session.exportSnapshot(); };
        document.getElementById("btn-reconnect").onclick = function () { session.reconnect(); };
        document.getElementById("btn-close").onclick = function () { session.destroy(); };
        ["title","poster","cta"].forEach(function (id) {
          document.getElementById("node-" + id).addEventListener("click", function () {
            session.select(id);
            highlight(id);
          });
        });
      }
      fetch("/api/sdk/capability?documentId=demo").then(function (r) { return r.json(); }).then(function (body) {
        start(body && body.grant && body.grant.token);
      }).catch(function () { start(undefined); });
    })();
  </script>
</body>
</html>`;
}

export const Route = createFileRoute("/mock-host")({
  server: {
    handlers: {
      GET: async () =>
        new Response(html(), {
          status: 200,
          headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" },
        }),
    },
  },
});

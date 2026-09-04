/* Folio Design Embed Bridge guest SDK.
   Channel: folio-design-bridge (never grok-preview-bridge).
   Handshake + origin allowlist + capability negotiation required before any mutation.
   Mutations report preview | confirm | acknowledged | rejected — never a bare "success". */
(function (root) {
  var SDK_VERSION = "1.0.0";
  var CHANNEL = "folio-design-bridge";
  var GROK_CHANNEL = "grok-preview-bridge";
  var VERSION = 1;
  var MAX_BYTES = 64 * 1024;
  var MAX_SNAPSHOT = 1500000;
  var CAPABILITIES = [
    "metadata", "nodes", "selection", "updateText", "updateColor", "updateToken",
    "updateSize", "updateSpacing", "exportSnapshot", "status", "preview", "apply",
    "undo", "error", "disconnect"
  ];
  var OPEN_TYPES = { hello: 1, helloAck: 1, denied: 1, error: 1, disconnect: 1 };

  var allowed = false;
  var handshake = false;
  var editorOrigin = null;
  var allowOrigins = [];
  var granted = [];
  var offered = CAPABILITIES.slice();
  var nodes = [];
  var tokens = [];
  var metadata = { title: (root.document && root.document.title) || "site" };
  var hooks = {};
  var changes = {};
  var editorWindow = null;
  var sessionStatus = "idle";
  var statusListeners = [];

  function setSessionStatus(next, detail) {
    sessionStatus = next;
    statusListeners.forEach(function (fn) {
      try { fn(next, detail); } catch { /* ignore */ }
    });
    if (typeof hooks.onStatus === "function") hooks.onStatus(next, detail);
  }

  function byteLen(data) {
    try {
      return JSON.stringify(data).length;
    } catch {
      return Infinity;
    }
  }

  function rid() {
    if (root.crypto && root.crypto.randomUUID) return root.crypto.randomUUID();
    return "id-" + Math.random().toString(36).slice(2) + Date.now().toString(36);
  }

  function isHttpOrigin(origin) {
    try {
      var u = new URL(origin);
      return (u.protocol === "http:" || u.protocol === "https:") && u.origin === origin;
    } catch {
      return false;
    }
  }

  function originOk(origin) {
    if (!isHttpOrigin(origin) || !allowOrigins.length) return false;
    for (var i = 0; i < allowOrigins.length; i++) if (allowOrigins[i] === origin) return true;
    return false;
  }

  function envelope(type, payload, capability, requestId) {
    return {
      channel: CHANNEL,
      version: VERSION,
      requestId: requestId || rid(),
      source: "site",
      origin: location.origin,
      timestamp: Date.now(),
      type: type,
      capability: capability,
      payload: payload == null ? {} : payload
    };
  }

  var postTarget = function () {
    return editorWindow || (root.parent && root.parent !== root ? root.parent : null);
  };

  function send(type, payload, capability, requestId) {
    var win = postTarget();
    var target = editorOrigin;
    if (!win || !target || target === "*") return;
    try {
      win.postMessage(envelope(type, payload, capability, requestId), target);
    } catch { /* ignore */ }
  }

  function negotiate(requested) {
    var out = [];
    var seen = {};
    (requested || []).forEach(function (cap) {
      if (offered.indexOf(cap) >= 0 && CAPABILITIES.indexOf(cap) >= 0 && !seen[cap]) {
        seen[cap] = 1;
        out.push(cap);
      }
    });
    return out;
  }

  function hexColor(v) {
    return typeof v === "string" && /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(v);
  }

  function validPatch(capability, patch) {
    if (!patch || typeof patch !== "object") return false;
    if (capability === "updateText") return typeof patch.nodeId === "string" && typeof patch.text === "string" && patch.text.length <= 4000;
    if (capability === "updateColor") return hexColor(patch.color) && (patch.nodeId || patch.token);
    if (capability === "updateToken") return typeof patch.name === "string" && typeof patch.value === "string";
    if (capability === "updateSize") return patch.width != null || patch.height != null;
    if (capability === "updateSpacing") return typeof patch.nodeId === "string" && (patch.padding != null || patch.margin != null || patch.gap != null);
    return false;
  }

  function parseIncoming(data, origin) {
    if (!data || typeof data !== "object") return { ok: false, code: "invalid_schema" };
    if (data.channel === GROK_CHANNEL) return { ok: false, code: "wrong_channel" };
    if (data.channel !== CHANNEL) return { ok: false, code: "wrong_channel" };
    var limit = data.capability === "exportSnapshot" ? MAX_SNAPSHOT : MAX_BYTES;
    if (byteLen(data) > limit) return { ok: false, code: "oversized" };
    if (data.version !== VERSION) return { ok: false, code: "wrong_version" };
    if (!data.type || typeof data.type !== "string") return { ok: false, code: "unknown_type" };
    if (!originOk(origin)) return { ok: false, code: "unknown_origin" };
    if (!handshake && !OPEN_TYPES[data.type]) return { ok: false, code: "no_handshake" };
    if (data.source !== "editor") return { ok: false, code: "invalid_schema" };
    return { ok: true, env: data };
  }

  function applyPreview(change) {
    if (typeof hooks.onPreview === "function") return hooks.onPreview(change) || { status: "preview" };
    return { status: "preview" };
  }
  function applyConfirm(change) {
    if (typeof hooks.onConfirm === "function") return hooks.onConfirm(change) || { status: "acknowledged" };
    return { status: "acknowledged" };
  }
  function applyUndo(change) {
    if (typeof hooks.onUndo === "function") return hooks.onUndo(change) || { status: "acknowledged" };
    return { status: "acknowledged" };
  }

  function handleChange(payload, kind) {
    if (!payload || !validPatch(payload.capability, payload.patch)) {
      send("rejected", Object.assign({}, payload, { phase: "rejected" }), "apply", payload && payload.changeId);
      return;
    }
    var change = changes[payload.changeId] || {
      id: payload.changeId,
      capability: payload.capability,
      phase: "preview",
      patch: payload.patch,
      summary: payload.summary || payload.capability,
      source: "editor"
    };
    var result;
    if (kind === "preview") result = applyPreview(change);
    else if (kind === "confirm") result = applyConfirm(change);
    else {
      applyUndo(change);
      result = { status: "rejected" };
    }
    change.phase = result.status === "rejected" ? "rejected" : result.status === "acknowledged" ? "acknowledged" : "preview";
    if (result.reason) change.error = result.reason;
    changes[change.id] = change;
    if (change.phase === "rejected") send("rejected", { changeId: change.id, capability: change.capability, phase: "rejected", patch: change.patch }, change.capability, change.id);
    else if (change.phase === "acknowledged") send("acknowledged", { changeId: change.id, capability: change.capability, phase: "acknowledged", patch: change.patch }, change.capability, change.id);
    else send("response", { ok: true, status: "preview", changeId: change.id }, "preview", change.id);
  }

  function onMessage(ev) {
    var parsed = parseIncoming(ev.data, ev.origin);
    if (!parsed.ok) {
      if (parsed.code === "wrong_channel" || parsed.code === "unknown_origin") return;
      if (handshake) send("error", { code: parsed.code, message: parsed.code }, "error");
      return;
    }
    var env = parsed.env;
    if (env.type === "hello") {
      var hello = env.payload || {};
      editorOrigin = ev.origin;
      if (!allowed) {
        send("denied", { reason: "網站尚未允許協作", code: "denied" });
        return;
      }
      if (hello.editorOrigin && hello.editorOrigin !== ev.origin) {
        send("denied", { reason: "來源不在 allowlist", code: "unknown_origin" });
        return;
      }
      granted = negotiate(hello.requested || offered);
      handshake = true;
      setSessionStatus("ready");
      var meta = typeof hooks.getMetadata === "function" ? hooks.getMetadata() : metadata;
      send("helloAck", {
        granted: granted,
        metadata: meta,
        nodes: typeof hooks.getNodes === "function" ? hooks.getNodes() : nodes,
        tokens: typeof hooks.getTokens === "function" ? hooks.getTokens() : tokens,
        size: { width: root.innerWidth || 0, height: root.innerHeight || 0 }
      });
      return;
    }
    if (env.type === "disconnect") {
      handshake = false;
      setSessionStatus("closed", "editor_closed");
      if (typeof hooks.onClose === "function") hooks.onClose("editor_closed");
      return;
    }
    if (env.type === "preview") { handleChange(env.payload, "preview"); return; }
    if (env.type === "confirm") { handleChange(env.payload, "confirm"); return; }
    if (env.type === "rejected") { handleChange(env.payload, "rejected"); return; }
    if (env.type === "request") {
      var cap = env.capability;
      if (handshake && granted.indexOf(cap) < 0 && cap) {
        send("error", { code: "capability_denied", message: "未授權 " + cap }, "error", env.requestId);
        return;
      }
      if (cap === "metadata") {
        send("response", { ok: true, metadata: typeof hooks.getMetadata === "function" ? hooks.getMetadata() : metadata }, "metadata", env.requestId);
      } else if (cap === "nodes") {
        send("response", { ok: true, nodes: typeof hooks.getNodes === "function" ? hooks.getNodes() : nodes }, "nodes", env.requestId);
      } else if (cap === "selection") {
        var nodeId = env.payload && env.payload.nodeId != null ? env.payload.nodeId : null;
        if (typeof hooks.onSelect === "function") hooks.onSelect(nodeId);
        send("response", { ok: true }, "selection", env.requestId);
      } else if (cap === "exportSnapshot") {
        var snap = typeof hooks.onSnapshot === "function" ? hooks.onSnapshot() : null;
        if (!snap) send("response", { ok: false, error: { code: "not_found", message: "網站無法匯出 snapshot" } }, "exportSnapshot", env.requestId);
        else send("response", { ok: true, snapshot: snap }, "exportSnapshot", env.requestId);
      } else if (cap === "undo") {
        var p = env.payload || {};
        var ch = changes[p.changeId];
        if (!ch) {
          send("response", { ok: false, error: { code: "not_found", message: "找不到變更" } }, "undo", env.requestId);
          return;
        }
        var undone = applyUndo(ch);
        send("response", { ok: undone.status !== "rejected", status: undone.status === "rejected" ? "rejected" : "acknowledged", changeId: ch.id }, "undo", env.requestId);
      }
    }
  }

  root.addEventListener("message", onMessage);

  function setAllowOrigins(list) {
    allowOrigins = [];
    (list || []).forEach(function (item) {
      try {
        var origin = new URL(item, location.href).origin;
        if (isHttpOrigin(origin) && allowOrigins.indexOf(origin) < 0) allowOrigins.push(origin);
      } catch { /* skip */ }
    });
  }

  var api = {
    channel: CHANNEL,
    version: VERSION,
    allow: function (opts) {
      opts = opts || {};
      allowed = true;
      if (opts.allowOrigins) setAllowOrigins(opts.allowOrigins);
      if (opts.capabilities) offered = opts.capabilities.filter(function (c) { return CAPABILITIES.indexOf(c) >= 0; });
      if (opts.nodes) nodes = opts.nodes;
      if (opts.tokens) tokens = opts.tokens;
      if (opts.metadata) metadata = opts.metadata;
      if (opts.getMetadata) hooks.getMetadata = opts.getMetadata;
      if (opts.getNodes) hooks.getNodes = opts.getNodes;
      if (opts.getTokens) hooks.getTokens = opts.getTokens;
      if (opts.onPreview) hooks.onPreview = opts.onPreview;
      if (opts.onConfirm) hooks.onConfirm = opts.onConfirm;
      if (opts.onUndo) hooks.onUndo = opts.onUndo;
      if (opts.onSelect) hooks.onSelect = opts.onSelect;
      if (opts.onSnapshot) hooks.onSnapshot = opts.onSnapshot;
      if (opts.onStatus) hooks.onStatus = opts.onStatus;
      if (opts.onError) hooks.onError = opts.onError;
      if (opts.onClose) hooks.onClose = opts.onClose;
      setSessionStatus("connecting", "等候編輯器 hello");
    },
    deny: function (reason) {
      allowed = false;
      handshake = false;
      send("denied", { reason: reason || "網站拒絕協作", code: "denied" });
    },
    setNodes: function (next) {
      nodes = next || [];
      if (handshake) send("event", { nodes: nodes }, "nodes");
    },
    setTokens: function (next) {
      tokens = next || [];
      if (handshake) send("event", { tokens: tokens }, "tokens");
    },
    select: function (node) {
      if (!handshake || !node) return;
      send("event", { node: node, nodeId: node.id }, "selection");
    },
    notifyStatus: function (state, message) {
      send("event", { state: state, message: message }, "status");
    },
    previewChange: function (capability, patch) {
      if (!handshake) return null;
      var id = rid();
      var change = { id: id, capability: capability, phase: "preview", patch: patch, source: "site" };
      changes[id] = change;
      send("preview", { changeId: id, capability: capability, phase: "preview", patch: patch }, "preview", id);
      return change;
    },
    reportError: function (code, message) {
      send("error", { code: code, message: message }, "error");
    },
    disconnect: function (reason) {
      send("disconnect", { reason: reason || "網站中斷連線" }, "disconnect");
      handshake = false;
      setSessionStatus("closed", reason);
    },
    exportSnapshot: function (image, size) {
      send("event", { image: image, width: size && size.width, height: size && size.height }, "exportSnapshot");
    },
    status: function () { return handshake ? "ready" : sessionStatus; },
    granted: function () { return granted.slice(); },
    getNode: function (id) {
      for (var i = 0; i < nodes.length; i++) if (nodes[i].id === id) return nodes[i];
      return null;
    },
    getNodes: function () { return typeof hooks.getNodes === "function" ? hooks.getNodes() : nodes.slice(); },
    getTokens: function () { return typeof hooks.getTokens === "function" ? hooks.getTokens() : tokens.slice(); },
    previewPatch: function (capability, patch) { return api.previewChange(capability, patch); },
    updateToken: function (name, value, kind) { return api.previewChange("updateToken", { name: name, value: value, kind: kind }); },
    confirmPatch: function () { return { code: "permission_denied", message: "確認變更由編輯器主機送出" }; },
    rejectPatch: function () { return { code: "permission_denied", message: "拒絕變更由編輯器主機送出" }; },
    reconnect: function () {
      handshake = false;
      setSessionStatus("connecting", "重新連線");
    },
    destroy: function () { api.disconnect("session destroyed"); },
    on: function (fn) { statusListeners.push(fn); return function () { statusListeners = statusListeners.filter(function (x) { return x !== fn; }); }; },
    sdkVersion: SDK_VERSION,
    protocol: VERSION
  };

  api.init = function (opts) {
    api.allow(opts);
    return api;
  };

  api.scan = function (rootEl) {
    var rootNode = rootEl || (root.document && root.document.body);
    var foundNodes = [];
    var foundTokens = [];
    if (!rootNode || !rootNode.querySelectorAll) return { nodes: foundNodes, tokens: foundTokens };
    rootNode.querySelectorAll("[data-folio-node]").forEach(function (el) {
      var id = (el.getAttribute("data-folio-node") || "").trim();
      if (!id) return;
      var box = el.getBoundingClientRect ? el.getBoundingClientRect() : { width: 0, height: 0, x: 0, y: 0 };
      foundNodes.push({
        id: id,
        name: (el.getAttribute("data-folio-name") || id).slice(0, 80),
        role: (el.getAttribute("data-folio-role") || el.tagName.toLowerCase()).slice(0, 64),
        bindKey: el.getAttribute("data-folio-bind") || id,
        text: ((el.getAttribute("data-folio-text") || el.innerText || "").trim()).slice(0, 400) || undefined,
        width: Math.round(box.width),
        height: Math.round(box.height),
        x: Math.round(box.x),
        y: Math.round(box.y)
      });
    });
    rootNode.querySelectorAll("[data-folio-token]").forEach(function (el) {
      var name = (el.getAttribute("data-folio-token") || "").trim();
      var value = el.getAttribute("data-folio-value");
      if (!name || !value) return;
      foundTokens.push({ name: name, value: value, kind: el.getAttribute("data-folio-kind") || "color" });
    });
    return { nodes: foundNodes, tokens: foundTokens };
  };

  function hostEnvelope(type, payload, capability, requestId, origin) {
    return {
      channel: CHANNEL,
      version: VERSION,
      requestId: requestId || rid(),
      source: "editor",
      origin: origin,
      timestamp: Date.now(),
      type: type,
      capability: capability,
      payload: payload == null ? {} : payload
    };
  }

  api.embed = function (opts) {
    opts = opts || {};
    function closedEmbed(err) {
      return {
        version: SDK_VERSION,
        protocol: VERSION,
        status: function () { return "error"; },
        granted: function () { return []; },
        getNode: function () { return null; },
        getNodes: function () { return []; },
        getTokens: function () { return []; },
        select: function () {},
        updateToken: function () { return err; },
        previewPatch: function () { return err; },
        confirmPatch: function () { return err; },
        rejectPatch: function () { return err; },
        exportSnapshot: function () {},
        reconnect: function () {},
        disconnect: function () {},
        destroy: function () {},
        on: function () { return function () {}; }
      };
    }
    var container = typeof opts.container === "string" ? document.querySelector(opts.container) : opts.container;
    var editorUrl = opts.editorUrl;
    var documentId = String(opts.documentId || "").trim();
    if (!editorUrl || !/^[a-zA-Z0-9_-]{1,40}$/.test(documentId)) {
      if (typeof opts.onError === "function") opts.onError({ code: "invalid_config", message: "editorUrl 或 documentId 無效" });
      return closedEmbed({ code: "invalid_config", message: "editorUrl 或 documentId 無效" });
    }
    var editorOrigin;
    try { editorOrigin = new URL(editorUrl).origin; } catch {
      if (typeof opts.onError === "function") opts.onError({ code: "invalid_config", message: "編輯器網址無效" });
      return closedEmbed({ code: "invalid_config", message: "編輯器網址無效" });
    }
    var allowList = [];
    (opts.allowOrigins && opts.allowOrigins.length ? opts.allowOrigins : [editorOrigin]).forEach(function (item) {
      try {
        var origin = new URL(item, location.href).origin;
        if ((origin.indexOf("http://") === 0 || origin.indexOf("https://") === 0) && allowList.indexOf(origin) < 0) allowList.push(origin);
      } catch { /* skip */ }
    });
    if (allowList.indexOf(editorOrigin) < 0) {
      if (typeof opts.onError === "function") opts.onError({ code: "origin_mismatch", message: "editorUrl 不在 allowOrigins" });
      return closedEmbed({ code: "origin_mismatch", message: "editorUrl 不在 allowOrigins" });
    }
    if (opts.capabilityToken) {
      try {
        var probe = new URL(editorUrl);
        if (probe.searchParams.has("token") || probe.searchParams.has("capabilityToken")) {
          if (typeof opts.onError === "function") opts.onError({ code: "invalid_config", message: "token 不可放在 URL" });
          return closedEmbed({ code: "invalid_config", message: "token 不可放在 URL" });
        }
      } catch { /* ignore */ }
    }
    var studio = new URL("/studio/" + documentId, editorUrl);
    studio.searchParams.set("sdk", "1");
    studio.searchParams.set("parent", location.origin);
    studio.searchParams.set("readonly", opts.readOnly === false ? "0" : "1");
    if (opts.viewport) studio.searchParams.set("viewport", typeof opts.viewport === "string" ? opts.viewport : "custom");
    ["token", "capabilityToken", "access_token", "password", "secret", "write_token"].forEach(function (k) { studio.searchParams.delete(k); });

    var iframe = document.createElement("iframe");
    iframe.src = studio.toString();
    iframe.title = "Folio 設計編輯器";
    iframe.setAttribute("data-testid", "folio-sdk-frame");
    iframe.setAttribute("referrerpolicy", "strict-origin-when-cross-origin");
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin allow-forms");
    iframe.style.cssText = "width:100%;height:100%;border:0;min-height:480px";
    iframe.addEventListener("error", function () {
      setSessionStatus("error", "iframe 載入失敗");
      if (typeof opts.onError === "function") opts.onError({ code: "iframe_failed", message: "編輯器 iframe 載入失敗" });
    });
    if (container) {
      container.innerHTML = "";
      container.appendChild(iframe);
    }

    var hostHandshake = false;
    var hostGranted = [];
    var hostChanges = {};
    var hostNodes = [];
    var hostTokens = [];
    var lastChangeId = null;
    var timer = setTimeout(function () {
      if (!hostHandshake) {
        setSessionStatus("error", "沒有收到握手。可能被 frame-ancestors 擋住。");
        if (typeof opts.onError === "function") opts.onError({ code: "timeout", message: "沒有收到編輯器握手" });
      }
    }, 8000);

    function postHost(type, payload, capability, requestId) {
      var win = iframe.contentWindow;
      if (!win || editorOrigin === "*") return;
      try { win.postMessage(hostEnvelope(type, payload, capability, requestId, location.origin), editorOrigin); } catch { /* ignore */ }
    }

    var helloTicks = 0;
    var pingTimer = null;
    function hello() {
      if (hostHandshake) return;
      setSessionStatus("connecting", "正在載入編輯器");
      var requested = opts.capabilities || CAPABILITIES;
      if (opts.readOnly !== false && !opts.capabilityToken) {
        requested = requested.filter(function (c) {
          return ["metadata","nodes","selection","exportSnapshot","status","error","disconnect"].indexOf(c) >= 0;
        });
      }
      postHost("hello", {
        sourceId: "embed:" + documentId,
        requested: requested,
        editorOrigin: location.origin,
        sdkVersion: SDK_VERSION,
        documentId: documentId,
        readOnly: opts.readOnly !== false,
        capabilityToken: opts.readOnly === false ? opts.capabilityToken : undefined
      });
    }
    function ping() {
      if (hostHandshake || sessionStatus === "closed" || sessionStatus === "denied" || sessionStatus === "error") return;
      hello();
      helloTicks += 1;
      if (helloTicks < 10) pingTimer = setTimeout(ping, 500);
    }

    iframe.addEventListener("load", function () { ping(); });
    ping();

    function onMsg(ev) {
      if (ev.origin !== editorOrigin) return;
      var data = ev.data;
      if (!data || data.channel !== CHANNEL) return;
      if (data.version !== VERSION) {
        if (typeof opts.onError === "function") opts.onError({ code: "version_mismatch", message: "協定版本不符" });
        return;
      }
      if (data.type === "helloAck") {
        hostHandshake = true;
        clearTimeout(timer);
        if (pingTimer) clearTimeout(pingTimer);
        hostGranted = (data.payload && data.payload.granted) || [];
        hostNodes = (data.payload && data.payload.nodes) || [];
        hostTokens = (data.payload && data.payload.tokens) || [];
        setSessionStatus("ready");
        if (typeof opts.onReady === "function") opts.onReady({ granted: hostGranted, nodes: hostNodes, tokens: hostTokens });
      } else if (data.type === "denied") {
        setSessionStatus("denied", data.payload && data.payload.reason);
        if (typeof opts.onError === "function") opts.onError({ code: "embed_denied", message: (data.payload && data.payload.reason) || "拒絕嵌入" });
      } else if (data.type === "disconnect") {
        hostHandshake = false;
        setSessionStatus("closed", "editor_closed");
        if (typeof opts.onClose === "function") opts.onClose("editor_closed");
      } else if (data.type === "event" && data.capability === "selection") {
        if (typeof opts.onSelect === "function") opts.onSelect(data.payload && (data.payload.node || null));
      } else if (data.type === "acknowledged" || data.type === "preview") {
        if (typeof opts.onChange === "function") opts.onChange(data.payload);
      } else if (data.type === "rejected") {
        if (typeof opts.onChange === "function") opts.onChange(data.payload);
        if (typeof opts.onError === "function") opts.onError({ code: "patch_rejected", message: (data.payload && data.payload.summary) || "變更被拒絕" });
      } else if (data.type === "error") {
        var code = (data.payload && data.payload.code) || "invalid_config";
        if (code === "unknown_origin") code = "origin_mismatch";
        if (code === "wrong_version") code = "version_mismatch";
        if (code === "capability_denied") code = "permission_denied";
        if (typeof opts.onError === "function") opts.onError({ code: code, message: (data.payload && data.payload.message) || "錯誤" });
      }
    }
    root.addEventListener("message", onMsg);

    var embedSession = {
      version: SDK_VERSION,
      protocol: VERSION,
      status: function () { return sessionStatus; },
      granted: function () { return hostGranted.slice(); },
      getNode: function (id) {
        for (var i = 0; i < hostNodes.length; i++) if (hostNodes[i].id === id) return hostNodes[i];
        return null;
      },
      getNodes: function () { return hostNodes.slice(); },
      getTokens: function () { return hostTokens.slice(); },
      select: function (node) {
        var id = !node ? null : (typeof node === "string" ? node : node.id);
        postHost("request", { nodeId: id }, "selection");
      },
      updateToken: function (name, value, kind) {
        return embedSession.previewPatch("updateToken", { name: name, value: value, kind: kind });
      },
      previewPatch: function (capability, patch) {
        if (!hostHandshake) return { code: "no_handshake", message: "尚未完成握手" };
        var id = rid();
        lastChangeId = id;
        var change = { id: id, capability: capability, phase: "preview", patch: patch };
        hostChanges[id] = change;
        postHost("preview", { changeId: id, capability: capability, phase: "preview", patch: patch, summary: capability }, "preview", id);
        return change;
      },
      confirmPatch: function (changeId) {
        var id = changeId || lastChangeId;
        var ch = hostChanges[id];
        if (!ch) return { code: "not_found", message: "找不到這筆變更" };
        postHost("confirm", { changeId: id, capability: ch.capability, phase: "confirm", patch: ch.patch }, "apply", id);
        return { id: id, phase: "confirm", capability: ch.capability, patch: ch.patch };
      },
      rejectPatch: function (changeId, reason) {
        var ch = hostChanges[changeId];
        postHost("rejected", { changeId: changeId, capability: (ch && ch.capability) || "updateToken", phase: "rejected", patch: (ch && ch.patch) || {}, summary: reason }, "apply", changeId);
        return { id: changeId, phase: "rejected" };
      },
      exportSnapshot: function () { postHost("request", {}, "exportSnapshot"); },
      reconnect: function () {
        hostHandshake = false;
        helloTicks = 0;
        setSessionStatus("connecting", "重新連線");
        iframe.src = studio.toString();
        ping();
      },
      disconnect: function (reason) {
        postHost("disconnect", { reason: reason || "使用者關閉編輯器" }, "disconnect");
        setSessionStatus("closed", reason);
      },
      destroy: function () {
        clearTimeout(timer);
        if (pingTimer) clearTimeout(pingTimer);
        root.removeEventListener("message", onMsg);
        embedSession.disconnect("editor_closed");
        if (iframe && iframe.parentNode) iframe.parentNode.removeChild(iframe);
      },
      on: function (fn) { statusListeners.push(fn); return function () {}; }
    };
    if (typeof opts.onStatus === "function") statusListeners.push(opts.onStatus);
    return embedSession;
  };

  root.FolioDesign = api;
  /* backward-compatible alias used by older snippets */
  root.FolioStudio = {
    version: VERSION,
    allow: function (opts) { api.allow(opts); },
    deny: function (reason) { api.deny(reason); },
    setNodes: api.setNodes,
    setTokens: api.setTokens,
    select: api.select
  };
})(window);

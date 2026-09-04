import { useEffect, useMemo, useRef, useState } from "react";
import { useEditor } from "@/lib/editor/store";
import { artboardOverlaySvg } from "@/lib/editor/svg";
import {
  createBridgeHost,
  iframeTransport,
  getBridgeHost,
  nodesToCoop,
  registerBridgeHost,
  tokensToCoop,
  unregisterBridgeHost,
} from "@/lib/site/bridge/index";
import { SITE_MODE_META, sourceOfArtboard } from "@/lib/site/source";
import { frameStateLabel } from "@/lib/site/frame";
import { resolveSiteHref } from "@/lib/site/url";
import { cn } from "@/lib/utils";
import type { CoopNode, ExternalSource } from "@/lib/documents/types";
import { objWorldBounds } from "@/lib/editor/geometry";
import { selectedObjects } from "@/lib/editor/arrange";
import { proposeFromChange } from "@/lib/site/bridge/translate";

export function SiteOverlay() {
  const hostRef = useRef<HTMLDivElement>(null);
  const frames = useRef(new Map<string, HTMLDivElement>());
  const doc = useEditor((s) => s.doc);
  const selected = useEditor((s) => s.selectedArtboardId);
  const preview = useEditor((s) => s.preview);
  const tick = useEditor((s) => s.doc?.updatedAt);
  void tick;

  useEffect(() => {
    let raf = 0;
    const loop = () => {
      const st = useEditor.getState();
      const live = st.doc;
      if (live) {
        for (const board of live.artboards ?? []) {
          const el = frames.current.get(board.id);
          if (!el) continue;
          const source = sourceOfArtboard(live, board);
          const x = st.panX + board.x * st.zoom;
          const y = st.panY + board.y * st.zoom;
          el.style.transform = `translate(${x}px, ${y}px)`;
          el.style.width = `${board.width * st.zoom}px`;
          el.style.height = `${board.height * st.zoom}px`;
          const media = el.querySelector("iframe, img");
          const srcW = Number(el.dataset.srcW) || board.width;
          const siteZoom = source?.zoom && Number.isFinite(source.zoom) ? source.zoom : 1;
          if (media && srcW) {
            const extra = media.tagName === "IFRAME" ? siteZoom : 1;
            const s = ((board.width * st.zoom) / srcW) * extra;
            (media as HTMLElement).style.transform = `scale(${s})`;
          }
          const overlay = el.querySelector("[data-site-annots]") as HTMLElement | null;
          if (overlay && srcW) {
            const s = (board.width * st.zoom) / srcW;
            overlay.style.transform = `scale(${s})`;
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, []);

  if (!doc || preview) return null;
  const boards = (doc.artboards ?? []).filter((b) => sourceOfArtboard(doc, b));
  if (!boards.length) return null;
  const interactiveId = boards.find((b) => {
    const source = sourceOfArtboard(doc, b);
    return source && source.interactive && selected === b.id && (source.mode === "live" || source.mode === "cooperative");
  })?.id;

  return (
    <div
      ref={hostRef}
      className={cn("pointer-events-none absolute inset-0 overflow-hidden", interactiveId ? "z-20" : "z-0")}
      data-testid="site-overlay"
    >
      {boards.map((board) => {
        const source = sourceOfArtboard(doc, board);
        if (!source) return null;
        return (
          <SiteFrame
            key={board.id}
            boardId={board.id}
            source={source}
            selected={selected === board.id}
            register={(el) => {
              if (el) frames.current.set(board.id, el);
              else frames.current.delete(board.id);
            }}
          />
        );
      })}
    </div>
  );
}

function SiteFrame({
  boardId,
  source,
  selected,
  register,
}: {
  boardId: string;
  source: ExternalSource;
  selected: boolean;
  register: (el: HTMLDivElement | null) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [loadState, setLoadState] = useState<"loading" | "loaded" | "blocked">("loading");
  const [reloadKey, setReloadKey] = useState(0);
  const doc = useEditor((s) => s.doc);
  const selectedIds = useEditor((s) => s.selectedIds);
  const interactive = source.interactive && selected && (source.mode === "live" || source.mode === "cooperative");
  const blocked =
    source.mode !== "snapshot" && source.frameStatus && source.frameStatus.state !== "ok" && source.frameStatus.state !== "unknown";
  const frameSrc = source.url ? resolveSiteHref(source.url) : "";
  const frameOrigin = (() => {
    if (source.origin && source.origin !== "local-upload") return source.origin;
    try {
      return frameSrc ? new URL(frameSrc).origin : "";
    } catch {
      return "";
    }
  })();

  const annotSvg = useMemo(() => {
    if (!doc) return "";
    return artboardOverlaySvg(doc, boardId);
  }, [doc, boardId, doc?.updatedAt]);

  const measure = useMemo(() => {
    if (!doc || !selected) return null;
    const objs = selectedObjects(doc, selectedIds).filter((o) => o.artboardId === boardId);
    if (!objs.length) {
      return { label: `${Math.round(source.width)} × ${Math.round(source.height)} px`, hint: "畫板" };
    }
    const b = objs.length === 1 ? objWorldBounds(objs[0]!) : objs.reduce(
      (acc, o) => {
        const n = objWorldBounds(o);
        const x = Math.min(acc.x, n.x);
        const y = Math.min(acc.y, n.y);
        const r = Math.max(acc.x + acc.width, n.x + n.width);
        const btm = Math.max(acc.y + acc.height, n.y + n.height);
        return { x, y, width: r - x, height: btm - y };
      },
      objWorldBounds(objs[0]!),
    );
    return { label: `${Math.round(b.width)} × ${Math.round(b.height)} px`, hint: objs.length === 1 ? objs[0]!.name : `${objs.length} 個標註` };
  }, [doc, selected, selectedIds, boardId, source.width, source.height]);

  useEffect(() => {
    if (source.mode !== "cooperative") return;
    const iframe = iframeRef.current;
    if (!iframe) return;
    if (!frameOrigin || frameOrigin === "*" || frameOrigin === "null") {
      useEditor.getState().patchSourceLive(source.id, { coopStatus: "offline" });
      return;
    }
    const editorOrigin = window.location.origin;
    const host = createBridgeHost({
      sourceId: source.id,
      editorOrigin,
      targetOrigin: frameOrigin,
      allowOrigins: [frameOrigin],
      transport: iframeTransport(() => iframeRef.current?.contentWindow ?? null),
      getDoc: () => {
        const st = useEditor.getState();
        const live = st.doc;
        const src = live?.sources?.find((s) => s.id === source.id) ?? null;
        return { doc: live, source: src };
      },
      hooks: {
        onStatus: (status) => {
          const coopStatus =
            status === "ready"
              ? "connected"
              : status === "denied"
                ? "denied"
                : status === "handshaking"
                  ? "waiting"
                  : status === "disconnected" || status === "offline"
                    ? status === "offline"
                      ? "offline"
                      : "offline"
                    : "waiting";
          useEditor.getState().patchSourceLive(source.id, { coopStatus });
        },
        onReady: (info) => {
          useEditor.getState().patchSourceLive(source.id, {
            coopStatus: "connected",
            coopNodes: nodesToCoop(info.nodes),
            coopTokens: tokensToCoop(info.tokens),
            coopCapabilities: info.granted,
          });
        },
        onDenied: () => useEditor.getState().patchSourceLive(source.id, { coopStatus: "denied" }),
        onSelect: (node) => {
          const st = useEditor.getState();
          const cur = st.doc?.sources?.find((s) => s.id === source.id);
          st.patchSourceLive(source.id, {
            coopSelectedId: node?.id ?? null,
            coopNodes: node ? mergeNode(cur?.coopNodes, node) : cur?.coopNodes,
          });
        },
        onNodes: (nodes) => useEditor.getState().patchSourceLive(source.id, { coopNodes: nodesToCoop(nodes) }),
        onTokens: (tokens) => useEditor.getState().patchSourceLive(source.id, { coopTokens: tokensToCoop(tokens) }),
        onSnapshot: (image) => {
          useEditor.getState().updateWebsite(source.id, { snapshotImage: image });
        },
        onError: () => {
          /* surfaced in site panel via host.changes / status */
        },
        onChange: (change) => {
          if (change.source === "site" && change.phase === "preview" && change.commands.length) {
            useEditor.getState().dispatch(proposeFromChange(`網站預覽：${change.summary}`, change.commands, change.summary), "bridge");
          }
        },
        onCommands: (commands, change) => {
          if (!commands.length) return;
          if (change.source === "editor" && change.phase === "acknowledged") {
            if (commands.length === 1) useEditor.getState().dispatch(commands[0], "bridge");
            else useEditor.getState().dispatch({ op: "batch", commands, label: change.summary }, "bridge");
          }
        },
      },
    });
    registerBridgeHost(source.id, host);
    const boot = window.setTimeout(() => host.hello(), 400);
    return () => {
      window.clearTimeout(boot);
      unregisterBridgeHost(source.id);
    };
  }, [source.id, source.mode, frameOrigin, reloadKey]);

  useEffect(() => {
    if (source.mode === "snapshot") return;
    setLoadState("loading");
    const t = window.setTimeout(() => {
      setLoadState((cur) => (cur === "loading" ? "blocked" : cur));
    }, 8000);
    return () => window.clearTimeout(t);
  }, [reloadKey, source.mode, source.url]);

  const showBlock = Boolean(blocked || (source.mode !== "snapshot" && loadState === "blocked"));

  return (
    <div
      ref={register}
      className="absolute top-0 left-0 overflow-hidden"
      data-testid={`site-frame-${source.mode}`}
      data-source-id={source.id}
      data-board-id={boardId}
      data-src-w={source.width}
      data-src-h={source.height}
    >
      <div className={cn("absolute top-0 left-0 z-20 flex flex-wrap items-center gap-1 p-1", "pointer-events-none")}>
        <span
          className="rounded-sm bg-bg/90 px-1.5 py-0.5 font-mono text-micro uppercase tracking-wider text-fg"
          data-testid="site-mode-badge"
        >
          {SITE_MODE_META[source.mode].short}
        </span>
        {source.mode === "cooperative" ? (
          <span className="rounded-sm bg-bg/90 px-1.5 py-0.5 font-mono text-micro text-muted" data-testid="site-coop-badge">
            {source.coopStatus === "connected"
              ? "已連線"
              : source.coopStatus === "denied"
                ? "拒絕協作"
                : source.coopStatus === "offline"
                  ? "無 SDK"
                  : "等候握手"}
          </span>
        ) : null}
        {selected ? (
          <button
            type="button"
            className="pointer-events-auto h-11 rounded-sm bg-bg/90 px-3 font-mono text-xs text-muted"
            onClick={() => setReloadKey((n) => n + 1)}
            data-testid="site-reload"
          >
            重新整理
          </button>
        ) : null}
        {selected && measure ? (
          <span className="rounded-sm bg-bg/90 px-1.5 py-0.5 font-mono text-micro text-muted" data-testid="site-measure">
            {measure.hint} · {measure.label}
            {source.zoom !== 1 ? ` · ${Math.round(source.zoom * 100)}%` : ""}
          </span>
        ) : null}
      </div>
      {source.mode === "snapshot" ? (
        source.snapshotImage ? (
          <img
            alt=""
            src={source.snapshotImage}
            className="pointer-events-none absolute top-0 left-0 origin-top-left bg-paper"
            style={{ width: source.width, height: source.height }}
            data-testid="site-snapshot-image"
          />
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-end bg-elevated p-3">
            <p className="text-2xs leading-relaxed text-muted">尚未上傳截圖。Folio 不會去截跨來源 iframe。</p>
          </div>
        )
      ) : (
        <>
          <iframe
            ref={iframeRef}
            key={`${source.id}-${reloadKey}`}
            title={source.name}
            src={frameSrc || undefined}
            sandbox="allow-scripts allow-same-origin allow-forms"
            referrerPolicy="no-referrer"
            className="absolute top-0 left-0 origin-top-left border-0 bg-paper"
            style={{
              width: source.width,
              height: source.height,
              pointerEvents: interactive ? "auto" : "none",
            }}
            onLoad={() => {
              setLoadState("loaded");
              if (source.mode === "cooperative") getBridgeHost(source.id)?.hello();
            }}
          />
          {annotSvg ? (
            <div
              data-site-annots
              className="pointer-events-none absolute top-0 left-0 z-10 origin-top-left"
              style={{ width: source.width, height: source.height }}
              dangerouslySetInnerHTML={{ __html: annotSvg }}
            />
          ) : null}
          {source.mode === "cooperative" && source.coopSelectedId ? (
            <CoopHighlight node={source.coopNodes?.find((n) => n.id === source.coopSelectedId)} />
          ) : null}
        </>
      )}
      {showBlock ? (
        <div className="absolute inset-0 z-10 flex items-end bg-bg/55 p-3">
          <div className="max-w-full rounded-md bg-surface/95 p-3 text-sm text-fg">
            <p className="font-medium">{frameStateLabel(source.frameStatus?.state ?? "refused")}</p>
            <p className="mt-1 text-2xs leading-relaxed text-muted">
              {source.frameStatus?.reason ?? "iframe 載入逾時或被拒絕。Folio 不會假裝截到跨來源畫面，請改用 Snapshot。"}
            </p>
            {source.mode !== "snapshot" ? (
              <button
                type="button"
                className="pointer-events-auto mt-2 h-11 rounded-md bg-elevated px-3 text-2xs font-medium"
                data-testid="site-fallback-snapshot"
                onClick={() => {
                  const result = useEditor.getState().updateWebsite(source.id, { mode: "snapshot", interactive: false });
                  if (!result.ok) return;
                }}
              >
                改用 Snapshot
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CoopHighlight({ node }: { node?: CoopNode }) {
  if (!node?.width || !node.height) return null;
  const x = node.x ?? 16;
  const y = node.y ?? 16;
  return (
    <div
      className="pointer-events-none absolute z-10 border-2 border-accent"
      style={{ left: x, top: y, width: node.width, height: node.height }}
      data-testid="coop-highlight"
    />
  );
}

function mergeNode(list: ExternalSource["coopNodes"], node: { id: string; name: string; role?: string; width?: number; height?: number; x?: number; y?: number }) {
  const cur = list ?? [];
  const next: CoopNode = { id: node.id, name: node.name, role: node.role, width: node.width, height: node.height, x: node.x, y: node.y };
  if (cur.some((n) => n.id === node.id)) return cur.map((n) => (n.id === node.id ? { ...n, ...next } : n));
  return [...cur, next];
}

import { useEffect, useMemo, useRef, useState } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { applySdkPatch, commandsForSdkPatch } from "@/lib/site/sdk/apply-patch";
import { authorizeStudioWrite } from "@/lib/site/sdk/authorize";
import { grantedForMode, isCapabilityToken, isDemoCapabilityToken } from "@/lib/site/sdk/capability";
import { SDK_DEMO_ID, sdkDemoDoc } from "@/lib/site/sdk/demo-doc";
import { documentToBridge } from "@/lib/site/sdk/nodes";
import { FOLIO_SDK_VERSION } from "@/lib/site/sdk/version";
import { createBridgeGuest, type BridgeGuest } from "@/lib/site/bridge/guest";
import { parentWindowTransport } from "@/lib/site/bridge/host";
import { isHttpOrigin, normalizeOrigin, parseAllowlist } from "@/lib/site/bridge/origin";
import { artboardToSvg } from "@/lib/editor/svg";
import { fetchPublication } from "@/lib/publish/actions";
import type { FolioDoc } from "@/lib/documents/types";
import type { HelloPayload } from "@/lib/site/bridge/schema";
import { cn } from "@/lib/utils";

type Search = {
  parent?: string;
  viewport?: string;
  readonly?: string;
  sdk?: string;
};

export const Route = createFileRoute("/studio/$id")({
  ssr: true,
  validateSearch: (s: Record<string, unknown>): Search => ({
    parent: typeof s.parent === "string" ? s.parent : undefined,
    viewport: typeof s.viewport === "string" ? s.viewport : undefined,
    readonly: typeof s.readonly === "string" ? s.readonly : undefined,
    sdk: typeof s.sdk === "string" ? s.sdk : undefined,
  }),
  loader: async ({ params }) => {
    if (params.id === SDK_DEMO_ID) return { kind: "demo" as const, name: "青田開放日", pubId: SDK_DEMO_ID };
    const pub = await fetchPublication({ data: { id: params.id } }).catch(() => null);
    if (!pub) return { kind: "missing" as const, name: "", pubId: params.id };
    return { kind: "pub" as const, name: pub.name, pubId: pub.id, doc: pub.doc };
  },
  component: StudioPage,
});

function parentFromSearch(raw: string | undefined): string | null {
  if (!raw) return null;
  return normalizeOrigin(raw);
}

function StudioPage() {
  const { id } = Route.useParams();
  const search = Route.useSearch();
  const loaded = Route.useLoaderData();
  const liveRef = useRef<FolioDoc | null>(null);
  const committed = useRef<FolioDoc | null>(null);
  const guestRef = useRef<BridgeGuest | null>(null);
  const [doc, setDoc] = useState<FolioDoc | null>(null);
  const [status, setStatus] = useState("待命");
  const [selected, setSelected] = useState<string | null>(null);
  const [phase, setPhase] = useState("");
  const [framed, setFramed] = useState(false);
  const [writeOk, setWriteOk] = useState(false);
  const writeOkRef = useRef(writeOk);
  writeOkRef.current = writeOk;

  useEffect(() => {
    if (loaded.kind === "missing") return;
    const next = loaded.kind === "demo" ? sdkDemoDoc() : loaded.doc;
    setDoc(next);
    liveRef.current = next;
    committed.current = next;
  }, [loaded]);

  useEffect(() => {
    if (loaded.kind === "missing") return;
    const isFramed = typeof window !== "undefined" && window.parent !== window;
    setFramed(isFramed);
    const parent = parentFromSearch(search.parent) || (typeof document !== "undefined" && document.referrer ? normalizeOrigin(document.referrer) : null);
    if (!isFramed) {
      setStatus("頂層開啟 · 請用 SDK embed");
      return;
    }
    if (!parent || !isHttpOrigin(parent)) {
      setStatus("缺少合法 parent origin");
      return;
    }
    const guest = createBridgeGuest({
      siteOrigin: window.location.origin,
      allowOrigins: parseAllowlist([parent]),
      transport: parentWindowTransport(),
      hooks: {
        getMetadata: () => documentToBridge(liveRef.current ?? sdkDemoDoc()).metadata,
        getNodes: () => documentToBridge(liveRef.current ?? sdkDemoDoc()).nodes,
        getTokens: () => documentToBridge(liveRef.current ?? sdkDemoDoc()).tokens,
        onHello: async (_origin, hello?: HelloPayload) => {
          const token = hello?.capabilityToken;
          if (id === SDK_DEMO_ID) {
            const ok = isDemoCapabilityToken(token ?? "");
            setWriteOk(ok);
            return {
              capabilities: grantedForMode({ readOnly: !ok, writeAuthorized: ok }),
            };
          }
          if (!token || !isCapabilityToken(token)) {
            setWriteOk(false);
            return { capabilities: grantedForMode({ readOnly: true, writeAuthorized: false }) };
          }
          const r = await authorizeStudioWrite({ data: { id, token } });
          const ok = Boolean(r.write);
          setWriteOk(ok);
          return { capabilities: grantedForMode({ readOnly: !ok, writeAuthorized: ok }) };
        },
        onPreview: (change) => {
          const live = liveRef.current;
          if (!live) return { status: "rejected", reason: "尚未載入" };
          const cmds = commandsForSdkPatch(live, change.capability, change.patch);
          if (!cmds.length) return { status: "rejected", reason: "找不到對應節點" };
          const next = applySdkPatch(live, change.capability, change.patch);
          liveRef.current = next;
          setDoc(next);
          setPhase("preview");
          setStatus(`預覽：${change.summary || change.capability}`);
          return { status: "preview" };
        },
        onConfirm: (change) => {
          if (!writeOkRef.current) {
            return { status: "rejected", reason: "沒有寫入權限。請在 handshake 帶入有效的 capability token。" };
          }
          const live = committed.current ?? liveRef.current;
          if (!live) return { status: "rejected", reason: "尚未載入" };
          const next = applySdkPatch(live, change.capability, change.patch);
          committed.current = next;
          liveRef.current = next;
          setDoc(next);
          setPhase("acknowledged");
          setStatus("已套用");
          return { status: "acknowledged" };
        },
        onUndo: () => {
          const prev = committed.current;
          if (prev) {
            liveRef.current = prev;
            setDoc(prev);
          }
          setPhase("");
          setStatus("已撤銷");
          return { status: "acknowledged" };
        },
        onSelect: (nodeId) => setSelected(nodeId),
        onSnapshot: () => {
          const live = liveRef.current;
          if (!live) return null;
          const markup = artboardToSvg(live, live.artboards?.[0]?.id ?? null);
          return { image: `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`, width: live.width, height: live.height };
        },
        onStatus: (s, detail) => {
          if (s === "ready") setStatus("已握手 · SDK " + FOLIO_SDK_VERSION);
          else if (s === "denied") setStatus(detail || "已拒絕");
          else if (s === "disconnected") setStatus("已中斷");
        },
      },
    });
    guest.allow({
      capabilities: grantedForMode({
        readOnly: true,
        writeAuthorized: false,
      }),
    });
    guestRef.current = guest;
    return () => {
      guest.dispose();
      guestRef.current = null;
    };
  }, [id, loaded.kind, search.parent]);

  const svg = useMemo(() => {
    if (!doc) return "";
    return artboardToSvg(doc, doc.artboards?.[0]?.id ?? null);
  }, [doc]);
  const info = doc ? documentToBridge(doc) : null;
  const selectedNode = info?.nodes.find((n) => n.id === selected) ?? null;

  const pickNode = (nodeId: string) => {
    setSelected(nodeId);
    const node = info?.nodes.find((n) => n.id === nodeId);
    if (node) guestRef.current?.select(node);
  };

  if (loaded.kind === "missing") {
    return (
      <main className="grid min-h-dvh place-items-center bg-bg px-6 text-center text-fg">
        <div>
          <p className="text-sm text-muted">找不到這份可嵌入文件</p>
          <Link to="/sdk" className="mt-4 inline-flex h-11 items-center text-sm text-accent">
            SDK 說明
          </Link>
        </div>
      </main>
    );
  }

  return (
    <main className="flex min-h-dvh flex-col bg-bg text-fg" data-testid="studio-frame" data-doc={id}>
      <header className="flex flex-wrap items-center gap-2 border-b border-hairline bg-surface px-3 py-2">
        <p className="text-sm font-medium">{loaded.name || "Folio"}</p>
        <span className="rounded-sm border border-border px-1.5 py-0.5 font-mono text-micro uppercase tracking-wider text-muted">
          {writeOk ? "可套用" : "唯讀"}
        </span>
        <span className="font-mono text-micro text-subtle">SDK {FOLIO_SDK_VERSION}</span>
        <p className="ml-auto font-mono text-2xs text-muted" data-testid="studio-status">
          {status}
        </p>
      </header>
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex flex-1 items-start justify-center overflow-auto bg-paste p-4">
          {svg ? (
            <div
              className="relative overflow-hidden bg-paper shadow-lg"
              style={{ width: Math.min(doc?.width ?? 390, 390), maxWidth: "100%" }}
              data-testid="studio-artboard"
            >
              <div dangerouslySetInnerHTML={{ __html: svg.replace(/^<\?xml[^>]*>/, "") }} />
              {selectedNode && selectedNode.width && selectedNode.height ? (
                <div
                  className="pointer-events-none absolute border-2 border-accent"
                  style={{
                    left: selectedNode.x ?? 0,
                    top: selectedNode.y ?? 0,
                    width: selectedNode.width,
                    height: selectedNode.height,
                  }}
                  data-testid="studio-sel-ring"
                />
              ) : null}
            </div>
          ) : (
            <p className="text-sm text-muted">載入稿面…</p>
          )}
        </div>
        <aside className="border-t border-hairline bg-surface p-4 lg:w-72 lg:border-t-0 lg:border-l">
          <p className="text-2xs font-medium uppercase tracking-wider text-subtle">選取</p>
          <p className="mt-1 text-sm" data-testid="studio-selection">
            {selectedNode ? `${selectedNode.name} · ${selectedNode.role}` : "尚未選取"}
          </p>
          {phase ? <p className="mt-2 font-mono text-2xs text-muted">{phase}</p> : null}
          <p className="mt-4 text-2xs font-medium uppercase tracking-wider text-subtle">節點</p>
          <ul className="mt-2 space-y-1">
            {(info?.nodes ?? []).slice(0, 8).map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={cn(
                    "flex min-h-11 w-full items-center rounded-sm px-2 text-left font-mono text-2xs",
                    selected === n.id ? "bg-elevated text-fg" : "text-muted hover:bg-elevated/60 hover:text-fg",
                  )}
                  onClick={() => pickNode(n.id)}
                >
                  {n.name}
                </button>
              </li>
            ))}
          </ul>
          {!framed ? (
            <p className="mt-6 text-2xs leading-relaxed text-muted">
              這是 SDK 嵌入面，不是已發布稿 `/embed/:id`。請從自架網站用 <code className="font-mono">FolioDesign.embed()</code> 載入。
            </p>
          ) : null}
        </aside>
      </div>
    </main>
  );
}

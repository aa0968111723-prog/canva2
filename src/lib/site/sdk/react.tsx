import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { createEmbedSession } from "./embed.ts";
import { createGuestSession } from "./guest-session.ts";
import type { EmbedInitOptions, FolioSession, FolioSessionStatus, GuestInitOptions } from "./types.ts";
import { cn } from "@/lib/utils";

export function useFolioGuest(opts: GuestInitOptions): FolioSession | null {
  const [session, setSession] = useState<FolioSession | null>(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const originKey = (opts.allowOrigins ?? []).join(",");
  useEffect(() => {
    const live = createGuestSession(optsRef.current);
    setSession(live);
    return () => live.destroy();
  }, [originKey, opts.readOnly, opts.documentId]);
  return session;
}

export function useFolioEditor(opts: EmbedInitOptions & { container?: never }): {
  session: FolioSession | null;
  status: FolioSessionStatus;
  ref: (el: HTMLDivElement | null) => void;
} {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const sessionRef = useRef<FolioSession | null>(null);
  const [session, setSession] = useState<FolioSession | null>(null);
  const [status, setStatus] = useState<FolioSessionStatus>("idle");

  const bind = (el: HTMLDivElement | null) => {
    hostRef.current = el;
  };

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;
    const live = createEmbedSession({
      ...opts,
      container: el,
      onStatus: (s, detail) => {
        setStatus(s);
        opts.onStatus?.(s, detail);
      },
    });
    sessionRef.current = live;
    setSession(live);
    setStatus(live.status());
    return () => {
      live.destroy();
      sessionRef.current = null;
      setSession(null);
    };
  }, [opts.editorUrl, opts.documentId, opts.readOnly, opts.capabilityToken]);

  return { session, status, ref: bind };
}

export type FolioEditorProps = EmbedInitOptions & {
  className?: string;
  style?: CSSProperties;
  children?: ReactNode;
};

export function FolioEditor(props: FolioEditorProps) {
  const { className, style, children, ...opts } = props;
  const box = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState<FolioSessionStatus>("idle");
  const [detail, setDetail] = useState<string>("");

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const session = createEmbedSession({
      ...opts,
      container: el,
      onStatus: (s, message) => {
        setStatus(s);
        setDetail(message || "");
        opts.onStatus?.(s, message);
      },
    });
    return () => session.destroy();
  }, [opts.editorUrl, opts.documentId, opts.readOnly, opts.capabilityToken]);

  const label =
    status === "ready"
      ? "已連線"
      : status === "connecting"
        ? "連線中"
        : status === "denied"
          ? "被拒絕"
          : status === "error"
            ? "錯誤"
            : status === "closed"
              ? "已關閉"
              : "待命";

  return (
    <div className={cn("relative min-h-[480px] overflow-hidden rounded-lg border border-border bg-surface", className)} style={style}>
      <div ref={box} className="absolute inset-0" data-testid="folio-editor-embed" data-status={status} />
      {status !== "ready" ? (
        <div className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-start justify-between gap-3 p-3">
          <p className="rounded-md bg-bg/90 px-2 py-1 font-mono text-2xs text-muted" data-testid="folio-editor-status">
            {label}
            {detail ? ` · ${detail}` : ""}
          </p>
        </div>
      ) : null}
      {children}
    </div>
  );
}

export function FolioGuestProvider(props: GuestInitOptions & { children?: ReactNode }) {
  useFolioGuest(props);
  return <>{props.children}</>;
}

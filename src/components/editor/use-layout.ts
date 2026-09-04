import { useSyncExternalStore } from "react";
import { useEditor } from "@/lib/editor/store";

export const PHONE_MAX = 720;
export const DESKTOP_MIN = 1100;

export function isPhoneWidth(width: number) {
  return width < PHONE_MAX;
}

export type WorkspaceLayout = {
  width: number;
  height: number;
  phone: boolean;
  tablet: boolean;
  desktop: boolean;
  dockTools: boolean;
  dockInspector: boolean;
};

const SSR_LAYOUT: WorkspaceLayout = {
  width: 390,
  height: 844,
  phone: true,
  tablet: false,
  desktop: false,
  dockTools: false,
  dockInspector: false,
};

let cache: WorkspaceLayout = SSR_LAYOUT;

function readLayout(): WorkspaceLayout {
  if (typeof window === "undefined") return SSR_LAYOUT;
  const width = window.innerWidth;
  const height = window.innerHeight;
  const phone = isPhoneWidth(width);
  const desktop = width >= DESKTOP_MIN;
  const tablet = !phone && !desktop;
  const next: WorkspaceLayout = {
    width,
    height,
    phone,
    tablet,
    desktop,
    dockTools: desktop,
    dockInspector: !phone,
  };
  if (
    cache.width === next.width &&
    cache.height === next.height &&
    cache.phone === next.phone &&
    cache.desktop === next.desktop
  ) {
    return cache;
  }
  cache = next;
  return cache;
}

function subscribe(onChange: () => void) {
  window.addEventListener("resize", onChange);
  window.addEventListener("orientationchange", onChange);
  return () => {
    window.removeEventListener("resize", onChange);
    window.removeEventListener("orientationchange", onChange);
  };
}

export function useWorkspaceLayout() {
  return useSyncExternalStore(subscribe, readLayout, () => SSR_LAYOUT);
}

export function fitCanvas(compact?: boolean) {
  const el = document.querySelector("[data-canvas-host]");
  const r = el?.getBoundingClientRect();
  if (!r || r.width < 8 || r.height < 8) return;
  useEditor.getState().fit(r.width, r.height, compact ?? isPhoneWidth(window.innerWidth));
}

export function revealAuditIssue(objectIds: string[], artboardId?: string | null) {
  const st = useEditor.getState();
  if (objectIds.length) st.select(objectIds);
  else if (artboardId) st.selectArtboard(artboardId);
  else return;
  const el = document.querySelector("[data-canvas-host]");
  const r = el?.getBoundingClientRect();
  if (!r || r.width < 8 || r.height < 8) return;
  if (objectIds.length) st.fitSelection(r.width, r.height);
  else if (artboardId) st.focusArtboard(artboardId, r.width, r.height);
}

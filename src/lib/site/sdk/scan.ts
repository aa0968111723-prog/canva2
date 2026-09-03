import type { BridgeNode, BridgeToken } from "@/lib/site/bridge/schema.ts";

export type ScannedMark = {
  nodes: BridgeNode[];
  tokens: BridgeToken[];
};

function num(v: string | null, fallback?: number) {
  if (v == null || v === "") return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
}

function rectOf(el: Element): { width?: number; height?: number; x?: number; y?: number } {
  if (typeof (el as HTMLElement).getBoundingClientRect !== "function") {
    return {
      width: num(el.getAttribute("data-folio-width")),
      height: num(el.getAttribute("data-folio-height")),
    };
  }
  const b = (el as HTMLElement).getBoundingClientRect();
  return { width: Math.round(b.width), height: Math.round(b.height), x: Math.round(b.x), y: Math.round(b.y) };
}

export function scanDesignable(root: ParentNode | null | undefined): ScannedMark {
  const nodes: BridgeNode[] = [];
  const tokens: BridgeToken[] = [];
  if (!root || typeof (root as ParentNode).querySelectorAll !== "function") return { nodes, tokens };

  (root as ParentNode).querySelectorAll("[data-folio-node]").forEach((el) => {
    const id = el.getAttribute("data-folio-node")?.trim();
    if (!id) return;
    const box = rectOf(el);
    const text = (el.getAttribute("data-folio-text") || (el as HTMLElement).innerText || "").trim().slice(0, 400);
    nodes.push({
      id,
      name: (el.getAttribute("data-folio-name") || id).slice(0, 80),
      role: (el.getAttribute("data-folio-role") || el.tagName.toLowerCase()).slice(0, 64),
      bindKey: el.getAttribute("data-folio-bind") || id,
      text: text || undefined,
      width: box.width,
      height: box.height,
      x: box.x,
      y: box.y,
    });
  });

  (root as ParentNode).querySelectorAll("[data-folio-token]").forEach((el) => {
    const name = el.getAttribute("data-folio-token")?.trim();
    const value = el.getAttribute("data-folio-value")?.trim() || (el as HTMLElement).style?.backgroundColor;
    if (!name || !value) return;
    const kind = (el.getAttribute("data-folio-kind") || "color") as BridgeToken["kind"];
    tokens.push({ name: name.slice(0, 64), value: String(value).slice(0, 256), kind });
  });

  return { nodes, tokens };
}

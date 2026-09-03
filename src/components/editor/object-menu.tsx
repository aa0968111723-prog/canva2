import { useEffect, useRef, type ReactNode } from "react";
import { Copy, Trash2, ArrowUpToLine, ArrowDownToLine, Group, Ungroup, Lock, EyeOff, Component, Type } from "lucide-react";
import { useEditor } from "@/lib/editor/store";

export function ObjectMenu({
  x,
  y,
  ids,
  onClose,
}: {
  x: number;
  y: number;
  ids: string[];
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onDown);
    };
  }, [onClose]);

  const run = (fn: () => void) => {
    fn();
    onClose();
  };

  const left = Math.min(Math.max(8, x - 80), (typeof window !== "undefined" ? window.innerWidth : 320) - 168);
  const top = Math.min(Math.max(8, y - 12), (typeof window !== "undefined" ? window.innerHeight : 500) - 220);

  return (
    <div
      ref={ref}
      role="menu"
      data-testid="object-menu"
      className="fixed z-50 w-40 rounded-lg border border-border bg-elevated p-1 shadow-xl"
      style={{ left, top }}
    >
      <p className="px-2 py-1.5 text-micro text-subtle">{ids.length} 個物件</p>
      <Item label="複製" onClick={() => run(() => useEditor.getState().duplicateSelection())}>
        <Copy className="size-3.5" />
      </Item>
      <Item label="移到最前" onClick={() => run(() => useEditor.getState().bringToFront())}>
        <ArrowUpToLine className="size-3.5" />
      </Item>
      <Item label="移到最後" onClick={() => run(() => useEditor.getState().sendToBack())}>
        <ArrowDownToLine className="size-3.5" />
      </Item>
      {ids.length >= 2 ? (
        <Item label="群組" onClick={() => run(() => useEditor.getState().groupSelection())}>
          <Group className="size-3.5" />
        </Item>
      ) : (
        <Item label="解組" onClick={() => run(() => useEditor.getState().ungroupSelection())}>
          <Ungroup className="size-3.5" />
        </Item>
      )}
      <Item label="建立元件" onClick={() => run(() => useEditor.getState().dispatch({ op: "createComponent", ids }, "canvas"))}>
        <Component className="size-3.5" />
      </Item>
      {ids.length === 1 ? (
        <Item label="建立樣式" onClick={() => run(() => useEditor.getState().dispatch({ op: "createStyle", objectId: ids[0]! }, "canvas"))}>
          <Type className="size-3.5" />
        </Item>
      ) : null}
      <Item label="鎖定" onClick={() => run(() => useEditor.getState().toggleSelectionLock())}>
        <Lock className="size-3.5" />
      </Item>
      <Item label="隱藏" onClick={() => run(() => useEditor.getState().toggleSelectionVisible())}>
        <EyeOff className="size-3.5" />
      </Item>
      <Item label="刪除" danger onClick={() => run(() => useEditor.getState().deleteSelection())}>
        <Trash2 className="size-3.5" />
      </Item>
    </div>
  );
}

function Item({
  label,
  onClick,
  children,
  danger,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`flex h-11 w-full items-center gap-2 rounded-md px-2 text-left text-xs ${danger ? "text-danger hover:bg-surface" : "text-fg hover:bg-surface"}`}
    >
      {children}
      {label}
    </button>
  );
}

import { useEffect, useRef, type ReactNode } from "react";
import { Copy, Trash2, ArrowUpToLine, ArrowDownToLine, FlipHorizontal, FlipVertical, Group, Ungroup, Lock, EyeOff, Component, Type, Pencil, Unlink, Crop, Eraser } from "lucide-react";
import { useEditor } from "@/lib/editor/store";
import { findObject } from "@/lib/commands/walk";
import { isComponentInstance, isMainInstance } from "@/lib/design/components";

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

  const doc = useEditor((s) => s.doc);
  const left = Math.min(Math.max(8, x - 80), (typeof window !== "undefined" ? window.innerWidth : 320) - 168);
  const top = Math.min(Math.max(8, y - 12), (typeof window !== "undefined" ? window.innerHeight : 500) - 220);
  const textId = ids.length === 1 ? ids[0] : null;
  const isText = !!(textId && doc && findObject(doc, textId)?.obj.type === "text");
  const isImage = !!(textId && doc && findObject(doc, textId)?.obj.type === "image");
  const hits = doc ? ids.map((id) => findObject(doc, id)?.obj).filter((o): o is NonNullable<typeof o> => !!o) : [];
  const instances = hits.filter(isComponentInstance);
  const sole = instances.length === 1 ? instances[0] : null;

  return (
    <div
      ref={ref}
      role="menu"
      data-testid="object-menu"
      className="fixed z-50 w-40 rounded-lg border border-border bg-elevated p-1 shadow-xl"
      style={{ left, top }}
    >
      <p className="px-2 py-1.5 text-micro text-subtle">{ids.length} 個物件</p>
      {ids.length === 1 ? (
        <Item
          label="重新命名"
          onClick={() =>
            run(() => {
              const id = ids[0];
              if (id) useEditor.getState().beginRename(id);
            })
          }
        >
          <Pencil className="size-3.5" />
        </Item>
      ) : null}
      {isText && textId ? (
        <Item label="編輯文字" onClick={() => run(() => useEditor.getState().setEditingText(textId))}>
          <Type className="size-3.5" />
        </Item>
      ) : null}
      {isImage && textId ? (
        <>
          <Item label="裁切" onClick={() => run(() => useEditor.getState().setTool("crop"))}>
            <Crop className="size-3.5" />
          </Item>
          <Item label="重設裁切" onClick={() => run(() => useEditor.getState().dispatch({ op: "updateObject", id: textId, patch: { crop: null } }, "canvas"))}>
            <Crop className="size-3.5" />
          </Item>
          <Item label="去背" onClick={() => run(() => void useEditor.getState().cutoutSelection())}>
            <Eraser className="size-3.5" />
          </Item>
        </>
      ) : null}
      <Item label="複製" onClick={() => run(() => useEditor.getState().duplicateSelection())}>
        <Copy className="size-3.5" />
      </Item>
      <Item label="移到最前" onClick={() => run(() => useEditor.getState().bringToFront())}>
        <ArrowUpToLine className="size-3.5" />
      </Item>
      <Item label="上移一層" onClick={() => run(() => useEditor.getState().nudgeZ(1))}>
        <ArrowUpToLine className="size-3.5" />
      </Item>
      <Item label="下移一層" onClick={() => run(() => useEditor.getState().nudgeZ(-1))}>
        <ArrowDownToLine className="size-3.5" />
      </Item>
      {ids.length >= 2 ? (
        <>
          <Item label="等寬" onClick={() => run(() => useEditor.getState().matchSizeSelection("w"))}>
            <Group className="size-3.5" />
          </Item>
          <Item label="等高" onClick={() => run(() => useEditor.getState().matchSizeSelection("h"))}>
            <Ungroup className="size-3.5" />
          </Item>
        </>
      ) : null}
      <Item label="水平翻轉" onClick={() => run(() => useEditor.getState().flipSelection("h"))}>
        <FlipHorizontal className="size-3.5" />
      </Item>
      <Item label="垂直翻轉" onClick={() => run(() => useEditor.getState().flipSelection("v"))}>
        <FlipVertical className="size-3.5" />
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
      {sole && sole.componentId ? (
        <Item
          label={isMainInstance(sole) ? "更新主元件" : "寫回主元件"}
          onClick={() =>
            run(() =>
              useEditor.getState().dispatch(
                { op: "updateComponent", componentId: sole.componentId!, instanceId: sole.id, variantId: sole.variantId, sync: false },
                "canvas",
              ),
            )
          }
        >
          <Component className="size-3.5" />
        </Item>
      ) : null}
      {instances.length ? (
        <Item
          label="解除連結"
          onClick={() =>
            run(() => useEditor.getState().dispatch({ op: "detachInstance", ids: instances.map((o) => o.id) }, "canvas"))
          }
        >
          <Unlink className="size-3.5" />
        </Item>
      ) : (
        <Item label="建立元件" onClick={() => run(() => useEditor.getState().dispatch({ op: "createComponent", ids }, "canvas"))}>
          <Component className="size-3.5" />
        </Item>
      )}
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

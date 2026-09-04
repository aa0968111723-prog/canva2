import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDown, ChevronRight, Eye, EyeOff, Lock, LockOpen, Search } from "lucide-react";
import { collectObjectRows } from "@/lib/editor/layer-tree";
import { OBJECT_TYPE_LABEL } from "@/lib/editor/catalog";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function LayersPanel() {
  const doc = useEditor((s) => s.doc);
  const active = useEditor((s) => s.activeLayerId);
  const selected = useEditor((s) => s.selectedIds);
  const boardId = useEditor((s) => s.selectedArtboardId);
  const pendingRenameId = useEditor((s) => s.pendingRenameId);
  const [query, setQuery] = useState("");
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [renameId, setRenameId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  const rows = useMemo(
    () => (doc ? collectObjectRows(doc, { boardId, query, collapsed }) : []),
    [doc, boardId, query, collapsed],
  );

  useEffect(() => {
    if (!selected[0] || !doc) return;
    const full = collectObjectRows(doc, { boardId, query: "", collapsed: new Set() });
    const hit = full.find((r) => r.id === selected[0]);
    if (hit?.parentId) {
      setCollapsed((cur) => {
        const next = new Set(cur);
        let parent: string | null = hit.parentId;
        let changed = false;
        while (parent) {
          if (next.has(parent)) {
            next.delete(parent);
            changed = true;
          }
          parent = full.find((r) => r.id === parent)?.parentId ?? null;
        }
        return changed ? next : cur;
      });
    }
    const el = listRef.current?.querySelector(`[data-testid="layer-obj-${selected[0]}"]`);
    el?.scrollIntoView({ block: "nearest" });
  }, [selected, doc, boardId]);

  useEffect(() => {
    if (!pendingRenameId || !doc) return;
    const row = rows.find((r) => r.id === pendingRenameId) ?? collectObjectRows(doc, { boardId }).find((r) => r.id === pendingRenameId);
    if (!row) return;
    setRenameId(pendingRenameId);
    setDraft(row.name);
  }, [pendingRenameId, rows, doc, boardId]);

  if (!doc) return null;

  const commitRename = () => {
    if (renameId && draft.trim()) useEditor.getState().renameObject(renameId, draft);
    else useEditor.getState().beginRename(null);
    setRenameId(null);
  };

  return (
    <div data-testid="layers-panel" className="flex flex-col gap-2">
      <label className="relative flex h-11 items-center rounded-md border border-border bg-elevated px-2">
        <Search className="size-3.5 shrink-0 text-subtle" />
        <input
          data-testid="layers-search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="搜尋圖層"
          aria-label="搜尋圖層"
          className="h-11 min-w-0 flex-1 bg-transparent px-2 text-xs text-fg outline-none"
        />
      </label>
      <div className="flex gap-1">
        <Mini onClick={() => useEditor.getState().addLayer("vector")}>向量</Mini>
        <Mini onClick={() => useEditor.getState().addLayer("pixel")}>像素</Mini>
      </div>
      <div ref={listRef} className="flex flex-col gap-2">
        {[...doc.layers].reverse().map((l) => {
          const objects = rows.filter((r) => r.layerId === l.id);
          return (
            <section key={l.id} className="rounded-md bg-elevated/40">
              <div className={cn("flex items-center gap-0.5 px-1", active === l.id ? "bg-elevated" : "")}>
                <IconBtn
                  label={l.visible ? "隱藏圖層" : "顯示圖層"}
                  onClick={() => useEditor.getState().updateLayer(l.id, { visible: !l.visible })}
                >
                  {l.visible ? <Eye className="size-3.5" /> : <EyeOff className="size-3.5" />}
                </IconBtn>
                <IconBtn
                  label={l.locked ? "解鎖圖層" : "鎖定圖層"}
                  onClick={() => useEditor.getState().updateLayer(l.id, { locked: !l.locked })}
                >
                  {l.locked ? <Lock className="size-3.5" /> : <LockOpen className="size-3.5" />}
                </IconBtn>
                <button
                  type="button"
                  className="min-w-0 flex-1 truncate py-2 text-left text-xs"
                  onClick={() => useEditor.getState().setActiveLayer(l.id)}
                >
                  {l.name}
                  <span className="ml-1 font-mono text-micro text-subtle">{l.kind === "pixel" ? "PX" : objects.length}</span>
                </button>
              </div>
              {l.kind === "vector" ? (
                objects.length ? (
                  <ul className="flex flex-col border-t border-hairline pb-1">
                    {objects.map((row) => {
                      const on = selected.includes(row.id);
                      return (
                        <li
                          key={row.id}
                          className={cn("flex items-center gap-0.5 pr-1", on ? "bg-surface" : "")}
                          style={{ paddingLeft: 4 + row.depth * 12 }}
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("text/folio-node", row.id);
                            e.dataTransfer.effectAllowed = "move";
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            e.dataTransfer.dropEffect = "move";
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            const from = e.dataTransfer.getData("text/folio-node");
                            if (!from) return;
                            const mid = e.currentTarget.getBoundingClientRect();
                            const place = e.clientY < mid.top + mid.height / 2 ? "before" : "after";
                            useEditor.getState().reorderNode(from, row.id, place);
                          }}
                        >
                          {row.hasChildren ? (
                            <button
                              type="button"
                              className="flex size-9 items-center justify-center text-subtle"
                              aria-label={collapsed.has(row.id) ? "展開群組" : "收合群組"}
                              onClick={() => {
                                setCollapsed((cur) => {
                                  const nextSet = new Set(cur);
                                  if (nextSet.has(row.id)) nextSet.delete(row.id);
                                  else nextSet.add(row.id);
                                  return nextSet;
                                });
                              }}
                            >
                              {collapsed.has(row.id) ? <ChevronRight className="size-3" /> : <ChevronDown className="size-3" />}
                            </button>
                          ) : (
                            <span className="size-9" />
                          )}
                          {renameId === row.id ? (
                            <input
                              autoFocus
                              data-testid="layer-rename"
                              value={draft}
                              onChange={(e) => setDraft(e.target.value)}
                              onBlur={commitRename}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                                if (e.key === "Escape") {
                                  setRenameId(null);
                                  useEditor.getState().beginRename(null);
                                }
                              }}
                              className="h-11 min-w-0 flex-1 rounded-sm border border-border bg-elevated px-2 text-2xs"
                            />
                          ) : (
                            <button
                              type="button"
                              data-testid={`layer-obj-${row.id}`}
                              className={cn("h-11 min-w-0 flex-1 truncate px-1 text-left text-2xs", on ? "text-fg" : "text-muted")}
                              onClick={(e) => useEditor.getState().select([row.id], e.shiftKey)}
                              onDoubleClick={() => {
                                setRenameId(row.id);
                                setDraft(row.name);
                                useEditor.getState().beginRename(row.id);
                              }}
                            >
                              {row.name}
                              <span className="ml-1 font-mono text-micro text-subtle">
                                {row.componentRole === "main" ? "主元件" : row.componentRole === "instance" ? "實例" : (OBJECT_TYPE_LABEL[row.objType] ?? row.objType)}
                              </span>
                            </button>
                          )}
                          <IconBtn
                            label={row.visible ? "隱藏物件" : "顯示物件"}
                            onClick={() => useEditor.getState().updateObjects("顯示", (x) => (x.id === row.id ? { ...x, visible: !x.visible } : x))}
                          >
                            {row.visible ? <Eye className="size-3" /> : <EyeOff className="size-3" />}
                          </IconBtn>
                          <IconBtn
                            label={row.locked ? "解鎖物件" : "鎖定物件"}
                            onClick={() => useEditor.getState().updateObjects("鎖定", (x) => (x.id === row.id ? { ...x, locked: !x.locked } : x))}
                          >
                            {row.locked ? <Lock className="size-3" /> : <LockOpen className="size-3" />}
                          </IconBtn>
                        </li>
                      );
                    })}
                  </ul>
                ) : (
                  <p className="px-3 pb-2 text-micro text-subtle">{query ? "沒有符合的物件。" : "此圖層沒有物件。用矩形／文字工具畫上畫布。"}</p>
                )
              ) : null}
            </section>
          );
        })}
      </div>
    </div>
  );
}

function Mini({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button type="button" onClick={onClick} className="flex h-11 flex-1 items-center justify-center rounded-md bg-elevated px-2 text-2xs text-fg">
      {children}
    </button>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" className="flex size-9 items-center justify-center text-subtle" aria-label={label} title={label} onClick={onClick}>
      {children}
    </button>
  );
}

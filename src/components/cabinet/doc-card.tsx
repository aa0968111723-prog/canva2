import { Copy, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import type { DocMeta } from "@/lib/documents/types";
import { formatOpened } from "@/lib/relative-time";
import { pxToUnit } from "@/lib/units";
import { cn, formatBytesLabel } from "@/lib/utils";

type Props = {
  doc: DocMeta;
  onOpen: () => void;
  onRename: (name: string) => void;
  onDuplicate: () => void;
  onDelete: () => void;
};

export function DocCard({ doc, onOpen, onRename, onDuplicate, onDelete }: Props) {
  const [menu, setMenu] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [name, setName] = useState(doc.name);
  const dw = pxToUnit(doc.width, doc.unit, doc.dpi);
  const dh = pxToUnit(doc.height, doc.unit, doc.dpi);
  const size = formatBytesLabel(dw, dh, doc.unit);

  return (
    <article className="group relative">
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full flex-col overflow-hidden rounded-lg border border-border bg-surface text-left transition-colors hover:border-accent/35"
      >
        <div className="relative aspect-sheet overflow-hidden bg-paste">
          {doc.thumbnail ? (
            <img src={doc.thumbnail} alt="" className="absolute inset-0 size-full object-contain" />
          ) : (
            <div className="absolute inset-6 rounded-xs bg-paper" />
          )}
        </div>
        <div className="flex items-start justify-between gap-2 px-3 py-2.5">
          <div className="min-w-0">
            {renaming ? (
              <input
                autoFocus
                value={name}
                onClick={(e) => e.stopPropagation()}
                onChange={(e) => setName(e.target.value)}
                onBlur={() => {
                  const next = name.trim();
                  setRenaming(false);
                  if (next && next !== doc.name) onRename(next);
                  else setName(doc.name);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") (e.target as HTMLInputElement).blur();
                  if (e.key === "Escape") {
                    setName(doc.name);
                    setRenaming(false);
                  }
                }}
                className="h-7 w-full rounded-xs border border-border bg-elevated px-1.5 text-sm text-fg"
              />
            ) : (
              <h3 className="truncate text-sm font-medium">{doc.name}</h3>
            )}
            <p className="mt-0.5 font-mono text-2xs text-muted">
              {doc.boards && doc.boards > 1 ? `${doc.boards} 畫板` : size}
              <span className="mx-1.5 text-subtle">·</span>
              {formatOpened(doc.openedAt)}
            </p>
          </div>
          <span
            role="button"
            tabIndex={0}
            aria-label="文件選項"
            onClick={(e) => {
              e.stopPropagation();
              e.preventDefault();
              setMenu((v) => !v);
            }}
            className={cn("flex size-9 shrink-0 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg", menu && "bg-elevated text-fg")}
          >
            <MoreHorizontal className="size-4" />
          </span>
        </div>
      </button>
      {menu ? (
        <>
          <button type="button" className="fixed inset-0 z-20" aria-label="關閉選單" onClick={() => setMenu(false)} />
          <div className="absolute right-2 bottom-14 z-30 w-40 overflow-hidden rounded-md border border-border bg-elevated py-1 shadow-lg">
            <MenuItem icon={<Pencil className="size-3.5" />} label="重新命名" onClick={() => { setMenu(false); setRenaming(true); }} />
            <MenuItem icon={<Copy className="size-3.5" />} label="複製" onClick={() => { setMenu(false); onDuplicate(); }} />
            <MenuItem icon={<Trash2 className="size-3.5" />} label="刪除" danger onClick={() => { setMenu(false); onDelete(); }} />
          </div>
        </>
      ) : null}
    </article>
  );
}

function MenuItem({ icon, label, onClick, danger }: { icon: ReactNode; label: string; onClick: () => void; danger?: boolean }) {
  return (
    <button type="button" onClick={onClick} className={cn("flex h-10 w-full items-center gap-2 px-3 text-sm", danger ? "text-danger hover:bg-danger/10" : "text-fg hover:bg-panel")}>
      {icon}
      {label}
    </button>
  );
}

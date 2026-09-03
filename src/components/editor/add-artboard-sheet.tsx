import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ADD_BOARD_PRESETS } from "@/lib/documents/artboards";
import { type SizePreset } from "@/lib/documents/presets";
import { pxToUnit, unitToPx, type Unit } from "@/lib/units";
import { cn } from "@/lib/utils";
import { useEditor } from "@/lib/editor/store";

const UNITS: { id: Unit; label: string }[] = [
  { id: "px", label: "px" },
  { id: "mm", label: "mm" },
  { id: "in", label: "in" },
];

type Props = {
  open: boolean;
  onClose: () => void;
  onAdd: (preset: SizePreset, name?: string) => void;
};

export function AddArtboardSheet({ open, onClose, onAdd }: Props) {
  const [mode, setMode] = useState<"size" | "custom" | "site">("size");
  const [unit, setUnit] = useState<Unit>("px");
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1080);
  const [dpi, setDpi] = useState(72);
  const [name, setName] = useState("");
  const [siteUrl, setSiteUrl] = useState("");
  const [importing, setImporting] = useState(false);

  const px = useMemo(
    () => ({ w: Math.round(unitToPx(width, unit, dpi)), h: Math.round(unitToPx(height, unit, dpi)) }),
    [width, height, unit, dpi],
  );

  useEffect(() => {
    if (!open) return;
    setMode("size");
    setName("");
    setSiteUrl("");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const presets = ADD_BOARD_PRESETS.filter((p) => p.id !== "custom");

  const switchUnit = (next: Unit) => {
    const wpx = unitToPx(width, unit, dpi);
    const hpx = unitToPx(height, unit, dpi);
    setUnit(next);
    const nw = pxToUnit(wpx, next, dpi);
    const nh = pxToUnit(hpx, next, dpi);
    setWidth(next === "px" ? Math.round(nw) : Math.round(nw * 100) / 100);
    setHeight(next === "px" ? Math.round(nh) : Math.round(nh * 100) / 100);
    if (next !== "px" && dpi === 72) setDpi(300);
    if (next === "px" && dpi === 300) setDpi(72);
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" className="absolute inset-0 bg-bg/70" aria-label="關閉" onClick={onClose} />
      <div
        role="dialog"
        aria-labelledby="add-board-title"
        data-testid="add-artboard-sheet"
        className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-border bg-surface sm:rounded-xl"
      >
        <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div>
            <p className="text-micro uppercase tracking-[0.18em] text-subtle">畫板</p>
            <h2 id="add-board-title" className="text-lg font-medium tracking-tight">
              新增畫板
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated hover:text-fg"
            aria-label="關閉"
          >
            <X className="size-5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <label className="mb-3 block">
            <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">名稱</span>
            <Input value={name} placeholder="選尺寸後自動帶入" onChange={(e) => setName(e.target.value)} data-testid="board-name" />
          </label>
          <div className="mb-3 flex gap-1 rounded-md bg-elevated p-1">
            <button
              type="button"
              onClick={() => setMode("size")}
              className={cn("h-9 flex-1 rounded-sm text-sm font-medium", mode === "size" ? "bg-surface text-fg" : "text-muted")}
            >
              尺寸
            </button>
            <button
              type="button"
              data-testid="board-preset-custom"
              onClick={() => setMode("custom")}
              className={cn("h-9 flex-1 rounded-sm text-sm font-medium", mode === "custom" ? "bg-surface text-fg" : "text-muted")}
            >
              自訂
            </button>
            <button
              type="button"
              data-testid="board-import-site"
              onClick={() => setMode("site")}
              className={cn("h-9 flex-1 rounded-sm text-sm font-medium", mode === "site" ? "bg-surface text-fg" : "text-muted")}
            >
              網站
            </button>
          </div>

          {mode === "size" ? (
            <div className="grid grid-cols-2 gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`board-preset-${p.id}`}
                  onClick={() => onAdd(p, name.trim() || undefined)}
                  className="flex flex-col items-start gap-1 rounded-md border border-border bg-elevated px-3 py-3 text-left transition-colors hover:border-accent/40 hover:bg-panel"
                >
                  <span className="text-sm font-medium">{p.label}</span>
                  <span className="font-mono text-2xs text-muted">{p.hint}</span>
                </button>
              ))}
            </div>
          ) : mode === "site" ? (
            <form
              className="flex flex-col gap-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const url = siteUrl.trim();
                if (!url) return;
                setImporting(true);
                try {
                  const result = await useEditor.getState().importWebsite(url);
                  if (!result.ok) {
                    toast.error(result.error?.message ?? "匯入失敗");
                    return;
                  }
                  toast.success(result.after);
                  onClose();
                } finally {
                  setImporting(false);
                }
              }}
            >
              <label>
                <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">公開網址</span>
                <Input
                  value={siteUrl}
                  placeholder="https://example.com"
                  onChange={(e) => setSiteUrl(e.target.value)}
                  data-testid="import-site-url"
                  autoCapitalize="off"
                  autoCorrect="off"
                />
              </label>
              <p className="text-sm leading-relaxed text-muted">
                會抓取標題、說明與配色，做成一張可編輯的視覺稿畫板。抓不到就會告訴你原因，不會假裝成功。
              </p>
              <Button type="submit" data-testid="import-site-run" className="h-12 w-full" disabled={importing || !siteUrl.trim()}>
                {importing ? "抓取中…" : "匯入網站"}
              </Button>
            </form>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                onAdd(
                  {
                    id: "custom",
                    label: name.trim() || "畫板",
                    hint: `${px.w} × ${px.h} px`,
                    width,
                    height,
                    unit,
                    dpi,
                  },
                  name.trim() || undefined,
                );
              }}
            >
              <div>
                <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">單位</span>
                <div className="flex gap-1 rounded-md bg-elevated p-1">
                  {UNITS.map((u) => (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => switchUnit(u.id)}
                      className={cn("h-9 flex-1 rounded-sm font-mono text-sm", unit === u.id ? "bg-surface text-fg" : "text-muted")}
                    >
                      {u.label}
                    </button>
                  ))}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <label>
                  <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">寬</span>
                  <Input type="number" min={1} step="any" value={width} onChange={(e) => setWidth(Number(e.target.value) || 1)} />
                </label>
                <label>
                  <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">高</span>
                  <Input type="number" min={1} step="any" value={height} onChange={(e) => setHeight(Number(e.target.value) || 1)} />
                </label>
              </div>
              <label>
                <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">DPI</span>
                <Input type="number" min={36} max={600} value={dpi} onChange={(e) => setDpi(Number(e.target.value) || 72)} />
              </label>
              <p className="font-mono text-2xs text-muted">
                {px.w} × {px.h} px
              </p>
              <Button type="submit" data-testid="add-board-custom" className="h-12 w-full">
                新增 {width} × {height} {unit}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

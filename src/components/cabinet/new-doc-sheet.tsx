import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { SIZE_PRESETS, type SizePreset } from "@/lib/documents/presets";
import { pxToUnit, unitToPx, type Unit } from "@/lib/units";
import { cn } from "@/lib/utils";

const UNITS: { id: Unit; label: string }[] = [
  { id: "px", label: "px" },
  { id: "mm", label: "mm" },
  { id: "in", label: "in" },
];

type Props = {
  open: boolean;
  onClose: () => void;
  onPreset: (preset: SizePreset, name: string) => void;
  onCustom: (opts: { name: string; width: number; height: number; dpi: number; unit: Unit }) => void;
};

export function NewDocSheet({ open, onClose, onPreset, onCustom }: Props) {
  const [custom, setCustom] = useState(false);
  const [unit, setUnit] = useState<Unit>("px");
  const [width, setWidth] = useState(1080);
  const [height, setHeight] = useState(1350);
  const [dpi, setDpi] = useState(72);
  const [name, setName] = useState("未命名");

  const px = useMemo(
    () => ({ w: Math.round(unitToPx(width, unit, dpi)), h: Math.round(unitToPx(height, unit, dpi)) }),
    [width, height, unit, dpi],
  );

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  const presets = SIZE_PRESETS.filter((p) => p.id !== "custom");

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
        data-testid="new-doc-sheet"
        className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-border bg-surface sm:rounded-xl"
      >
        <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div>
            <p className="text-micro uppercase tracking-[0.18em] text-subtle">Folio</p>
            <h2 className="text-lg font-medium tracking-tight">新增文件</h2>
          </div>
          <button type="button" onClick={onClose} className="flex size-11 items-center justify-center rounded-md text-muted hover:bg-elevated" aria-label="關閉">
            <X className="size-5" />
          </button>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          <div className="mb-3 flex gap-1 rounded-md bg-elevated p-1">
            <button type="button" onClick={() => setCustom(false)} className={cn("h-9 flex-1 rounded-sm text-sm font-medium", !custom ? "bg-surface text-fg" : "text-muted")}>
              尺寸
            </button>
            <button type="button" data-testid="preset-custom" onClick={() => setCustom(true)} className={cn("h-9 flex-1 rounded-sm text-sm font-medium", custom ? "bg-surface text-fg" : "text-muted")}>
              自訂
            </button>
          </div>
          {!custom ? (
            <div className="grid grid-cols-2 gap-2">
              {presets.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  data-testid={`preset-${p.id}`}
                  onClick={() => onPreset(p, name.trim() || p.label)}
                  className="flex flex-col items-start gap-1 rounded-md border border-border bg-elevated px-3 py-3 text-left hover:border-accent/40"
                >
                  <span className="text-sm font-medium">{p.label}</span>
                  <span className="font-mono text-2xs text-muted">{p.hint}</span>
                </button>
              ))}
            </div>
          ) : (
            <form
              className="flex flex-col gap-4"
              onSubmit={(e) => {
                e.preventDefault();
                onCustom({ name: name.trim() || "未命名", width, height, dpi, unit });
              }}
            >
              <label>
                <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">名稱</span>
                <Input value={name} onChange={(e) => setName(e.target.value)} />
              </label>
              <div className="flex gap-1 rounded-md bg-elevated p-1">
                {UNITS.map((u) => (
                  <button key={u.id} type="button" onClick={() => switchUnit(u.id)} className={cn("h-9 flex-1 rounded-sm font-mono text-sm", unit === u.id ? "bg-surface text-fg" : "text-muted")}>
                    {u.label}
                  </button>
                ))}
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
              <Button type="submit" data-testid="create-custom" className="h-12 w-full">
                新增 {width} × {height} {unit}
              </Button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}

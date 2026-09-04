import { useEffect, useMemo, useState } from "react";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { applyCommand } from "@/lib/commands/apply";
import { ADAPT_MODES, adaptIssues, adaptSummary, type AdaptPlacement } from "@/lib/design/adapt";
import { ADD_BOARD_GROUPS, ARTBOARD_KIND_LABEL } from "@/lib/documents/artboards";
import { presetToPixels, type SizePreset } from "@/lib/documents/presets";
import type { ArtboardAdaptMode } from "@/lib/documents/types";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

type Props = {
  open: boolean;
  onClose: () => void;
};

export function AdaptArtboardSheet({ open, onClose }: Props) {
  const doc = useEditor((s) => s.doc);
  const selectedId = useEditor((s) => s.selectedArtboardId);
  const source = doc?.artboards?.find((a) => a.id === selectedId) ?? doc?.artboards?.[0] ?? null;
  const [presetId, setPresetId] = useState<string>("phone");
  const [mode, setMode] = useState<ArtboardAdaptMode>("reflow");
  const [placement, setPlacement] = useState<AdaptPlacement>("copy");
  const [customW, setCustomW] = useState(390);
  const [customH, setCustomH] = useState(844);
  const [name, setName] = useState("");

  useEffect(() => {
    if (!open) return;
    setMode("reflow");
    setPlacement("copy");
    setName("");
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  const target = useMemo(() => {
    if (presetId === "custom") return { width: Math.max(8, customW), height: Math.max(8, customH), label: "自訂", kind: undefined as SizePreset["kind"] };
    const group = ADD_BOARD_GROUPS.flatMap((g) => g.presets).find((p) => p.id === presetId);
    if (!group) return { width: 390, height: 844, label: "手機", kind: "phone" as const };
    const px = presetToPixels(group);
    return { width: px.width, height: px.height, label: group.label, kind: group.kind };
  }, [presetId, customW, customH]);

  const effectivePlacement: AdaptPlacement = mode === "independent" ? "copy" : placement;

  const preview = useMemo(() => {
    if (!open || !doc || !source) return null;
    const result = applyCommand(doc, {
      op: "adaptArtboard",
      sourceId: source.id,
      width: target.width,
      height: target.height,
      mode,
      placement: effectivePlacement,
      name: name.trim() || undefined,
      kind: target.kind,
    });
    if (!result.ok || !result.doc) return { error: result.error?.message ?? "無法預覽", issues: [], summary: "" };
    const artboardId = typeof result.result?.artboardId === "string" ? result.result.artboardId : source.id;
    const issues = adaptIssues(result.doc, artboardId);
    return { error: null as string | null, issues, summary: adaptSummary(issues), after: result.after };
  }, [open, doc, source, target.width, target.height, target.kind, mode, effectivePlacement, name]);

  if (!open || !source) return null;

  const run = (asProposal: boolean) => {
    const cmd = {
      op: "adaptArtboard" as const,
      sourceId: source.id,
      width: target.width,
      height: target.height,
      mode,
      placement: effectivePlacement,
      name: name.trim() || undefined,
      kind: target.kind,
    };
    if (asProposal) {
      useEditor.getState().dispatch(
        {
          op: "proposeChanges",
          title: `切換「${source.name}」到 ${target.label}`,
          summary: preview?.summary,
          commands: [cmd],
        },
        "canvas",
      );
    } else {
      useEditor.getState().dispatch(cmd, "canvas");
    }
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center">
      <button type="button" className="absolute inset-0 bg-bg/70" aria-label="關閉" onClick={onClose} />
      <div
        role="dialog"
        aria-labelledby="adapt-board-title"
        data-testid="adapt-artboard-sheet"
        className="relative z-10 flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-xl border border-border bg-surface sm:rounded-xl"
      >
        <header className="flex items-center justify-between border-b border-hairline px-5 py-4">
          <div>
            <p className="text-micro uppercase tracking-[0.18em] text-subtle">多尺寸</p>
            <h2 id="adapt-board-title" className="text-lg font-medium tracking-tight">
              切換「{source.name}」尺寸
            </h2>
            <p className="mt-1 font-mono text-2xs text-muted">
              {Math.round(source.width)}×{Math.round(source.height)}
              {source.kind ? ` · ${ARTBOARD_KIND_LABEL[source.kind]}` : ""}
            </p>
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
            <span className="mb-1.5 block text-2xs font-medium uppercase tracking-wider text-subtle">新畫板名稱</span>
            <Input value={name} placeholder={`${source.name} · ${target.label}`} onChange={(e) => setName(e.target.value)} data-testid="adapt-board-name" />
          </label>

          {ADD_BOARD_GROUPS.map((g) => (
            <div key={g.id} className="mb-3">
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">{g.label}</p>
              <div className="grid grid-cols-2 gap-2">
                {g.presets.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    data-testid={`adapt-preset-${p.id}`}
                    onClick={() => setPresetId(p.id)}
                    className={cn(
                      "flex flex-col items-start gap-1 rounded-md border px-3 py-3 text-left transition-colors",
                      presetId === p.id ? "border-accent/50 bg-elevated" : "border-border bg-elevated/40 hover:border-accent/40",
                    )}
                  >
                    <span className="text-sm font-medium">{p.label}</span>
                    <span className="font-mono text-2xs text-muted">{p.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          ))}

          <div className="mb-4">
            <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">自訂</p>
            <div className="grid grid-cols-2 gap-2">
              <Input
                type="number"
                min={8}
                value={customW}
                aria-label="寬"
                onChange={(e) => {
                  setPresetId("custom");
                  setCustomW(Number(e.target.value) || 8);
                }}
              />
              <Input
                type="number"
                min={8}
                value={customH}
                aria-label="高"
                onChange={(e) => {
                  setPresetId("custom");
                  setCustomH(Number(e.target.value) || 8);
                }}
              />
            </div>
          </div>

          <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">適配方式</p>
          <div className="mb-4 flex flex-col gap-2">
            {ADAPT_MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                data-testid={`adapt-mode-${m.id}`}
                onClick={() => {
                  setMode(m.id);
                  if (m.id === "independent") setPlacement("copy");
                }}
                className={cn(
                  "rounded-md border px-3 py-2.5 text-left",
                  mode === m.id ? "border-accent/50 bg-elevated" : "border-border hover:bg-elevated/50",
                )}
              >
                <span className="text-sm font-medium">{m.label}</span>
                <span className="mt-0.5 block text-2xs leading-relaxed text-muted">{m.hint}</span>
              </button>
            ))}
          </div>

          {mode !== "independent" ? (
            <div className="mb-4">
              <p className="mb-1.5 text-2xs font-medium uppercase tracking-wider text-subtle">套用位置</p>
              <div className="flex gap-1 rounded-md bg-elevated p-1">
                <button
                  type="button"
                  data-testid="adapt-placement-copy"
                  onClick={() => setPlacement("copy")}
                  className={cn("h-11 flex-1 rounded-sm text-sm font-medium", effectivePlacement === "copy" ? "bg-surface text-fg" : "text-muted")}
                >
                  另開一張
                </button>
                <button
                  type="button"
                  data-testid="adapt-placement-in-place"
                  onClick={() => setPlacement("in-place")}
                  className={cn("h-11 flex-1 rounded-sm text-sm font-medium", effectivePlacement === "in-place" ? "bg-surface text-fg" : "text-muted")}
                >
                  改這張
                </button>
              </div>
            </div>
          ) : null}

          <div className="rounded-md border border-hairline bg-elevated/40 px-3 py-2.5" data-testid="adapt-preview">
            <p className="text-xs font-medium">差異預覽</p>
            <p className="mt-1 text-2xs leading-relaxed text-muted">{preview?.error ?? preview?.summary}</p>
            {preview?.issues.length ? (
              <ul className="mt-2 max-h-28 overflow-y-auto text-2xs text-muted">
                {preview.issues.slice(0, 8).map((i) => (
                  <li key={i.id} className="truncate py-0.5">
                    {i.title}
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </div>

        <footer className="flex gap-2 border-t border-hairline px-5 py-3">
          <Button type="button" variant="outline" className="h-12 flex-1" data-testid="adapt-preview-btn" onClick={() => run(true)}>
            先預覽
          </Button>
          <Button type="button" className="h-12 flex-1" data-testid="adapt-apply-btn" onClick={() => run(false)}>
            {effectivePlacement === "copy" ? "另開並套用" : "改這張"}
          </Button>
        </footer>
      </div>
    </div>
  );
}

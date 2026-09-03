import { useEffect, useState } from "react";
import { useNavigate, Link } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { DocCard } from "@/components/cabinet/doc-card";
import { NewDocSheet } from "@/components/cabinet/new-doc-sheet";
import { Button } from "@/components/ui/button";
import { useCabinet } from "@/lib/cabinet";
import { SAMPLE_TEMPLATES } from "@/lib/documents/samples";
import { rasterizeDoc } from "@/lib/editor/draw";
import { createAndSaveCustom, createAndSaveFromPreset, createAndSaveFromSample } from "@/lib/editor/store";
import type { SizePreset } from "@/lib/documents/presets";
import type { Unit } from "@/lib/units";

export function CabinetPage() {
  const navigate = useNavigate();
  const { docs, loading, refresh, rename, duplicate, remove } = useCabinet();
  const [sheet, setSheet] = useState(false);
  const [sampleThumbs, setSampleThumbs] = useState<Record<string, string>>({});
  const [opening, setOpening] = useState(false);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const next: Record<string, string> = {};
    for (const t of SAMPLE_TEMPLATES) {
      try {
        next[t.key] = rasterizeDoc(t.build(), 360).toDataURL("image/jpeg", 0.8);
      } catch {
        /* ignore */
      }
    }
    setSampleThumbs(next);
  }, []);

  const openId = (id: string) => {
    void navigate({ to: "/edit/$id", params: { id } });
  };

  const makePreset = async (preset: SizePreset, name: string) => {
    try {
      setOpening(true);
      const id = await createAndSaveFromPreset(preset, name);
      setSheet(false);
      await refresh();
      openId(id);
    } catch {
      setOpening(false);
      toast.error("無法建立文件");
    }
  };

  const makeCustom = async (opts: { name: string; width: number; height: number; dpi: number; unit: Unit }) => {
    try {
      setOpening(true);
      const id = await createAndSaveCustom(opts);
      setSheet(false);
      await refresh();
      openId(id);
    } catch {
      setOpening(false);
      toast.error("無法建立文件");
    }
  };

  const openSample = async (key: string) => {
    if (opening) return;
    setOpening(true);
    try {
      const id = await createAndSaveFromSample(key);
      if (!id) {
        setOpening(false);
        toast.error("找不到這份示範稿");
        return;
      }
      await refresh();
      openId(id);
    } catch {
      setOpening(false);
      toast.error("無法開啟這份文件");
    }
  };

  const empty = !loading && docs.length === 0;

  return (
    <main className="min-h-dvh bg-bg text-fg safe-top safe-bottom">
      <header className="safe-x mx-auto flex max-w-5xl items-end justify-between px-5 pt-8 pb-6">
        <div>
          <p className="text-micro font-medium uppercase tracking-[0.28em] text-subtle">Folio</p>
          <h1 className="mt-1 text-3xl font-medium tracking-tight">文件櫃</h1>
          <p className="mt-1 text-sm text-muted">
            給 MCP 與內嵌網站 · 存在這台裝置 · 不必登入 ·{" "}
            <Link to="/sdk" className="text-fg underline-offset-2 hover:underline">
              開發者 SDK
            </Link>
          </p>
        </div>
        {!loading && docs.length > 0 ? (
          <Button data-testid="new-document" onClick={() => setSheet(true)} className="h-11">
            <Plus className="size-4" />
            新增
          </Button>
        ) : null}
      </header>

      <div className="safe-x mx-auto max-w-5xl px-5 pb-16">
        {loading ? (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {[0, 1, 2].map((i) => (
              <div key={i} className="aspect-sheet animate-pulse rounded-lg bg-surface" />
            ))}
          </div>
        ) : empty ? (
          <div className="flex flex-col items-center py-10 text-center">
            <Button data-testid="new-document" onClick={() => setSheet(true)} className="h-12 w-auto self-center px-8">
              <Plus className="size-4" />
              新增文件
            </Button>
            <p className="mt-8 mb-3 text-2xs font-medium uppercase tracking-[0.18em] text-subtle">示範稿 · 可打開練習</p>
            <div className="grid w-full max-w-2xl grid-cols-3 gap-3">
              {SAMPLE_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  data-testid={`sample-${t.key}`}
                  onClick={() => void openSample(t.key)}
                  className="overflow-hidden rounded-lg border border-border bg-surface text-left hover:border-accent/40"
                >
                  <div className="aspect-sheet bg-paste">
                    {sampleThumbs[t.key] ? <img src={sampleThumbs[t.key]} alt="" className="size-full object-contain" /> : null}
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="text-sm font-medium">{t.title}</p>
                    <p className="font-mono text-micro text-muted">{t.caption}</p>
                  </div>
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
              {docs.map((d) => (
                <DocCard
                  key={d.id}
                  doc={d}
                  onOpen={() => {
                    setOpening(true);
                    openId(d.id);
                  }}
                  onRename={(n) => void rename(d.id, n)}
                  onDuplicate={() => void duplicate(d.id)}
                  onDelete={() => void remove(d.id)}
                />
              ))}
            </div>
            <p className="mt-10 mb-3 text-2xs font-medium uppercase tracking-[0.18em] text-subtle">示範稿</p>
            <div className="grid grid-cols-3 gap-3 sm:max-w-xl">
              {SAMPLE_TEMPLATES.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  data-testid={`sample-${t.key}`}
                  onClick={() => void openSample(t.key)}
                  className="overflow-hidden rounded-lg border border-border bg-surface text-left hover:border-accent/40"
                >
                  <div className="aspect-sheet bg-paste">
                    {sampleThumbs[t.key] ? <img src={sampleThumbs[t.key]} alt="" className="size-full object-contain" /> : null}
                  </div>
                  <div className="px-2.5 py-2">
                    <p className="text-sm font-medium">{t.title}</p>
                    <p className="font-mono text-micro text-muted">{t.caption}</p>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}
      </div>

      <NewDocSheet open={sheet} onClose={() => setSheet(false)} onPreset={(p, n) => void makePreset(p, n)} onCustom={(o) => void makeCustom(o)} />
      {opening ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-bg/70 text-sm text-muted backdrop-blur-[2px]">
          開啟中…
        </div>
      ) : null}
    </main>
  );
}

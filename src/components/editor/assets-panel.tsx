import { useMemo, useRef, useState } from "react";
import { Search, Star, Trash2, Upload } from "lucide-react";
import { ICON_CATALOG, searchIcons, sourceLabel } from "@/lib/design/assets";
import { useEditor } from "@/lib/editor/store";
import { cn } from "@/lib/utils";

export function AssetsPanel() {
  const assets = useEditor((s) => s.doc?.assets);
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"library" | "icons">("library");
  const [onlyFav, setOnlyFav] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const list = useMemo(() => {
    const all = assets ?? [];
    const s = q.trim().toLowerCase();
    return all.filter((a) => {
      if (onlyFav && !a.favorite) return false;
      if (!s) return true;
      return `${a.name} ${a.sourceLabel ?? ""} ${a.source}`.toLowerCase().includes(s);
    });
  }, [assets, q, onlyFav]);
  const icons = useMemo(() => searchIcons(q), [q]);

  const upload = async (files: FileList | File[] | null) => {
    if (!files || !files.length) return;
    const result = await useEditor.getState().importImages(files, undefined, "upload");
    setHint(result.ok ? `已加入 ${result.count} 張` : result.error ?? "無法匯入");
  };

  return (
    <div className="flex flex-col gap-3" data-testid="assets-panel">
      <p className="text-2xs leading-relaxed text-muted">
        拖到畫布或從這裡上傳。素材會壓成適合手機的解析度，裁切可還原，刪除會從畫布與還原紀錄一併清除。
      </p>
      <div className="flex gap-1">
        <button
          type="button"
          data-testid="assets-tab-library"
          onClick={() => setTab("library")}
          className={cn("h-11 flex-1 rounded-md text-2xs", tab === "library" ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
        >
          圖庫
        </button>
        <button
          type="button"
          data-testid="assets-tab-icons"
          onClick={() => setTab("icons")}
          className={cn("h-11 flex-1 rounded-md text-2xs", tab === "icons" ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
        >
          圖示
        </button>
      </div>
      <label className="relative">
        <Search className="pointer-events-none absolute top-3.5 left-2.5 size-3.5 text-subtle" />
        <input
          data-testid="assets-search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={tab === "icons" ? "搜尋圖示" : "搜尋素材"}
          className="h-11 w-full rounded-md border border-border bg-elevated pr-2 pl-8 text-sm text-fg outline-none"
        />
      </label>
      {tab === "library" ? (
        <>
          <div className="flex gap-1">
            <button
              type="button"
              data-testid="assets-upload"
              className="flex h-11 flex-1 items-center justify-center gap-1 rounded-md bg-accent text-2xs font-medium text-accent-fg"
              onClick={() => fileRef.current?.click()}
            >
              <Upload className="size-3.5" />
              上傳圖片
            </button>
            <button
              type="button"
              aria-label="只看收藏"
              title="只看收藏"
              onClick={() => setOnlyFav((v) => !v)}
              className={cn("flex size-11 items-center justify-center rounded-md", onlyFav ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
            >
              <Star className="size-3.5" fill={onlyFav ? "currentColor" : "none"} />
            </button>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/*,.svg"
            multiple
            className="hidden"
            onChange={(e) => {
              void upload(e.target.files);
              e.target.value = "";
            }}
          />
          {hint ? <p className="text-2xs text-muted">{hint}</p> : null}
          {list.length ? (
            <ul className="grid grid-cols-2 gap-1.5">
              {list.map((a) => (
                <li key={a.id} className="group relative overflow-hidden rounded-md border border-border bg-elevated">
                  <button
                    type="button"
                    data-testid={`asset-place-${a.id}`}
                    className="flex aspect-square w-full items-center justify-center p-2"
                    onClick={() => useEditor.getState().dispatch({ op: "addImage", asset: a }, "canvas")}
                    title="放到畫布"
                  >
                    <img src={a.preview} alt="" className="max-h-full max-w-full object-contain" />
                  </button>
                  <div className="flex items-center gap-1 px-1.5 pb-1.5">
                    <p className="min-w-0 flex-1 truncate text-micro text-muted">{a.name}</p>
                    <button
                      type="button"
                      aria-label={a.favorite ? "取消收藏" : "收藏"}
                      onClick={() => useEditor.getState().dispatch({ op: "updateAsset", id: a.id, patch: { favorite: !a.favorite } }, "canvas")}
                      className="flex size-8 items-center justify-center text-subtle hover:text-fg"
                    >
                      <Star className="size-3" fill={a.favorite ? "currentColor" : "none"} />
                    </button>
                    <button
                      type="button"
                      aria-label="刪除素材"
                      data-testid={`asset-delete-${a.id}`}
                      onClick={() => useEditor.getState().dispatch({ op: "deleteAsset", id: a.id }, "canvas")}
                      className="flex size-8 items-center justify-center text-subtle hover:text-danger"
                    >
                      <Trash2 className="size-3" />
                    </button>
                  </div>
                  <p className="px-1.5 pb-1.5 text-micro text-subtle">{a.sourceLabel ?? sourceLabel(a.source)}</p>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm leading-relaxed text-muted" data-testid="assets-empty">
              {onlyFav ? "尚未收藏素材。" : "尚未匯入圖片。拖到畫布或點上傳。沒有外部圖庫或網址匯入。"}
            </p>
          )}
        </>
      ) : (
        <ul className="grid grid-cols-4 gap-1">
          {icons.map((icon) => (
            <li key={icon.id}>
              <button
                type="button"
                data-testid={`icon-${icon.id}`}
                title={icon.name}
                onClick={() => useEditor.getState().placeIcon(icon.id)}
                className="flex h-11 w-full flex-col items-center justify-center rounded-md hover:bg-elevated"
              >
                <span className="size-5 text-fg" dangerouslySetInnerHTML={{ __html: icon.svg }} />
              </button>
            </li>
          ))}
          {!icons.length ? <p className="col-span-4 text-sm text-muted">沒有符合的圖示。</p> : null}
        </ul>
      )}
      {tab === "icons" ? <p className="text-micro text-subtle">內建線稿圖示，共 {ICON_CATALOG.length} 個，可在屬性裡改色。</p> : null}
    </div>
  );
}
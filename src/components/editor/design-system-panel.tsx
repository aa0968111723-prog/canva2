import { useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { TOKEN_KIND_LABEL, TOKEN_KINDS, formatTokenPreview, tokenUsages } from "@/lib/design/tokens";
import { styleUsages } from "@/lib/design/styles";
import { TEMPLATE_LIST, type TemplateId } from "@/lib/design/templates";
import { CONSTRAINT_H, CONSTRAINT_V } from "@/lib/design/constraints";
import { parseTypeValue } from "@/lib/design/color";
import { selectedObjects } from "@/lib/editor/arrange";
import { useEditor } from "@/lib/editor/store";
import { componentImpact, isComponentInstance, isMainInstance } from "@/lib/design/components";
import type { ComponentDef, Constraints, DesignToken, TokenKind, VecObj } from "@/lib/documents/types";
import { cn } from "@/lib/utils";

export function DesignSystemPanel() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  if (!doc) return <p className="text-sm text-muted">文件載入中…</p>;
  const obj = ids[0] ? selectedObjects(doc, ids)[0] : null;
  return (
    <div className="flex flex-col gap-6" data-testid="design-system">
      <BrandPalette />
      <TokenSection />
      <StyleSection />
      <ComponentSection />
      <TemplateSection />
      {obj ? <ConstraintSection /> : null}
      <FromSelection />
    </div>
  );
}

function BrandPalette() {
  const tokens = useEditor((s) => s.doc?.tokens);
  const colors = (tokens ?? []).filter((t) => t.kind === "color");
  return (
    <section>
      <Head>品牌色板</Head>
      {colors.length ? (
        <div className="grid grid-cols-5 gap-1.5">
          {colors.map((t) => (
            <button
              key={t.id}
              type="button"
              title={t.name}
              data-testid={`token-swatch-${t.id}`}
              className="flex flex-col items-center gap-1"
              onClick={() => applyColorToken(t)}
            >
              <span className="aspect-square w-full rounded-sm border border-border" style={{ background: t.value }} />
              <span className="w-full truncate text-center text-micro text-muted">{t.name}</span>
            </button>
          ))}
        </div>
      ) : (
        <Empty action="加入系統 token" onClick={() => useEditor.getState().dispatch({ op: "ensureSystem" }, "canvas")}>
          這份稿還沒有色板。
        </Empty>
      )}
    </section>
  );
}

function TokenSection() {
  const tokens = useEditor((s) => s.doc?.tokens) ?? [];
  const [kind, setKind] = useState<TokenKind | "all">("all");
  const shown = kind === "all" ? tokens : tokens.filter((t) => t.kind === kind);
  return (
    <section>
      <Head
        extra={
          <button
            type="button"
            className="h-11 px-2 text-2xs text-muted hover:text-fg"
            onClick={() => useEditor.getState().dispatch({ op: "ensureSystem" }, "canvas")}
          >
            補齊系統
          </button>
        }
      >
        Token
      </Head>
      <div className="mb-2 flex flex-wrap gap-1">
        <Chip on={kind === "all"} onClick={() => setKind("all")}>
          全部
        </Chip>
        {TOKEN_KINDS.map((k) => (
          <Chip key={k} on={kind === k} onClick={() => setKind(k)}>
            {TOKEN_KIND_LABEL[k]}
          </Chip>
        ))}
      </div>
      {shown.length ? (
        <ul className="flex flex-col gap-1">
          {shown.map((t) => (
            <TokenRow key={t.id} token={t} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">沒有這個種類的 token。</p>
      )}
      <SaveTokenForm />
    </section>
  );
}

function TokenRow({ token }: { token: DesignToken }) {
  const doc = useEditor((s) => s.doc);
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState(token.value);
  const usages = useMemo(() => (doc ? tokenUsages(doc, token) : []), [doc, token]);
  return (
    <li className="rounded-md bg-elevated/40">
      <button
        type="button"
        data-testid={`token-row-${token.id}`}
        className="flex h-11 w-full items-center gap-2 px-2 text-left"
        onClick={() => {
          if (token.kind === "color") applyColorToken(token);
          else if (token.kind === "font" || token.kind === "type") applyToSelection(token);
          else if (token.kind === "radius" || token.kind === "shadow") applyToSelection(token);
          else setOpen((v) => !v);
        }}
      >
        {token.kind === "color" ? (
          <span className="size-4 shrink-0 rounded-sm border border-border" style={{ background: token.value }} />
        ) : (
          <span className="w-8 shrink-0 font-mono text-micro text-subtle">{TOKEN_KIND_LABEL[token.kind]}</span>
        )}
        <span className="min-w-0 flex-1 truncate text-xs">{token.name}</span>
        <span className="max-w-20 truncate font-mono text-micro text-muted">{formatTokenPreview(token)}</span>
      </button>
      <div className="flex items-center justify-between px-2 pb-2">
        <span className="text-micro text-subtle">{usages.length ? `影響 ${usages.length} 個物件` : "尚未綁定"}</span>
        <button type="button" className="h-8 px-2 text-micro text-muted hover:text-fg" onClick={() => setOpen((v) => !v)}>
          {open ? "收合" : "編輯"}
        </button>
      </div>
      {open ? (
        <div className="flex flex-col gap-2 border-t border-hairline px-2 py-2">
          {usages.length ? (
            <ul className="max-h-24 overflow-y-auto text-micro text-muted">
              {usages.slice(0, 12).map((u) => (
                <li key={u.id}>
                  {u.name} · {u.via === "bind" ? "綁定" : "同值"}
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-micro text-muted">更新後不會改到現有物件，除非選擇同步。</p>
          )}
          {token.kind === "color" ? (
            <input type="color" value={value} onChange={(e) => setValue(e.target.value)} className="h-11 w-full rounded-md border border-border bg-elevated" />
          ) : (
            <input
              value={value}
              onChange={(e) => setValue(e.target.value)}
              className="h-11 rounded-md border border-border bg-elevated px-2 font-mono text-xs"
            />
          )}
          {token.kind === "type" && parseTypeValue(value) ? (
            <p className="font-mono text-micro text-muted">
              {parseTypeValue(value)!.fontSize}px · {parseTypeValue(value)!.fontWeight}
            </p>
          ) : null}
          <div className="flex gap-1">
            <Mini
              onClick={() => {
                const r = useEditor.getState().dispatch(
                  { op: "updateToken", token: { ...token, value }, replaceUsage: true },
                  "canvas",
                );
                if (r.ok) toast.success(`已更新 ${token.name}，影響 ${usages.length} 個物件`);
                else toast.error(r.error?.message ?? "失敗");
                setOpen(false);
              }}
            >
              套用並更新物件
            </Mini>
            <Mini
              onClick={() => {
                useEditor.getState().dispatch({ op: "updateToken", token: { ...token, value }, replaceUsage: false }, "canvas");
                setOpen(false);
              }}
            >
              只改 token
            </Mini>
          </div>
        </div>
      ) : null}
    </li>
  );
}

function SaveTokenForm() {
  const fill = useEditor((s) => s.fill);
  const ids = useEditor((s) => s.selectedIds);
  const color = fill.kind === "solid" ? fill.color : "#161618";
  return (
    <button
      type="button"
      className="mt-2 h-11 w-full rounded-md border border-border text-xs text-fg hover:bg-elevated"
      onClick={() => {
        const st = useEditor.getState();
        const hex = color.replace("#", "");
        st.dispatch(
          { op: "updateToken", token: { id: `color-${hex}`, name: color, kind: "color", value: color }, replaceUsage: false },
          "canvas",
        );
        if (ids.length) {
          const tokId = `color-${hex}`;
          st.dispatch({ op: "applyToken", ids, tokenId: tokId, target: st.colorTarget }, "canvas");
        }
      }}
    >
      從目前填色建立顏色 token
    </button>
  );
}

function StyleSection() {
  const doc = useEditor((s) => s.doc);
  const styles = doc?.styles ?? [];
  const ids = useEditor((s) => s.selectedIds);
  return (
    <section>
      <Head>文字樣式</Head>
      {styles.length ? (
        <ul className="flex flex-col gap-1">
          {styles.map((s) => {
            const n = doc ? styleUsages(doc, s.id).length : 0;
            return (
              <li key={s.id}>
                <button
                  type="button"
                  data-testid={`text-style-${s.id}`}
                  className="flex h-11 w-full items-center justify-between rounded-md px-2 text-left hover:bg-elevated"
                  onClick={() => {
                    if (!ids.length) {
                      toast.message("先選取文字再套用樣式");
                      return;
                    }
                    const r = useEditor.getState().dispatch({ op: "applyStyle", ids, styleId: s.id }, "canvas");
                    if (!r.ok) toast.error(r.error?.message ?? "無法套用");
                  }}
                >
                  <span className="truncate text-xs" style={{ fontFamily: s.fontFamily, fontWeight: s.fontWeight }}>
                    {s.name}
                  </span>
                  <span className="font-mono text-micro text-muted">
                    {s.fontSize} · {n}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="text-sm text-muted">選取文字後可建立樣式。</p>
      )}
    </section>
  );
}

function ComponentSection() {
  const comps = useEditor((s) => s.doc?.components) ?? [];
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  return (
    <section data-testid="component-section">
      <Head>元件</Head>
      {comps.length ? (
        <ul className="flex flex-col gap-2">
          {comps.map((c) => (
            <ComponentCard key={c.id} def={c} selectedIds={ids} />
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted">選取按鈕、卡片或群組後可存成可重用元件。</p>
      )}
      {doc && ids.length ? <CreateFromSelection ids={ids} selected={selectedObjects(doc, ids)[0] ?? null} comps={comps} /> : null}
    </section>
  );
}

function ComponentCard({ def, selectedIds }: { def: ComponentDef; selectedIds: string[] }) {
  const doc = useEditor((s) => s.doc);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(def.name);
  const impact = doc ? componentImpact(doc, def.id) : { instances: [], mains: [], copies: [], count: 0 };
  const thumb = def.thumbnail || def.variants[0]?.thumbnail;
  const selected = doc && selectedIds[0] ? selectedObjects(doc, selectedIds)[0] : null;
  const selectedIsThis = isComponentInstance(selected) && selected.componentId === def.id;
  return (
    <li className="rounded-md border border-hairline p-2" data-testid={`component-card-${def.id}`}>
      <div className="flex items-center gap-2">
        {thumb ? (
          <img src={thumb} alt="" className="size-11 shrink-0 rounded-sm border border-border bg-surface object-cover" />
        ) : (
          <span className="flex size-11 shrink-0 items-center justify-center rounded-sm border border-border bg-surface font-mono text-micro text-subtle">元件</span>
        )}
        <div className="min-w-0 flex-1">
          <input
            aria-label="元件名稱"
            value={name}
            onChange={(e) => setName(e.target.value)}
            onBlur={() => {
              const next = name.trim();
              if (next && next !== def.name) useEditor.getState().dispatch({ op: "updateComponent", componentId: def.id, name: next }, "canvas");
              else setName(def.name);
            }}
            className="h-8 w-full rounded-sm bg-transparent px-1 text-xs font-medium text-fg outline-none"
          />
          <p className="px-1 font-mono text-micro text-subtle">
            {def.variants.length} 變體 · {impact.count} 實例
            {impact.mains.length ? " · 含主元件" : ""}
          </p>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        {def.variants.map((v) => (
          <Chip
            key={v.id}
            on={selectedIsThis && selected.variantId === v.id}
            onClick={() => {
              if (selectedIsThis) {
                useEditor.getState().dispatch({ op: "setVariant", ids: selectedIds, variantId: v.id }, "canvas");
              } else {
                useEditor.getState().dispatch({ op: "instantiateComponent", componentId: def.id, variantId: v.id }, "canvas");
              }
            }}
          >
            {v.name}
          </Chip>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-1">
        <Mini onClick={() => useEditor.getState().dispatch({ op: "instantiateComponent", componentId: def.id }, "canvas")}>
          插入實例
        </Mini>
        <Mini onClick={() => setOpen((v) => !v)}>{open ? "收合" : "詳情"}</Mini>
      </div>
      {open ? (
        <div className="mt-2 flex flex-col gap-1 border-t border-hairline pt-2">
          {impact.instances.length ? (
            <ul className="max-h-28 overflow-y-auto">
              {impact.instances.map((inst) => (
                <li key={inst.id}>
                  <button
                    type="button"
                    className="flex h-9 w-full items-center justify-between rounded-sm px-1 text-left text-2xs hover:bg-elevated"
                    onClick={() => useEditor.getState().select([inst.id])}
                  >
                    <span className="truncate">{inst.name}</span>
                    <span className="font-mono text-micro text-subtle">{inst.componentRole === "main" ? "主" : "實例"}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-2xs text-muted">畫布上還沒有實例。</p>
          )}
          {impact.count ? (
            <Mini
              onClick={() => {
                const r = useEditor.getState().dispatch({ op: "updateComponent", componentId: def.id, sync: true }, "canvas");
                if (r.ok) toast.success(`已同步 ${impact.count} 個實例`);
                else toast.error(r.error?.message ?? "無法同步");
              }}
            >
              同步 {impact.count} 個實例
            </Mini>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function CreateFromSelection({ ids, selected, comps }: { ids: string[]; selected: VecObj | null; comps: ComponentDef[] }) {
  const [name, setName] = useState("");
  const instance = isComponentInstance(selected) ? selected : null;
  return (
    <div className="mt-3 flex flex-col gap-1" data-testid="component-from-selection">
      {instance ? <InstanceActions obj={instance} ids={ids} compact /> : null}
      {!instance ? (
        <>
          <input
            aria-label="新元件名稱"
            placeholder="元件名稱，例如按鈕"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="h-11 rounded-md border border-border bg-elevated px-2 text-xs text-fg outline-none"
          />
          <Mini
            onClick={() => {
              const r = useEditor.getState().dispatch({ op: "createComponent", ids, name: name.trim() || undefined }, "canvas");
              if (!r.ok) toast.error(r.error?.message ?? "無法建立元件");
              else toast.success("已建立主元件，可再插入實例");
              setName("");
            }}
          >
            從選取建立元件
          </Mini>
        </>
      ) : null}
      {comps.length && !instance ? (
        <div className="flex flex-col gap-1">
          {comps.map((c) => (
            <Mini
              key={c.id}
              onClick={() => {
                const r = useEditor.getState().dispatch({ op: "addVariant", componentId: c.id, ids }, "canvas");
                if (!r.ok) toast.error(r.error?.message ?? "無法新增變體");
                else toast.success(`已加入「${c.name}」變體`);
              }}
            >
              新增為「{c.name}」變體
            </Mini>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function InstanceActions({ obj, ids, compact }: { obj: Extract<VecObj, { type: "group" }>; ids: string[]; compact?: boolean }) {
  const doc = useEditor((s) => s.doc);
  const def = doc?.components?.find((c) => c.id === obj.componentId);
  if (!def) return null;
  const impact = doc ? componentImpact(doc, def.id) : { instances: [], mains: [], copies: [], count: 0 };
  const main = isMainInstance(obj);
  return (
    <div className="flex flex-col gap-1" data-testid="instance-actions">
      <p className="text-2xs text-muted">
        {main ? "主元件" : "元件實例"} · {def.name}
        {obj.variantId ? ` / ${def.variants.find((v) => v.id === obj.variantId)?.name ?? obj.variantId}` : ""}
      </p>
      <div className="flex flex-wrap gap-1">
        {def.variants.map((v) => (
          <Chip
            key={v.id}
            on={obj.variantId === v.id}
            onClick={() => useEditor.getState().dispatch({ op: "setVariant", ids, variantId: v.id }, "canvas")}
          >
            {v.name}
          </Chip>
        ))}
      </div>
      <Mini
        onClick={() => {
          const r = useEditor.getState().dispatch(
            { op: "updateComponent", componentId: def.id, instanceId: obj.id, variantId: obj.variantId, sync: false },
            "canvas",
          );
          if (!r.ok) toast.error(r.error?.message ?? "無法寫回");
          else toast.success("已寫回主元件，其他實例尚未同步");
        }}
      >
        {main ? "更新主元件定義" : "把此實例寫回主元件"}
      </Mini>
      <Mini
        onClick={() => {
          const r = useEditor.getState().dispatch(
            { op: "updateComponent", componentId: def.id, instanceId: obj.id, variantId: obj.variantId, sync: true },
            "canvas",
          );
          if (!r.ok) toast.error(r.error?.message ?? "無法同步");
          else toast.success(`已同步 ${impact.count} 個實例`);
        }}
      >
        寫回並同步 {impact.count} 個實例
      </Mini>
      <Mini
        onClick={() => {
          const r = useEditor.getState().dispatch({ op: "detachInstance", ids }, "canvas");
          if (!r.ok) toast.error(r.error?.message ?? "無法解除");
          else toast.success("已解除連結，可獨立編輯");
        }}
      >
        解除連結
      </Mini>
      {compact ? null : (
        <p className="text-micro leading-relaxed text-subtle">代理同步實例前會先出現預覽，需你核准才會改到全部實例。</p>
      )}
    </div>
  );
}

function TemplateSection() {
  return (
    <section>
      <Head>插入版型</Head>
      <div className="grid grid-cols-2 gap-1.5">
        {TEMPLATE_LIST.map((t) => (
          <button
            key={t.id}
            type="button"
            data-testid={`insert-template-${t.id}`}
            className="flex h-16 flex-col items-start justify-center rounded-md border border-border px-2.5 text-left hover:bg-elevated"
            onClick={() => {
              const r = useEditor.getState().dispatch({ op: "insertTemplate", template: t.id as TemplateId }, "canvas");
              if (!r.ok) toast.error(r.error?.message ?? "無法插入");
              else toast.success(`已插入${t.name}`);
            }}
          >
            <span className="text-xs font-medium">{t.name}</span>
            <span className="text-micro text-muted">{t.hint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}

function ConstraintSection() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  if (!doc || !ids.length) return null;
  const obj = selectedObjects(doc, ids)[0];
  if (!obj) return null;
  const c: Constraints = obj.constraints ?? { horizontal: "left", vertical: "top" };
  const set = (patch: Partial<Constraints>) => {
    useEditor.getState().dispatch({ op: "setConstraints", ids, constraints: { ...c, ...patch } }, "canvas");
  };
  return (
    <section>
      <Head>約束</Head>
      <p className="mb-2 text-micro text-muted">畫板改變尺寸時，物件跟著哪一邊。</p>
      <p className="mb-1 text-micro text-subtle">水平</p>
      <div className="mb-2 flex flex-wrap gap-1">
        {CONSTRAINT_H.map((h) => (
          <Chip key={h.id} on={c.horizontal === h.id} onClick={() => set({ horizontal: h.id })}>
            {h.label}
          </Chip>
        ))}
      </div>
      <p className="mb-1 text-micro text-subtle">垂直</p>
      <div className="flex flex-wrap gap-1">
        {CONSTRAINT_V.map((v) => (
          <Chip key={v.id} on={c.vertical === v.id} onClick={() => set({ vertical: v.id })}>
            {v.label}
          </Chip>
        ))}
      </div>
    </section>
  );
}

function FromSelection() {
  const doc = useEditor((s) => s.doc);
  const ids = useEditor((s) => s.selectedIds);
  if (!doc || !ids.length) return null;
  const obj = selectedObjects(doc, ids)[0];
  if (obj?.type !== "text") return null;
  return (
    <section>
      <Head>從選取</Head>
      <Mini
        onClick={() => {
          const r = useEditor.getState().dispatch({ op: "createStyle", objectId: obj.id }, "canvas");
          if (!r.ok) toast.error(r.error?.message ?? "無法建立樣式");
          else toast.success("已建立文字樣式");
        }}
      >
        建立文字樣式
      </Mini>
    </section>
  );
}

function applyColorToken(t: DesignToken) {
  const st = useEditor.getState();
  if (!st.selectedIds.length) {
    if (t.kind === "color") st.setFill({ kind: "solid", color: t.value, opacity: 1 });
    return;
  }
  const r = st.dispatch({ op: "applyToken", ids: st.selectedIds, tokenId: t.id, target: st.colorTarget }, "canvas");
  if (!r.ok) toast.error(r.error?.message ?? "無法套用");
}

function applyToSelection(t: DesignToken) {
  const st = useEditor.getState();
  if (!st.selectedIds.length) {
    toast.message("先選取物件");
    return;
  }
  const r = st.dispatch({ op: "applyToken", ids: st.selectedIds, tokenId: t.id, target: "auto" }, "canvas");
  if (!r.ok) toast.error(r.error?.message ?? "無法套用");
}

function Head({ children, extra }: { children: ReactNode; extra?: ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between">
      <p className="text-2xs font-medium tracking-wider text-subtle uppercase">{children}</p>
      {extra}
    </div>
  );
}

function Chip({ on, onClick, children }: { on?: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn("h-11 rounded-sm px-2 text-2xs", on ? "bg-elevated text-fg" : "text-muted hover:bg-elevated")}
    >
      {children}
    </button>
  );
}

function Mini({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} className="h-11 rounded-md bg-elevated px-3 text-2xs text-fg hover:bg-elevated/80">
      {children}
    </button>
  );
}

function Empty({ children, action, onClick }: { children: ReactNode; action: string; onClick: () => void }) {
  return (
    <div className="rounded-md border border-dashed border-border px-3 py-4">
      <p className="text-sm text-muted">{children}</p>
      <button type="button" onClick={onClick} className="mt-2 h-11 text-xs text-fg underline">
        {action}
      </button>
    </div>
  );
}

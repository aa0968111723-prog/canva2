import type { Persona } from "@/lib/documents/types";
import { cn } from "@/lib/utils";

const ITEMS: { id: Persona; label: string }[] = [
  { id: "vector", label: "向量" },
  { id: "pixel", label: "像素" },
  { id: "export", label: "匯出" },
];

export function PersonaSwitch({ value, onChange }: { value: Persona; onChange: (p: Persona) => void }) {
  return (
    <div className="flex h-9 shrink-0 rounded-md bg-elevated p-0.5" data-testid="persona-switch">
      {ITEMS.map((it) => (
        <button
          key={it.id}
          type="button"
          data-testid={`persona-${it.id}`}
          onClick={() => onChange(it.id)}
          className={cn(
            "h-8 rounded-sm px-2.5 text-xs font-medium",
            value === it.id ? "bg-surface text-fg" : "text-muted hover:text-fg",
          )}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

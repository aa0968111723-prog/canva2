import type { InspectTab } from "@/components/editor/inspector";
import { Inspector } from "@/components/editor/inspector";

export function CommandSheet({
  tab,
  onTab,
  onClose,
}: {
  tab: InspectTab;
  onTab: (t: InspectTab) => void;
  onClose: () => void;
}) {
  return (
    <div
      className="flex max-h-[42dvh] shrink-0 flex-col overflow-y-auto border-t border-border bg-panel"
      data-testid="command-sheet"
    >
      <div className="sticky top-0 z-10 flex shrink-0 justify-center bg-panel pt-1">
        <button
          type="button"
          aria-label="關閉檢查器"
          title="關閉檢查器"
          onClick={onClose}
          className="flex h-11 w-24 items-center justify-center rounded-full"
          data-testid="command-sheet-handle"
        >
          <span className="block h-1 w-10 rounded-full bg-border" />
        </button>
      </div>
      <Inspector tab={tab} onTab={onTab} onClose={onClose} variant="sheet" />
    </div>
  );
}

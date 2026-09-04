import type { Persona, ToolId } from "@/lib/documents/types";
import { TOOL_LABEL, toolsInPersona } from "@/lib/editor/catalog";

export type HotkeyAction =
  | { kind: "tool"; tool: ToolId }
  | { kind: "undo" }
  | { kind: "redo" }
  | { kind: "duplicate" }
  | { kind: "group" }
  | { kind: "ungroup" }
  | { kind: "copy" }
  | { kind: "paste" }
  | { kind: "cut" }
  | { kind: "selectAll" }
  | { kind: "bringFront" }
  | { kind: "sendBack" }
  | { kind: "nudgeZ"; dir: -1 | 1 }
  | { kind: "delete" }
  | { kind: "escape" }
  | { kind: "nudge"; dx: number; dy: number }
  | { kind: "fit" }
  | { kind: "zoom100" }
  | { kind: "zoomSelection" }
  | { kind: "zoomIn" }
  | { kind: "zoomOut" }
  | { kind: "help" }
  | { kind: "palette" }
  | { kind: "flip"; axis: "h" | "v" }
  | { kind: "preview" }
  | { kind: "editText" };

export type KeyLike = {
  key: string;
  code: string;
  metaKey: boolean;
  ctrlKey: boolean;
  shiftKey: boolean;
  altKey: boolean;
};

const VECTOR_TOOL_KEYS: Record<string, ToolId> = {
  v: "move",
  n: "node",
  r: "rect",
  o: "ellipse",
  l: "line",
  t: "text",
  p: "pen",
  y: "pencil",
  g: "gradient",
  i: "fill",
  u: "polygon",
  s: "star",
};

const PIXEL_TOOL_KEYS: Record<string, ToolId> = {
  v: "move",
  m: "marquee",
  l: "lasso",
  b: "brush",
  y: "pixel-pencil",
  e: "eraser",
  i: "fill",
};

const EXPORT_TOOL_KEYS: Record<string, ToolId> = {
  v: "move",
  s: "slice",
};

function toolKeys(persona: Persona): Record<string, ToolId> {
  if (persona === "pixel") return PIXEL_TOOL_KEYS;
  if (persona === "export") return EXPORT_TOOL_KEYS;
  return VECTOR_TOOL_KEYS;
}

export function toolShortcutLabel(tool: ToolId, persona: Persona) {
  const hit = Object.entries(toolKeys(persona)).find(([, id]) => id === tool);
  return hit ? hit[0]!.toUpperCase() : null;
}

export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
}

export function matchHotkey(e: KeyLike, persona: Persona): HotkeyAction | null {
  const cmd = e.metaKey || e.ctrlKey;
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const code = e.code;

  if (cmd && key === "k") return { kind: "palette" };
  if (cmd && key === "/") return { kind: "help" };
  if (cmd && key === "z") return e.shiftKey ? { kind: "redo" } : { kind: "undo" };
  if (cmd && key === "d") return { kind: "duplicate" };
  if (cmd && key === "g") return e.shiftKey ? { kind: "ungroup" } : { kind: "group" };
  if (cmd && key === "c") return { kind: "copy" };
  if (cmd && key === "v") return { kind: "paste" };
  if (cmd && key === "x") return { kind: "cut" };
  if (cmd && key === "a") return { kind: "selectAll" };
  if (cmd && (key === "]" || code === "BracketRight")) return { kind: "bringFront" };
  if (cmd && (key === "[" || code === "BracketLeft")) return { kind: "sendBack" };
  if (cmd && (key === "=" || key === "+")) return { kind: "zoomIn" };
  if (cmd && key === "-") return { kind: "zoomOut" };
  if (cmd && key === "0") return { kind: "fit" };
  if (cmd && key === "1") return { kind: "zoom100" };
  if (cmd && key === "2") return { kind: "zoomSelection" };
  if (cmd && key === "\\") return { kind: "preview" };
  if (cmd) return null;

  if (key === "arrowleft" || key === "ArrowLeft") return { kind: "nudge", dx: e.shiftKey ? -10 : -1, dy: 0 };
  if (key === "arrowright" || key === "ArrowRight") return { kind: "nudge", dx: e.shiftKey ? 10 : 1, dy: 0 };
  if (key === "arrowup" || key === "ArrowUp") return { kind: "nudge", dx: 0, dy: e.shiftKey ? -10 : -1 };
  if (key === "arrowdown" || key === "ArrowDown") return { kind: "nudge", dx: 0, dy: e.shiftKey ? 10 : 1 };
  if (key === "delete" || key === "backspace" || key === "Backspace" || key === "Delete") return { kind: "delete" };
  if (key === "escape" || key === "Escape") return { kind: "escape" };
  if (key === "enter" || key === "Enter") return { kind: "editText" };

  if (e.shiftKey && !e.altKey && key === "h") return { kind: "flip", axis: "h" };
  if (e.shiftKey && !e.altKey && key === "v") return { kind: "flip", axis: "v" };

  if (key === "?" || (code === "Slash" && e.shiftKey)) return { kind: "help" };
  if (key === "/" && !e.shiftKey) return { kind: "palette" };

  if (e.altKey || e.shiftKey) return null;

  if (key === "0") return { kind: "fit" };
  if (key === "1") return { kind: "zoom100" };
  if (key === "2") return { kind: "zoomSelection" };
  if (key === "=" || key === "+") return { kind: "zoomIn" };
  if (key === "-") return { kind: "zoomOut" };
  if (key === "]" || code === "BracketRight") return { kind: "nudgeZ", dir: 1 };
  if (key === "[" || code === "BracketLeft") return { kind: "nudgeZ", dir: -1 };

  const tool = toolKeys(persona)[key];
  if (tool && toolsInPersona(persona).includes(tool)) return { kind: "tool", tool };
  return null;
}

export type ShortcutRow = { keys: string; label: string };

export type ShortcutGroup = { title: string; rows: ShortcutRow[] };

export function shortcutGroups(persona: Persona): ShortcutGroup[] {
  const tools: ShortcutRow[] = Object.entries(toolKeys(persona))
    .filter(([, id]) => toolsInPersona(persona).includes(id))
    .map(([k, id]) => ({ keys: k.toUpperCase(), label: TOOL_LABEL[id] }));
  return [
    { title: "工具", rows: tools },
    {
      title: "編輯",
      rows: [
        { keys: "⌘Z", label: "復原" },
        { keys: "⇧⌘Z", label: "重做" },
        { keys: "⌘D", label: "複製選取" },
        { keys: "⌘C / ⌘V", label: "拷貝／貼上" },
        { keys: "⌘G", label: "群組" },
        { keys: "⇧⌘G", label: "解組" },
        { keys: "⇧H / ⇧V", label: "水平／垂直翻轉" },
        { keys: "[ / ]", label: "下移／上移一層" },
        { keys: "⌘[ / ⌘]", label: "置後／置前" },
        { keys: "Enter", label: "編輯文字" },
        { keys: "⌫", label: "刪除" },
        { keys: "↑↓←→", label: "微移（⇧ 為 10px）" },
      ],
    },
    {
      title: "畫布",
      rows: [
        { keys: "空白鍵拖曳", label: "平移" },
        { keys: "滾輪", label: "縮放" },
        { keys: "0", label: "符合畫面" },
        { keys: "1", label: "100%" },
        { keys: "2", label: "縮放到選取" },
        { keys: "+ / −", label: "放大／縮小" },
        { keys: "?", label: "快捷鍵一覽" },
        { keys: "⌘K", label: "指令搜尋" },
      ],
    },
    {
      title: "手勢",
      rows: [
        { keys: "單指", label: "選取與拖曳" },
        { keys: "雙指", label: "縮放與平移" },
        { keys: "雙擊／雙點", label: "編輯文字" },
        { keys: "長按", label: "物件選單" },
        { keys: "⇧ 點選", label: "加選／減選" },
      ],
    },
  ];
}

export type PaletteItem = {
  id: string;
  label: string;
  hint?: string;
  action: HotkeyAction;
  group: string;
};

export function paletteItems(persona: Persona): PaletteItem[] {
  const tools: PaletteItem[] = toolsInPersona(persona).map((tool) => {
    const key = Object.entries(toolKeys(persona)).find(([, id]) => id === tool)?.[0];
    return {
      id: `tool-${tool}`,
      label: `工具：${TOOL_LABEL[tool]}`,
      hint: key?.toUpperCase(),
      action: { kind: "tool", tool },
      group: "工具",
    };
  });
  const edit: PaletteItem[] = [
    { id: "undo", label: "復原", hint: "⌘Z", action: { kind: "undo" }, group: "編輯" },
    { id: "redo", label: "重做", hint: "⇧⌘Z", action: { kind: "redo" }, group: "編輯" },
    { id: "duplicate", label: "複製選取", hint: "⌘D", action: { kind: "duplicate" }, group: "編輯" },
    { id: "group", label: "群組", hint: "⌘G", action: { kind: "group" }, group: "編輯" },
    { id: "ungroup", label: "解組", hint: "⇧⌘G", action: { kind: "ungroup" }, group: "編輯" },
    { id: "flip-h", label: "水平翻轉", hint: "⇧H", action: { kind: "flip", axis: "h" }, group: "編輯" },
    { id: "flip-v", label: "垂直翻轉", hint: "⇧V", action: { kind: "flip", axis: "v" }, group: "編輯" },
    { id: "front", label: "移到最前", hint: "⌘]", action: { kind: "bringFront" }, group: "編輯" },
    { id: "back", label: "移到最後", hint: "⌘[", action: { kind: "sendBack" }, group: "編輯" },
    { id: "edit-text", label: "編輯文字", hint: "Enter", action: { kind: "editText" }, group: "編輯" },
    { id: "delete", label: "刪除選取", hint: "⌫", action: { kind: "delete" }, group: "編輯" },
  ];
  const view: PaletteItem[] = [
    { id: "fit", label: "符合畫面", hint: "0", action: { kind: "fit" }, group: "畫布" },
    { id: "zoom100", label: "縮放 100%", hint: "1", action: { kind: "zoom100" }, group: "畫布" },
    { id: "zoom-sel", label: "縮放到選取", hint: "2", action: { kind: "zoomSelection" }, group: "畫布" },
    { id: "zoom-in", label: "放大", hint: "+", action: { kind: "zoomIn" }, group: "畫布" },
    { id: "zoom-out", label: "縮小", hint: "−", action: { kind: "zoomOut" }, group: "畫布" },
    { id: "preview", label: "預覽", action: { kind: "preview" }, group: "畫布" },
    { id: "help", label: "快捷鍵一覽", hint: "?", action: { kind: "help" }, group: "畫布" },
  ];
  return [...tools, ...edit, ...view];
}

export function filterPalette(items: PaletteItem[], query: string) {
  const q = query.trim().toLowerCase();
  if (!q) return items;
  return items.filter((item) => item.label.toLowerCase().includes(q) || (item.hint ?? "").toLowerCase().includes(q));
}

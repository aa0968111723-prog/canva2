import type { HotkeyAction } from "@/lib/editor/shortcuts";
import { toolsInPersona } from "@/lib/editor/catalog";
import { useEditor } from "@/lib/editor/store";
import { findObject } from "@/lib/commands/walk";

function hostSize() {
  if (typeof document === "undefined") return null;
  const el = document.querySelector("[data-canvas-host]");
  const r = el?.getBoundingClientRect();
  if (!r || r.width < 8 || r.height < 8) return null;
  return { w: r.width, h: r.height };
}

export function runHotkey(action: HotkeyAction) {
  const st = useEditor.getState();
  switch (action.kind) {
    case "tool":
      if (toolsInPersona(st.persona).includes(action.tool)) st.setTool(action.tool);
      return;
    case "undo":
      st.undo();
      return;
    case "redo":
      st.redo();
      return;
    case "duplicate":
      st.duplicateSelection();
      return;
    case "group":
      st.groupSelection();
      return;
    case "ungroup":
      st.ungroupSelection();
      return;
    case "copy":
      st.copySelection();
      return;
    case "paste":
      st.pasteClipboard();
      return;
    case "cut":
      st.cutSelection();
      return;
    case "selectAll":
      st.selectAll();
      return;
    case "bringFront":
      st.bringToFront();
      return;
    case "sendBack":
      st.sendToBack();
      return;
    case "nudgeZ":
      st.nudgeZ(action.dir);
      return;
    case "delete":
      st.deleteSelection();
      return;
    case "escape":
      if (st.paletteOpen) {
        st.setPaletteOpen(false);
        return;
      }
      if (st.helpOpen) {
        st.setHelpOpen(false);
        return;
      }
      if (st.preview) st.setPreview(false);
      else if (st.editingTextId) st.setEditingText(null);
      else st.select([]);
      return;
    case "nudge":
      st.nudgeSelection(action.dx, action.dy);
      return;
    case "fit": {
      const size = hostSize();
      if (size) st.fit(size.w, size.h, size.w < 720);
      return;
    }
    case "zoom100": {
      const size = hostSize();
      if (!size) {
        st.setView({ zoom: 1 });
        return;
      }
      st.zoomBy(1 / st.zoom, size.w, size.h);
      return;
    }
    case "zoomSelection": {
      const size = hostSize();
      if (size) st.fitSelection(size.w, size.h);
      return;
    }
    case "zoomIn": {
      const size = hostSize();
      if (size) st.zoomBy(1.12, size.w, size.h);
      return;
    }
    case "zoomOut": {
      const size = hostSize();
      if (size) st.zoomBy(1 / 1.12, size.w, size.h);
      return;
    }
    case "help":
      st.setHelpOpen(!st.helpOpen);
      return;
    case "palette":
      st.setPaletteOpen(!st.paletteOpen);
      return;
    case "flip":
      st.flipSelection(action.axis);
      return;
    case "preview":
      st.setPreview(!st.preview);
      return;
    case "editText": {
      const id = st.selectedIds[0];
      if (!id || st.selectedIds.length !== 1 || !st.doc) return;
      const hit = findObject(st.doc, id);
      if (hit?.obj.type === "text" && !hit.obj.locked) st.setEditingText(hit.obj.id);
      return;
    }
  }
}

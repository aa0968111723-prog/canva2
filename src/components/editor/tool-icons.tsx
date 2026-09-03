import type { ToolId } from "@/lib/documents/types";
import {
  Circle,
  Crop,
  Eraser,
  Lasso,
  Minus,
  MousePointer2,
  PaintBucket,
  PenTool,
  Pencil,
  Pentagon,
  Square,
  Star,
  Type,
  Brush,
  Pipette,
  Scaling,
  Slice,
} from "lucide-react";

export function ToolGlyph({ id, className = "size-4" }: { id: ToolId; className?: string }) {
  const props = { className, strokeWidth: 1.6 };
  switch (id) {
    case "move":
      return <MousePointer2 {...props} />;
    case "node":
      return <Scaling {...props} />;
    case "pen":
      return <PenTool {...props} />;
    case "pencil":
      return <Pencil {...props} />;
    case "rect":
      return <Square {...props} />;
    case "ellipse":
      return <Circle {...props} />;
    case "polygon":
      return <Pentagon {...props} />;
    case "star":
      return <Star {...props} />;
    case "line":
      return <Minus {...props} />;
    case "text":
      return <Type {...props} />;
    case "gradient":
      return <Pipette {...props} />;
    case "fill":
      return <PaintBucket {...props} />;
    case "brush":
      return <Brush {...props} />;
    case "pixel-pencil":
      return <Pencil {...props} />;
    case "eraser":
      return <Eraser {...props} />;
    case "marquee":
      return <Square {...props} />;
    case "lasso":
      return <Lasso {...props} />;
    case "crop":
      return <Crop {...props} />;
    case "slice":
      return <Slice {...props} />;
    default:
      return <MousePointer2 {...props} />;
  }
}

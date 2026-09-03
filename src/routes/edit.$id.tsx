import { createFileRoute } from "@tanstack/react-router";
import { EditorShell } from "@/components/editor/editor-shell";

export const Route = createFileRoute("/edit/$id")({
  component: EditPage,
});

function EditPage() {
  const { id } = Route.useParams();
  return <EditorShell docId={id} />;
}

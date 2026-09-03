import { createFileRoute } from "@tanstack/react-router";
import { exportFrame } from "@/lib/documents/artboards";
import { applyBindings, artboardToSvg } from "@/lib/editor/svg";
import { fetchPublication } from "@/lib/publish/actions";

export const Route = createFileRoute("/embed/$id")({
  ssr: true,
  validateSearch: (s: Record<string, unknown>) => s as Record<string, string>,
  loader: async ({ params }) => {
    try {
      const pub = await fetchPublication({ data: { id: params.id } });
      return { pub };
    } catch {
      return { pub: null };
    }
  },
  component: EmbedPage,
});

function EmbedPage() {
  const { pub } = Route.useLoaderData();
  const search = Route.useSearch();
  if (!pub) {
    return (
      <main className="grid min-h-dvh place-items-center bg-paste px-6 text-center text-fg">
        <p className="text-sm text-muted">找不到這份內嵌稿</p>
      </main>
    );
  }
  const vars: Record<string, string> = {};
  for (const [k, v] of Object.entries(search)) {
    if (typeof v === "string" && k !== "board") vars[k] = v;
  }
  const live = applyBindings(pub.doc, vars);
  const boardName = typeof search.board === "string" ? search.board : null;
  const ab =
    (boardName && live.artboards?.find((a) => a.name === boardName || a.id === boardName)) ||
    live.artboards?.[0] ||
    null;
  const svg = artboardToSvg(live, ab?.id ?? null);
  const frame = exportFrame(live, ab?.id ?? null);
  return (
    <main className="grid min-h-dvh place-items-center bg-paste p-0">
      <div
        className="max-w-full overflow-hidden"
        style={{ width: frame.width, height: frame.height, maxWidth: "100%" }}
        data-testid="embed-frame"
        dangerouslySetInnerHTML={{ __html: svg.replace(/^<\?xml[^>]*>/, "") }}
      />
    </main>
  );
}

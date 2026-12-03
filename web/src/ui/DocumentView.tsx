// Scrollable stack of rendered pages.

import type { RefObject } from "react";
import { useEditorStore } from "../editor/store";
import { PageView } from "./PageView";

interface DocumentViewProps {
  scrollRef: RefObject<HTMLDivElement | null>;
}

export function DocumentView({ scrollRef }: DocumentViewProps) {
  const doc = useEditorStore((state) => state.doc);
  const pages = useEditorStore((state) => state.pages);
  const zoom = useEditorStore((state) => state.zoom);

  if (!doc) return null;

  return (
    <div className="document-scroll" ref={scrollRef} data-testid="document-scroll">
      <div className="pages">
        {pages.map((page) => (
          <PageView key={page.index} doc={doc} meta={page} zoom={zoom} />
        ))}
      </div>
    </div>
  );
}

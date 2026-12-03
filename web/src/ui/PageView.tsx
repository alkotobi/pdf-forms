// Render one PDF page and host the editor overlay on top of it.

import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
} from "react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { useEditorStore } from "../editor/store";
import { clamp01, clampRect, normalizeRect } from "../editor/geometry";
import type { PageMeta, Point, Rect } from "../editor/types";
import { FieldBox } from "./FieldBox";

interface PageViewProps {
  doc: PDFDocumentProxy;
  meta: PageMeta;
  zoom: number;
}

export function PageView({ doc, meta, zoom }: PageViewProps) {
  const tool = useEditorStore((state) => state.tool);
  const fields = useEditorStore((state) => state.fields);
  const selectedId = useEditorStore((state) => state.selectedId);
  const selectedPage = useEditorStore((state) => state.selectedPage);
  const pageStyle = useEditorStore((state) => state.pageStyles[meta.index]);
  const selectPage = useEditorStore((state) => state.selectPage);
  const addTextField = useEditorStore((state) => state.addTextField);
  const backgroundImage = pageStyle?.backgroundImage;
  const backgroundUrl = useMemo(() => {
    if (!backgroundImage) return null;
    return URL.createObjectURL(
      new Blob([backgroundImage.bytes.slice().buffer], { type: backgroundImage.mimeType }),
    );
  }, [backgroundImage]);

  useEffect(() => {
    return () => {
      if (backgroundUrl) URL.revokeObjectURL(backgroundUrl);
    };
  }, [backgroundUrl]);

  const pageFields = useMemo(
    () => fields.filter((field) => field.page === meta.index),
    [fields, meta.index],
  );

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const createRef = useRef<Point | null>(null);
  const [draft, setDraft] = useState<Rect | null>(null);
  const [renderError, setRenderError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    let task: { cancel(): void; promise: Promise<void> } | null = null;

    async function render() {
      const canvas = canvasRef.current;
      if (!canvas) return;

      const page = await doc.getPage(meta.index + 1);
      if (cancelled) return;

      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: zoom * dpr });
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      canvas.style.width = `${meta.width * zoom}px`;
      canvas.style.height = `${meta.height * zoom}px`;

      if (!canvas.getContext("2d")) {
        setRenderError("Canvas 2D is not available");
        return;
      }

      // Keep the canvas transparent so the page background color/image on the
      // surface behind it shows through immediately.
      task = page.render({ canvas, viewport, background: "rgba(0,0,0,0)" });
      try {
        await task.promise;
      } catch (error) {
        if (!cancelled) {
          setRenderError(error instanceof Error ? error.message : String(error));
        }
      }
    }

    void render();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [doc, meta, zoom]);

  function toNormalized(event: ReactPointerEvent<HTMLElement>): Point {
    const bounds = overlayRef.current?.getBoundingClientRect();
    if (!bounds || bounds.width === 0 || bounds.height === 0) {
      return { x: 0, y: 0 };
    }
    return {
      x: clamp01((event.clientX - bounds.left) / bounds.width),
      y: clamp01((event.clientY - bounds.top) / bounds.height),
    };
  }

  function onOverlayPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.target !== overlayRef.current) return;

    if (tool === "select") {
      selectPage(meta.index);
      return;
    }
    if (tool !== "text") return;

    const point = toNormalized(event);
    overlayRef.current?.setPointerCapture(event.pointerId);
    createRef.current = point;
    setDraft({ x: point.x, y: point.y, w: 0, h: 0 });
  }

  function onOverlayPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    if (!createRef.current) return;
    setDraft(normalizeRect(createRef.current, toNormalized(event)));
  }

  function onOverlayPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    if (!createRef.current) return;

    const end = toNormalized(event);
    let rect = normalizeRect(createRef.current, end);
    if (rect.w < 0.02 || rect.h < 0.008) {
      const width = 0.3;
      const height = 0.035;
      rect = clampRect({
        x: Math.min(Math.max(createRef.current.x - width / 2, 0), 1 - width),
        y: Math.min(Math.max(createRef.current.y - height / 2, 0), 1 - height),
        w: width,
        h: height,
      });
    }

    addTextField(meta.index, rect);
    createRef.current = null;
    setDraft(null);
  }

  const surfaceStyle: CSSProperties = {
    width: `${meta.width * zoom}px`,
    height: `${meta.height * zoom}px`,
    backgroundColor: pageStyle?.backgroundColor ?? "#ffffff",
  };
  if (backgroundUrl) {
    surfaceStyle.backgroundImage = `url(${backgroundUrl})`;
    surfaceStyle.backgroundSize = "100% 100%";
    surfaceStyle.backgroundPosition = "center";
    surfaceStyle.backgroundRepeat = "no-repeat";
  }
  const pageSelected = selectedId === null && selectedPage === meta.index;

  return (
    <figure className="page" data-testid={`page-${meta.index + 1}`}>
      <div className={`page-surface${pageSelected ? " is-selected" : ""}`} style={surfaceStyle}>
        <canvas ref={canvasRef} className="page-canvas" />
        <div
          ref={overlayRef}
          className={`page-overlay tool-${tool}`}
          data-testid={`page-overlay-${meta.index + 1}`}
          onPointerDown={onOverlayPointerDown}
          onPointerMove={onOverlayPointerMove}
          onPointerUp={onOverlayPointerUp}
          onPointerCancel={onOverlayPointerUp}
        >
          {pageFields.map((field) => (
            <FieldBox key={field.id} field={field} selected={field.id === selectedId} />
          ))}
          {draft ? (
            <div
              className="field-draft"
              style={{
                left: `${draft.x * 100}%`,
                top: `${draft.y * 100}%`,
                width: `${draft.w * 100}%`,
                height: `${draft.h * 100}%`,
              }}
            />
          ) : null}
        </div>
      </div>
      {renderError ? <figcaption className="page-error">{renderError}</figcaption> : null}
      <figcaption className="page-number">Page {meta.index + 1}</figcaption>
    </figure>
  );
}

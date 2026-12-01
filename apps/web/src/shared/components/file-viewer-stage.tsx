import { useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from '../ui/utils';
import type { PdfFile } from './file-viewer-pdf';
import { applyLayout, type FileLayout, type FileRotation } from './file-viewer-zoom';

// INV-105: the file itself on the screen. The size comes from the CSS variables of the theme (file-view-box,
// file-view-item) set through a ref; the rotation of an image is a class of the Tailwind scale; a PDF page is drawn
// already turned by pdf.js.

const ROTATE: Record<FileRotation, string> = { 0: 'rotate-0', 90: 'rotate-90', 180: 'rotate-180', 270: 'rotate-270' };

export type FileStageContent =
  | { readonly kind: 'image'; readonly url: string }
  | { readonly kind: 'pdf'; readonly pdf: PdfFile; readonly pageNumber: number };

interface FileViewerStageProps {
  readonly content: FileStageContent;
  readonly layout: FileLayout;
  readonly rotation: FileRotation;
  /** What a screen reader hears for the file: its name. */
  readonly label: string;
}

export function FileViewerStage({ content, layout, rotation, label }: FileViewerStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);

  // The parent keeps `layout` the same object while the numbers stay the same (useMemo).
  useLayoutEffect(() => {
    if (stageRef.current !== null) applyLayout(stageRef.current, layout);
  }, [layout]);

  return (
    <div ref={stageRef} className="relative mx-auto shrink-0 file-view-box">
      {content.kind === 'image' ? (
        <img
          src={content.url}
          alt={label}
          className={cn('absolute top-1/2 left-1/2 block -translate-x-1/2 -translate-y-1/2 file-view-item', ROTATE[rotation])}
        />
      ) : (
        <PdfCanvas pdf={content.pdf} pageNumber={content.pageNumber} scale={layout.scale} rotation={rotation} label={label} />
      )}
    </div>
  );
}

interface PdfCanvasProps {
  readonly pdf: PdfFile;
  readonly pageNumber: number;
  readonly scale: number;
  readonly rotation: FileRotation;
  readonly label: string;
}

function PdfCanvas({ pdf, pageNumber, scale, rotation, label }: PdfCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (canvas === null) return;
    const render = pdf.renderPage(pageNumber, canvas, scale, rotation);
    // A render that a newer one cancels rejects; the newer one draws the page.
    render.done.catch(() => undefined);
    return () => render.cancel();
  }, [pdf, pageNumber, scale, rotation]);

  return <canvas ref={canvasRef} role="img" aria-label={label} className="block file-view-box" />;
}

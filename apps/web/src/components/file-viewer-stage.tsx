import { useEffect, useLayoutEffect, useRef } from 'react';
import { cn } from './utils';
import type { PdfFile } from './file-viewer-pdf';
import { applyPlace, type FileMark, type FileRect } from './file-viewer-marks';
import { applyLayout, type FileLayout, type FileRotation } from './file-viewer-zoom';

// The file itself on the screen. The size comes from the CSS variables of the theme (file-view-box,
// file-view-item) set through a ref; the rotation of an image is a class of the Tailwind scale; a PDF page is drawn
// already turned by pdf.js. Over the file stand its marks, each where its rectangle is at this zoom and rotation.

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
  /** The marks that can be shown, each with its rectangle in the box of the file on the screen. */
  readonly marks: readonly PlacedMark[];
  readonly activeMark: string | null;
  readonly onMarkClick: (id: string) => void;
}

export interface PlacedMark {
  readonly mark: FileMark;
  readonly rect: FileRect;
}

export function FileViewerStage({ content, layout, rotation, label, marks, activeMark, onMarkClick }: FileViewerStageProps) {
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
      {marks.map(({ mark, rect }) => (
        <Mark key={mark.id} mark={mark} rect={rect} box={layout.box} active={mark.id === activeMark} onClick={() => onMarkClick(mark.id)} />
      ))}
    </div>
  );
}

// The room a label takes under its mark: a mark this close to the bottom of the file has its label above it.
const LABEL_ROOM = 24;
// About how wide a label is: a letter of its small bold print, its padding, and its largest width (max-w-56).
const LABEL = { letter: 7, padding: 16, most: 224 };

// A mark is a button over its place: under the pointer it shows its outline, the active one keeps it, and one with a
// label is always seen, in the tone of the label. It is not a stop of the Tab key: the screen that gives the marks has
// its own way to each of them (a field of a form). The label stands to the right of its mark, on the same line, where
// print is seldom covered; with no room there (a sum at the right edge of a sheet) it stands under the mark.
function Mark({ mark, rect, box, active, onClick }: PlacedMark & { readonly box: { readonly width: number; readonly height: number }; readonly active: boolean; readonly onClick: () => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (ref.current !== null) applyPlace(ref.current, rect);
  }, [rect]);
  const beside = mark.label !== null && box.width - (rect.x + rect.width) >= Math.min(LABEL.most, mark.label.length * LABEL.letter + LABEL.padding);
  const above = rect.y + rect.height + LABEL_ROOM > box.height;
  const fromLeft = rect.x + rect.width / 2 < box.width / 2;
  return (
    <button
      ref={ref}
      type="button"
      tabIndex={-1}
      aria-label={mark.name}
      aria-current={active ? 'true' : undefined}
      title={mark.name}
      data-mark={mark.id}
      onClick={onClick}
      className={cn(
        'absolute file-view-place cursor-pointer rounded-sm outline-offset-2 outline-solid',
        mark.label === null && 'outline-transparent hover:bg-primary/10 hover:outline-2 hover:outline-primary/60',
        mark.label !== null && (mark.tone === 'error' ? 'bg-destructive/15 outline-2 outline-destructive' : 'bg-warning/15 outline-2 outline-warning'),
        active && 'z-10 bg-primary/10 outline-3 outline-primary hover:outline-3 hover:outline-primary',
      )}
    >
      {mark.label !== null && (
        <span
          className={cn(
            'absolute max-w-56 truncate rounded-sm px-1 text-xs font-semibold',
            beside ? 'top-1/2 left-full ml-2 -translate-y-1/2' : [above ? 'bottom-full mb-1' : 'top-full mt-1', fromLeft ? 'left-0' : 'right-0'],
            mark.tone === 'error' ? 'bg-destructive text-destructive-foreground' : 'bg-warning text-warning-foreground',
          )}
        >
          {mark.label}
        </span>
      )}
    </button>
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

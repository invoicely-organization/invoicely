import { useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { cn } from './utils';
import { useFileContent, type FileContent } from './file-viewer-content';
import { useFileSource, type FileViewerFile } from './file-viewer-source';
import { rectOnScreen, scrollToShow, type FileMark } from './file-viewer-marks';
import { FileViewerStage } from './file-viewer-stage';
import { FileViewerToolbar } from './file-viewer-toolbar';
import {
  DEFAULT_ZOOM_LIMITS,
  layoutFile,
  rotateClockwise,
  zoomIn,
  zoomOut,
  type FileRotation,
  type FileSize,
  type FileZoom,
  type FileZoomLimits,
} from './file-viewer-zoom';
import { PageState } from './page-state';
import { saveBlob } from '../helpers/save-file';
import { t } from '../i18n/t';

// FileViewer shows one file (PDF through pdf.js, JPG, PNG) with zoom, rotation, pages and the
// download of the original. It knows nothing of documents and calls no API: the screen gives the file and a function
// for a fresh signed address. The zoom, the rotation and the page are its own state and start again with a new file.
// The screen may give marks: places of the file (in its pixels at 100%) that are drawn over it at every zoom and can
// be clicked; the active one is kept in sight inside the panel.

export interface FileViewerProps {
  /** null: no file (a document entered by hand), FileViewer says „Няма файл“. */
  readonly file: FileViewerFile | null;
  /** The limits of the zoom; default 50% to 400%. */
  readonly zoomLimits?: FileZoomLimits;
  /** Places of the file to mark; one that is not inside the file is not drawn. */
  readonly marks?: readonly FileMark[];
  /** The id of the mark in hand: outlined, and scrolled into sight when it changes. */
  readonly activeMark?: string | null;
  readonly onMarkClick?: (id: string) => void;
  readonly className?: string;
}

const NO_MARKS: readonly FileMark[] = [];
const ignore = (): void => undefined;

export function FileViewer({ file, zoomLimits = DEFAULT_ZOOM_LIMITS, marks = NO_MARKS, activeMark = null, onMarkClick = ignore, className }: FileViewerProps) {
  if (file === null) {
    return (
      <div className={cn('flex h-full w-full flex-col', className)}>
        <PageState kind="empty" title={t('fileViewer.noFile')} />
      </div>
    );
  }
  return <OpenFile file={file} zoomLimits={zoomLimits} marks={marks} activeMark={activeMark} onMarkClick={onMarkClick} className={className} />;
}

interface ViewState {
  readonly zoom: FileZoom;
  readonly rotation: FileRotation;
  readonly page: number;
}

const START: ViewState = { zoom: { kind: 'fit' }, rotation: 0, page: 1 };

interface OpenFileProps {
  readonly file: FileViewerFile;
  readonly zoomLimits: FileZoomLimits;
  readonly marks: readonly FileMark[];
  readonly activeMark: string | null;
  readonly onMarkClick: (id: string) => void;
  readonly className: string | undefined;
}

function OpenFile({ file, zoomLimits, marks, activeMark, onMarkClick, className }: OpenFileProps) {
  const [view, setView] = useState<ViewState>(START);
  const [current, setCurrent] = useState({ getUrl: file.getUrl, name: file.name });
  if (current.getUrl !== file.getUrl || current.name !== file.name) {
    setCurrent({ getUrl: file.getUrl, name: file.name });
    setView(START);
  }

  const { source, retry } = useFileSource(file.getUrl);
  const content = useFileContent(source.status === 'ready' ? source.blob : null, file.mimeType);
  const status = source.status === 'error' || content.status === 'error' ? 'error' : content.status;

  const scrollRef = useRef<HTMLDivElement>(null);
  const width = useClientWidth(scrollRef);
  const natural = useNaturalSize(content, view.page);
  const layout = useMemo(
    () => (natural === null ? null : layoutFile(natural, view.rotation, view.zoom, width, zoomLimits)),
    [natural, view.rotation, view.zoom, width, zoomLimits],
  );
  const scale = layout?.scale ?? 1;
  const placed = useMemo(
    () =>
      natural === null || layout === null
        ? []
        : marks.flatMap((mark) => {
            const rect = rectOnScreen(mark.rect, natural, layout.scale, view.rotation);
            return rect === null ? [] : [{ mark, rect }];
          }),
    [marks, natural, layout, view.rotation],
  );

  const activeRect = placed.find((one) => one.mark.id === activeMark)?.rect;

  // The active mark comes in sight inside the panel, never by scrolling the page: when another mark becomes the active
  // one, and when the zoom moves it.
  useEffect(() => {
    const panel = scrollRef.current;
    const mark = activeMark === null ? null : (panel?.querySelector(`[data-mark="${CSS.escape(activeMark)}"]`) ?? null);
    if (panel == null || mark === null) return;
    const a = panel.getBoundingClientRect();
    const b = mark.getBoundingClientRect();
    const view = { left: panel.scrollLeft, top: panel.scrollTop, width: panel.clientWidth, height: panel.clientHeight };
    const next = scrollToShow({ x: b.left - a.left + panel.scrollLeft, y: b.top - a.top + panel.scrollTop, width: b.width, height: b.height }, view);
    panel.scrollTo(next);
    // The place of the active mark as numbers: the marks are a new list at every draw of the screen that gives them.
  }, [activeMark, activeRect?.x, activeRect?.y, activeRect?.width, activeRect?.height]);
  const pageCount = content.status === 'ready' && content.kind === 'pdf' ? content.pdf.pageCount : 1;

  const setZoom = (zoom: FileZoom) => setView((v) => ({ ...v, zoom }));
  const goTo = (page: number) => setView((v) => ({ ...v, page: Math.min(pageCount, Math.max(1, page)) }));
  const download = () => {
    if (source.status === 'ready') saveBlob(source.blob, file.name);
  };

  return (
    <div className={cn('flex h-full min-h-0 w-full flex-col gap-2', className)}>
      <FileViewerToolbar
        ready={status === 'ready'}
        canZoomIn={scale < zoomLimits.max}
        canZoomOut={scale > zoomLimits.min}
        pages={pageCount > 1 ? { current: view.page, count: pageCount } : null}
        onFitWidth={() => setZoom({ kind: 'fit' })}
        onActualSize={() => setZoom({ kind: 'scale', scale: 1 })}
        onZoomIn={() => setZoom({ kind: 'scale', scale: zoomIn(scale, zoomLimits) })}
        onZoomOut={() => setZoom({ kind: 'scale', scale: zoomOut(scale, zoomLimits) })}
        onRotate={() => setView((v) => ({ ...v, rotation: rotateClockwise(v.rotation) }))}
        onPreviousPage={() => goTo(view.page - 1)}
        onNextPage={() => goTo(view.page + 1)}
        onDownload={download}
      />
      <div
        ref={scrollRef}
        role="region"
        aria-label={file.name}
        tabIndex={0}
        className="min-h-0 flex-1 overflow-auto rounded-lg bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* The skeleton of PageState comes only after 200 ms, so a fast file does not flash it. */}
        {status === 'loading' && <PageState kind="loading" />}
        {status === 'error' && <PageState kind="error" title={t('fileViewer.loadFailed')} onRetry={retry} />}
        {content.status === 'ready' && layout !== null && (
          <FileViewerStage
            content={content.kind === 'image' ? { kind: 'image', url: content.url } : { kind: 'pdf', pdf: content.pdf, pageNumber: view.page }}
            layout={layout}
            rotation={view.rotation}
            label={file.name}
            marks={placed}
            activeMark={activeMark}
            onMarkClick={onMarkClick}
          />
        )}
      </div>
    </div>
  );
}

/** The width inside the element (without its scroll bar): what „По ширина“ fits. */
function useClientWidth(ref: RefObject<HTMLElement | null>): number {
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    setWidth(element.clientWidth);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return width;
}

/** The size at 100% of the image or of the PDF page on the screen. */
function useNaturalSize(content: FileContent, page: number): FileSize | null {
  const pdf = content.status === 'ready' && content.kind === 'pdf' ? content.pdf : null;
  const [pageSize, setPageSize] = useState<{ pdf: unknown; page: number; size: FileSize } | null>(null);
  useEffect(() => {
    if (pdf === null) return;
    let active = true;
    pdf.pageSize(page).then(
      (size) => {
        if (active) setPageSize({ pdf, page, size });
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, [pdf, page]);
  if (content.status !== 'ready') return null;
  if (content.kind === 'image') return content.natural;
  // Until the new page is measured, the last page keeps its place, so the panel does not jump.
  return pageSize !== null && pageSize.pdf === pdf ? pageSize.size : null;
}


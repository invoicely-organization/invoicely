import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useFileContent } from './file-viewer-content';
import { applyPlace, cropAround, rectOnScreen, type FileRect } from './file-viewer-marks';
import { useFileSource, type FileViewerFile } from './file-viewer-source';
import type { FileSize } from './file-viewer-zoom';
import { Skeleton } from './skeleton';
import { cn } from './utils';

// FileCrop shows a picture (JPG, PNG) in a small place, cut around one rectangle of it at a size that reads: the strip
// of a phone, where the page of a document comes to the field in hand. Without a rectangle, or with one that is not
// inside the picture, it shows the whole picture. It calls no API: the screen gives the file as it gives it to
// FileViewer. The place gives the size (a height and a width from the classes of the screen).

export interface FileCropProps {
  readonly file: FileViewerFile;
  /** In pixels of the picture at 100%; null: the whole picture. */
  readonly rect: FileRect | null;
  readonly className?: string;
}

export function FileCrop({ file, rect, className }: FileCropProps) {
  const boxRef = useRef<HTMLDivElement>(null);
  const imageRef = useRef<HTMLImageElement>(null);
  const markRef = useRef<HTMLSpanElement>(null);
  const view = useSize(boxRef);
  const { source } = useFileSource(file.getUrl);
  const content = useFileContent(source.status === 'ready' ? source.blob : null, file.mimeType);
  const picture = content.status === 'ready' && content.kind === 'image' ? content : null;
  const natural = picture?.natural ?? null;

  const crop = natural === null ? null : cropAround(rect, natural, view);
  const marked = natural === null || crop === null || rect === null ? null : rectOnScreen(rect, natural, crop.scale, 0);

  useLayoutEffect(() => {
    if (natural === null || crop === null) return;
    if (imageRef.current !== null) applyPlace(imageRef.current, { x: crop.x, y: crop.y, width: natural.width * crop.scale, height: natural.height * crop.scale });
    if (markRef.current !== null && marked !== null) applyPlace(markRef.current, { ...marked, x: marked.x + crop.x, y: marked.y + crop.y });
  });

  return (
    <div ref={boxRef} role="img" aria-label={file.name} className={cn('relative overflow-hidden', className)}>
      {picture === null ? (
        <Skeleton className="absolute inset-0" />
      ) : (
        <>
          <img ref={imageRef} src={picture.url} alt="" className="absolute block file-view-place transition-all duration-200 motion-reduce:transition-none" />
          {marked !== null && <span ref={markRef} className="absolute file-view-place rounded-sm outline-3 outline-offset-2 outline-primary outline-solid transition-all duration-200 motion-reduce:transition-none" />}
        </>
      )}
    </div>
  );
}

/** The size inside the element, kept as it changes. */
function useSize(ref: React.RefObject<HTMLElement | null>): FileSize {
  const [size, setSize] = useState<FileSize>({ width: 0, height: 0 });
  useEffect(() => {
    const element = ref.current;
    if (element === null) return;
    const measure = () => setSize((before) => (before.width === element.clientWidth && before.height === element.clientHeight ? before : { width: element.clientWidth, height: element.clientHeight }));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [ref]);
  return size;
}

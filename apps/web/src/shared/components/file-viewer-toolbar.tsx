import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, RotateCwIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import { Button } from '../ui/button';
import { t } from '../../i18n/t';

// INV-105: the buttons of FileViewer. Every button has its text as its name for a screen reader; a button that cannot act
// is disabled (on the first page „Предишна“, at 400% „По-голямо“). The page buttons are there only for more than one page.

export interface FileViewerToolbarProps {
  readonly ready: boolean;
  readonly canZoomIn: boolean;
  readonly canZoomOut: boolean;
  /** null for an image or a PDF of one page: no page buttons then. */
  readonly pages: { readonly current: number; readonly count: number } | null;
  readonly onFitWidth: () => void;
  readonly onActualSize: () => void;
  readonly onZoomIn: () => void;
  readonly onZoomOut: () => void;
  readonly onRotate: () => void;
  readonly onPreviousPage: () => void;
  readonly onNextPage: () => void;
  readonly onDownload: () => void;
}

export function FileViewerToolbar(props: FileViewerToolbarProps) {
  const { ready, pages } = props;
  return (
    <div className="flex flex-wrap items-center gap-1">
      <Button type="button" variant="outline" size="sm" disabled={!ready} onClick={props.onFitWidth}>
        {t('fileViewer.fitWidth')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={!ready} onClick={props.onActualSize}>
        {t('fileViewer.actualSize')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={!ready || !props.canZoomIn} onClick={props.onZoomIn}>
        <ZoomInIcon aria-hidden="true" />
        {t('fileViewer.zoomIn')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={!ready || !props.canZoomOut} onClick={props.onZoomOut}>
        <ZoomOutIcon aria-hidden="true" />
        {t('fileViewer.zoomOut')}
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={!ready} onClick={props.onRotate}>
        <RotateCwIcon aria-hidden="true" />
        {t('fileViewer.rotate')}
      </Button>
      {pages !== null && (
        <div className="flex items-center gap-1">
          <Button type="button" variant="outline" size="sm" disabled={!ready || pages.current <= 1} onClick={props.onPreviousPage}>
            <ChevronLeftIcon aria-hidden="true" />
            {t('fileViewer.previousPage')}
          </Button>
          <span className="px-2 text-sm tabular-nums" aria-live="polite">
            {t('fileViewer.page', { n: pages.current, of: pages.count })}
          </span>
          <Button type="button" variant="outline" size="sm" disabled={!ready || pages.current >= pages.count} onClick={props.onNextPage}>
            {t('fileViewer.nextPage')}
            <ChevronRightIcon aria-hidden="true" />
          </Button>
        </div>
      )}
      <Button type="button" variant="outline" size="sm" className="ml-auto" disabled={!ready} onClick={props.onDownload}>
        <DownloadIcon aria-hidden="true" />
        {t('fileViewer.download')}
      </Button>
    </div>
  );
}

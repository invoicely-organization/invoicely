import type { ComponentProps } from 'react';
import { ChevronLeftIcon, ChevronRightIcon, DownloadIcon, type LucideIcon, MoveHorizontalIcon, RotateCwIcon, ZoomInIcon, ZoomOutIcon } from 'lucide-react';
import { Button } from './button';
import { cn } from './utils';
import { t } from '../i18n/t';

// The buttons of FileViewer. Every button has its text as its name for a screen reader; a button that cannot act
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

// A button of the toolbar: its icon and its text. In a narrow panel (the strip of the picture on a phone) only the icon
// is seen, and the text stays its name for a screen reader and its hint, so the toolbar is one row and the picture
// keeps its height.
function ToolButton({ icon: Icon, label, iconAfter = false, className, ...props }: { readonly icon: LucideIcon; readonly label: string; readonly iconAfter?: boolean } & Omit<ComponentProps<typeof Button>, 'children'>) {
  const text = <span className="sr-only @2xl:not-sr-only">{label}</span>;
  return (
    <Button type="button" variant="outline" size="sm" title={label} className={cn('px-2 @2xl:px-3.5', className)} {...props}>
      {iconAfter && text}
      <Icon aria-hidden="true" />
      {!iconAfter && text}
    </Button>
  );
}

export function FileViewerToolbar(props: FileViewerToolbarProps) {
  const { ready, pages } = props;
  return (
    <div className="@container">
      <div className="flex flex-wrap items-center gap-1">
        <ToolButton icon={MoveHorizontalIcon} label={t('fileViewer.fitWidth')} disabled={!ready} onClick={props.onFitWidth} />
        <Button type="button" variant="outline" size="sm" disabled={!ready} onClick={props.onActualSize}>
          {t('fileViewer.actualSize')}
        </Button>
        <ToolButton icon={ZoomInIcon} label={t('fileViewer.zoomIn')} disabled={!ready || !props.canZoomIn} onClick={props.onZoomIn} />
        <ToolButton icon={ZoomOutIcon} label={t('fileViewer.zoomOut')} disabled={!ready || !props.canZoomOut} onClick={props.onZoomOut} />
        <ToolButton icon={RotateCwIcon} label={t('fileViewer.rotate')} disabled={!ready} onClick={props.onRotate} />
        {pages !== null && (
          <div className="flex items-center gap-1">
            <ToolButton icon={ChevronLeftIcon} label={t('fileViewer.previousPage')} disabled={!ready || pages.current <= 1} onClick={props.onPreviousPage} />
            <span className="px-2 text-sm tabular-nums" aria-live="polite">
              {t('fileViewer.page', { n: pages.current, of: pages.count })}
            </span>
            <ToolButton icon={ChevronRightIcon} label={t('fileViewer.nextPage')} iconAfter disabled={!ready || pages.current >= pages.count} onClick={props.onNextPage} />
          </div>
        )}
        <ToolButton icon={DownloadIcon} label={t('fileViewer.download')} className="ml-auto" disabled={!ready} onClick={props.onDownload} />
      </div>
    </div>
  );
}

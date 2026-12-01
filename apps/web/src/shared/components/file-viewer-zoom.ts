// INV-105: the zoom and the rotation of FileViewer. They are the state of the component and are not kept between files.

/** "По ширина" or a fixed scale (1 is "100%"). */
export type FileZoom = { readonly kind: 'fit' } | { readonly kind: 'scale'; readonly scale: number };

export type FileRotation = 0 | 90 | 180 | 270;

export interface FileZoomLimits {
  /** The smallest scale; default 0.5 (50%). */
  readonly min: number;
  /** The largest scale; default 4 (400%). */
  readonly max: number;
}

export const DEFAULT_ZOOM_LIMITS: FileZoomLimits = { min: 0.5, max: 4 };

const STEPS = [0.5, 0.75, 1, 1.25, 1.5, 2, 2.5, 3, 4];

export function clampScale(scale: number, limits: FileZoomLimits): number {
  return Math.min(limits.max, Math.max(limits.min, scale));
}

/** The next step above the scale, never above the limit. */
export function zoomIn(scale: number, limits: FileZoomLimits): number {
  const next = STEPS.find((s) => s > scale + 1e-6);
  return clampScale(next ?? limits.max, limits);
}

/** The next step below the scale, never below the limit. */
export function zoomOut(scale: number, limits: FileZoomLimits): number {
  const previous = [...STEPS].reverse().find((s) => s < scale - 1e-6);
  return clampScale(previous ?? limits.min, limits);
}

export function rotateClockwise(rotation: FileRotation): FileRotation {
  if (rotation === 0) return 90;
  if (rotation === 90) return 180;
  if (rotation === 180) return 270;
  return 0;
}

export interface FileSize {
  readonly width: number;
  readonly height: number;
}

export interface FileLayout {
  /** The scale in use: the fit to the width, or the chosen one; always within the limits. */
  readonly scale: number;
  /** The box the file takes on the screen, after the rotation. */
  readonly box: FileSize;
  /** The file itself at this scale, before the rotation. */
  readonly item: FileSize;
}

/** Where the file goes: `natural` is its size at 100% before the rotation, `width` the width of the panel. */
export function layoutFile(natural: FileSize, rotation: FileRotation, zoom: FileZoom, width: number, limits: FileZoomLimits): FileLayout {
  const turned = rotation === 90 || rotation === 270;
  const turnedWidth = turned ? natural.height : natural.width;
  const turnedHeight = turned ? natural.width : natural.height;
  const wanted = zoom.kind === 'fit' ? (turnedWidth > 0 && width > 0 ? width / turnedWidth : 1) : zoom.scale;
  const scale = clampScale(wanted, limits);
  return {
    scale,
    box: { width: turnedWidth * scale, height: turnedHeight * scale },
    item: { width: natural.width * scale, height: natural.height * scale },
  };
}

/** Puts the layout on an element as the CSS variables that the classes file-view-box and file-view-item read. */
export function applyLayout(element: HTMLElement, layout: FileLayout): void {
  element.style.setProperty('--file-view-width', `${String(layout.box.width)}px`);
  element.style.setProperty('--file-view-height', `${String(layout.box.height)}px`);
  element.style.setProperty('--file-item-width', `${String(layout.item.width)}px`);
  element.style.setProperty('--file-item-height', `${String(layout.item.height)}px`);
}

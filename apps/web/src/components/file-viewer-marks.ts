import type { FileRotation, FileSize } from './file-viewer-zoom';

// The marks FileViewer draws over a file: where a rectangle of the file is on the screen at a zoom and a rotation,
// the scroll that brings it in sight, and the cut around it that FileCrop shows. A rectangle may come from a model
// (the place of a field of a scanned document), so none is trusted: it is cut to the file, and one that cannot be
// shown is null, never a number that is not one.

/** A rectangle in pixels: of the file at 100% before the rotation, or of the screen. */
export interface FileRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** A place of the file FileViewer marks and a person can click. */
export interface FileMark {
  readonly id: string;
  /** In pixels of the file at 100%, before the rotation. */
  readonly rect: FileRect;
  /** What a screen reader and a pointer hear of the mark. */
  readonly name: string;
  /** A short text shown next to the mark; null: the mark is seen only under the pointer and when it is the active one. */
  readonly label: string | null;
  readonly tone: 'error' | 'warning';
}

/** The part of the rectangle inside a file of the size `natural`; null: nothing of it is inside, or it is not of numbers. */
function inside(rect: FileRect, natural: FileSize): FileRect | null {
  if (![rect.x, rect.y, rect.width, rect.height, natural.width, natural.height].every(Number.isFinite)) return null;
  const left = Math.max(Math.min(rect.x, rect.x + rect.width), 0);
  const right = Math.min(Math.max(rect.x, rect.x + rect.width), natural.width);
  const top = Math.max(Math.min(rect.y, rect.y + rect.height), 0);
  const bottom = Math.min(Math.max(rect.y, rect.y + rect.height), natural.height);
  if (right <= left || bottom <= top) return null;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Where a rectangle of the file is in the box the file takes on the screen (file-view-box): at the scale, after the
 * rotation. Null: it cannot be shown.
 */
export function rectOnScreen(rect: FileRect, natural: FileSize, scale: number, rotation: FileRotation): FileRect | null {
  const cut = inside(rect, natural);
  if (cut === null || !Number.isFinite(scale) || scale <= 0) return null;
  const { x, y, width, height } = cut;
  const turned =
    rotation === 90
      ? { x: natural.height - (y + height), y: x, width: height, height: width }
      : rotation === 180
        ? { x: natural.width - (x + width), y: natural.height - (y + height), width, height }
        : rotation === 270
          ? { x: y, y: natural.width - (x + width), width: height, height: width }
          : cut;
  return { x: turned.x * scale, y: turned.y * scale, width: turned.width * scale, height: turned.height * scale };
}

/** The part of a scrolled panel in sight. */
export interface ScrollView {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * The scroll of the panel that shows a rectangle of the screen: the same when the rectangle is in sight, else the one
 * that brings its middle to the middle of the panel. Each direction by itself.
 */
export function scrollToShow(rect: FileRect, view: ScrollView): { readonly left: number; readonly top: number } {
  const along = (start: number, size: number, from: number, room: number): number =>
    start >= from && start + size <= from + room ? from : Math.max(0, start + size / 2 - room / 2);
  return { left: along(rect.x, rect.width, view.left, view.width), top: along(rect.y, rect.height, view.top, view.height) };
}

export interface FileCropLayout {
  /** The scale the file is drawn at. */
  readonly scale: number;
  /** Where the top left corner of the file is in the view. */
  readonly x: number;
  readonly y: number;
}

// The largest scale of a cut: at a half the print of a scanned sheet reads well and its neighbours are still in sight.
const CUT_SCALE = 0.5;
// How much of the view a field may take, so something around it is seen.
const FIELD_PART = { width: 0.9, height: 0.7 };

/**
 * The cut of a file around a rectangle of it, in a view of a given size: the rectangle in the middle at a scale that
 * reads, the file never pulled away from an edge of the view it reaches. With no rectangle, or one that cannot be
 * shown, the whole file in the middle of the view.
 */
export function cropAround(rect: FileRect | null, natural: FileSize, view: FileSize): FileCropLayout {
  if (!(natural.width > 0 && natural.height > 0 && view.width > 0 && view.height > 0)) return { scale: 0, x: 0, y: 0 };
  const whole = Math.min(view.width / natural.width, view.height / natural.height);
  const cut = rect === null ? null : inside(rect, natural);
  const scale = cut === null ? whole : Math.max(whole, Math.min(CUT_SCALE, (view.width * FIELD_PART.width) / cut.width, (view.height * FIELD_PART.height) / cut.height));
  // The file is smaller than the view in this direction: in the middle. Larger: the middle of the field in the middle,
  // as far as the edges of the file let it.
  const along = (middle: number, size: number, room: number): number => (size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, room / 2 - middle)));
  const middle = cut === null ? { x: natural.width / 2, y: natural.height / 2 } : { x: cut.x + cut.width / 2, y: cut.y + cut.height / 2 };
  return { scale, x: along(middle.x * scale, natural.width * scale, view.width), y: along(middle.y * scale, natural.height * scale, view.height) };
}

/** Puts a rectangle of the screen on an element as the CSS variables the class file-view-place reads. */
export function applyPlace(element: HTMLElement, rect: FileRect): void {
  element.style.setProperty('--file-place-x', `${String(rect.x)}px`);
  element.style.setProperty('--file-place-y', `${String(rect.y)}px`);
  element.style.setProperty('--file-place-width', `${String(rect.width)}px`);
  element.style.setProperty('--file-place-height', `${String(rect.height)}px`);
}

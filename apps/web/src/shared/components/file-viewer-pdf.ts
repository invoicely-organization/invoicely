import { GlobalWorkerOptions, getDocument, type PDFDocumentLoadingTask, type PDFDocumentProxy } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { FileRotation, FileSize } from './file-viewer-zoom';

// INV-105, ADR-001 §9 and §15: pdf.js lives only in this file, which FileViewer imports with import() the first time it
// shows a PDF, so it is a separate chunk of the build and never part of the start of the app.
GlobalWorkerOptions.workerSrc = workerUrl;

/** pdf.js draws 1 PDF point as 1 px; a PDF at "100%" is 96 / 72 of that, as in the viewer of pdf.js. */
const CSS_UNITS = 96 / 72;

export interface PdfRender {
  readonly done: Promise<void>;
  cancel(): void;
}

export interface PdfFile {
  readonly pageCount: number;
  /** The size of the page at 100%, before the rotation of FileViewer. */
  pageSize(pageNumber: number): Promise<FileSize>;
  /** Draws the page on the canvas at the scale and rotation of FileViewer, sharp on the pixels of the screen. */
  renderPage(pageNumber: number, canvas: HTMLCanvasElement, scale: number, rotation: FileRotation): PdfRender;
  destroy(): void;
}

function wrap(task: PDFDocumentLoadingTask, doc: PDFDocumentProxy): PdfFile {
  return {
    pageCount: doc.numPages,
    async pageSize(pageNumber) {
      const page = await doc.getPage(pageNumber);
      const viewport = page.getViewport({ scale: CSS_UNITS });
      return { width: viewport.width, height: viewport.height };
    },
    renderPage(pageNumber, canvas, scale, rotation) {
      let cancelled = false;
      let cancelTask: (() => void) | null = null;
      const done = doc.getPage(pageNumber).then(async (page) => {
        if (cancelled) return;
        const pixelRatio = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: scale * CSS_UNITS * pixelRatio, rotation: (page.rotate + rotation) % 360 });
        canvas.width = Math.max(1, Math.floor(viewport.width));
        canvas.height = Math.max(1, Math.floor(viewport.height));
        const task = page.render({ canvas, viewport });
        cancelTask = () => task.cancel();
        await task.promise;
      });
      return {
        done,
        cancel() {
          cancelled = true;
          cancelTask?.();
        },
      };
    },
    destroy() {
      void task.destroy();
    },
  };
}

/** Opens the PDF; rejects when it is damaged (no pages, no cross-reference table). */
export async function openPdf(data: ArrayBuffer): Promise<PdfFile> {
  const task = getDocument({ data: new Uint8Array(data) });
  try {
    const doc = await task.promise;
    await doc.getPage(1);
    return wrap(task, doc);
  } catch (error) {
    void task.destroy();
    throw error;
  }
}

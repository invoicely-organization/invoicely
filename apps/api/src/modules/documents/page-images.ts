import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { type Canvas, createCanvas, loadImage } from '@napi-rs/canvas';

// The pages of an uploaded file as images: each page of a PDF, or the one picture, in the size the model works on,
// so the scan and the screen use the same image and a place on the page is the same for both. Pure but for the
// drawing: no database and no storage.

// The limits of an image for Claude 4.7 and later models (the skill claude-api, shared/vision-coordinates.md, read
// 17.12.2026): the long edge up to 2576 px and up to 4784 visual tokens, a token being 28 x 28 px. A larger image is
// made smaller by the model itself, and then the places it gives are not of the image that was sent. Claude Haiku 5.5,
// the model of the spec, is one of these models; a model of the standard tier (1568 px, 1568 tokens) needs other limits.
export interface ImageLimits {
  readonly maxEdge: number;
  readonly maxTokens: number;
}
export const PAGE_IMAGE_LIMITS: ImageLimits = { maxEdge: 2576, maxTokens: 4784 };
const TOKEN_EDGE = 28;

export const PAGE_IMAGE_MIME = 'image/jpeg';
const JPEG_QUALITY = 85;

export interface PageImage {
  readonly pageNumber: number;
  readonly bytes: Uint8Array;
  readonly mime: typeof PAGE_IMAGE_MIME;
  readonly width: number;
  readonly height: number;
}

export interface PageImages {
  // The first `maxPages` pages, in order.
  readonly pages: readonly PageImage[];
  // How many pages the file has.
  readonly pageCount: number;
}

// JavaScript rounds a half up; the model rounds it to the even neighbour, as Python does.
function roundHalfEven(value: number): number {
  const floor = Math.floor(value);
  const rest = value - floor;
  if (rest !== 0.5) return Math.round(value);
  return floor % 2 === 0 ? floor : floor + 1;
}

function fits(width: number, height: number, limits: ImageLimits): boolean {
  const across = Math.ceil(width / TOKEN_EDGE);
  const down = Math.ceil(height / TOKEN_EDGE);
  return across * TOKEN_EDGE <= limits.maxEdge && down * TOKEN_EDGE <= limits.maxEdge && across * down <= limits.maxTokens;
}

/**
 * The size the model works on an image of `width` x `height` at: the image itself when it is within the limits, else
 * the largest one of the same shape that is (`resized_size` of the guide, ported with its rounding).
 */
export function modelImageSize(width: number, height: number, limits: ImageLimits = PAGE_IMAGE_LIMITS): { readonly width: number; readonly height: number } {
  if (fits(width, height, limits)) return { width, height };
  if (height > width) {
    const turned = modelImageSize(height, width, limits);
    return { width: turned.height, height: turned.width };
  }
  const aspect = width / height;
  // `low` always fits, `high` never does.
  let low = 1;
  let high = width;
  while (low + 1 < high) {
    const middle = Math.floor((low + high) / 2);
    if (fits(middle, Math.max(roundHalfEven(middle / aspect), 1), limits)) low = middle;
    else high = middle;
  }
  return { width: low, height: Math.max(roundHalfEven(low / aspect), 1) };
}

// A sheet of a PDF has no pixels: it is drawn at 200 points to the inch of its own size (a sheet A4 is 1654 x 2339),
// and then, as a picture, made to fit the limits of the model.
const PDF_SCALE = 200 / 72;

function jpegOf(canvas: Canvas): Uint8Array {
  return canvas.toBuffer(PAGE_IMAGE_MIME, JPEG_QUALITY);
}

// A picture: turned as its EXIF says (the canvas does it when it reads the file), on white (a PNG may be
// transparent), in the size of the model.
async function pictureImage(bytes: Uint8Array): Promise<PageImage> {
  const picture = await loadImage(bytes);
  const { width, height } = modelImageSize(picture.width, picture.height);
  const canvas = createCanvas(width, height);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, width, height);
  context.drawImage(picture, 0, 0, width, height);
  return { pageNumber: 1, bytes: jpegOf(canvas), mime: PAGE_IMAGE_MIME, width, height };
}

// pdfjs-dist is an ES module and the api is CommonJS: it is loaded once, at the first PDF. Its fonts and character
// maps are files of the package, for a PDF that does not carry its own.
const requireHere = createRequire(__filename);
type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs');
let pdfjsLoading: Promise<Pdfjs> | null = null;
function pdfjs(): Promise<Pdfjs> {
  pdfjsLoading ??= import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsLoading;
}
const PDFJS_DIR = dirname(requireHere.resolve('pdfjs-dist/package.json'));

async function pdfImages(bytes: Uint8Array, maxPages: number): Promise<PageImages> {
  const { getDocument } = await pdfjs();
  const loading = getDocument({
    // pdfjs takes the bytes for itself: it gets a copy.
    data: Uint8Array.from(bytes),
    standardFontDataUrl: join(PDFJS_DIR, 'standard_fonts/'),
    cMapUrl: join(PDFJS_DIR, 'cmaps/'),
    cMapPacked: true,
    wasmUrl: join(PDFJS_DIR, 'wasm/'),
    // The file comes from outside: no font of the machine stands in for one of its own, so a page is drawn the same
    // on every machine.
    useSystemFonts: false,
    verbosity: 0,
  });
  try {
    const document = await loading.promise;
    const pages: PageImage[] = [];
    for (let pageNumber = 1; pageNumber <= Math.min(document.numPages, maxPages); pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const sheet = page.getViewport({ scale: PDF_SCALE });
      const { width, height } = modelImageSize(Math.round(sheet.width), Math.round(sheet.height));
      const viewport = page.getViewport({ scale: (PDF_SCALE * width) / sheet.width });
      const canvas = createCanvas(width, height);
      const context = canvas.getContext('2d');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, width, height);
      // pdfjs is typed for the canvas of a browser; the canvas of @napi-rs/canvas has the same methods.
      await page.render({ canvas, canvasContext: context, viewport } as unknown as Parameters<typeof page.render>[0]).promise;
      pages.push({ pageNumber, bytes: jpegOf(canvas), mime: PAGE_IMAGE_MIME, width, height });
      page.cleanup();
    }
    return { pages, pageCount: document.numPages };
  } finally {
    await loading.destroy();
  }
}

/** The pages of a file as images: of a PDF its first `maxPages` pages, of a picture the one page it is. */
export async function pageImagesOf(file: { readonly bytes: Uint8Array; readonly mime: string }, maxPages: number): Promise<PageImages> {
  if (file.mime === 'application/pdf') return pdfImages(file.bytes, maxPages);
  return { pages: [await pictureImage(file.bytes)], pageCount: 1 };
}

// One PDF of the pages a phone has photographed of one invoice: the camera of „Разходи“ uploads it as one document
// (the spec, „Файловете“). Written by hand, with no library: a PDF holds a JPEG as it is (the filter DCTDecode), so a
// page is its picture and three short objects around it. Pure: bytes in, bytes out.

export interface PhotographedPage {
  /** The picture as a JPEG in RGB, as a canvas gives it. */
  readonly jpeg: Uint8Array;
  /** Its size in pixels. */
  readonly width: number;
  readonly height: number;
}

// The page renderer of the api draws a sheet of a PDF at 200 px to the inch (`PDF_SCALE` of page-images.ts). A page
// here is its picture at that density, so the renderer gets back the pixels of the picture, one image per page.
const POINTS_PER_PIXEL = 72 / 200;
const points = (pixels: number): string => (pixels * POINTS_PER_PIXEL).toFixed(2);

const ascii = (text: string): Uint8Array => new TextEncoder().encode(text);

/** The PDF of the pages, in their order: a page per picture, of the size of its picture. At least one page. */
export function pdfOfPages(pages: readonly PhotographedPage[]): Uint8Array<ArrayBuffer> {
  if (pages.length === 0) throw new Error('A PDF needs at least one page');
  const parts: Uint8Array[] = [];
  let length = 0;
  const write = (part: Uint8Array | string): void => {
    const bytes = typeof part === 'string' ? ascii(part) : part;
    parts.push(bytes);
    length += bytes.length;
  };
  // Where each object starts, for the table at the end; the objects are numbered from 1.
  const offsets: number[] = [];
  const object = (number: number, head: string, stream?: Uint8Array): void => {
    offsets[number] = length;
    write(`${number} 0 obj\n${head}\n`);
    if (stream !== undefined) {
      write('stream\n');
      write(stream);
      write('\nendstream\n');
    }
    write('endobj\n');
  };

  // The second line is four bytes above 127: it tells a program that the file is not text.
  write('%PDF-1.4\n');
  write(Uint8Array.of(0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a));
  // 1 is the catalogue, 2 the list of the pages; then for each page: the page, what it draws, its picture.
  const pageObject = (index: number): number => 3 + index * 3;
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, index) => `${pageObject(index)} 0 R`).join(' ')}] >>`);
  pages.forEach((page, index) => {
    const at = pageObject(index);
    const width = points(page.width);
    const height = points(page.height);
    object(at, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /XObject << /Im ${at + 2} 0 R >> >> /Contents ${at + 1} 0 R >>`);
    const draw = ascii(`q ${width} 0 0 ${height} 0 0 cm /Im Do Q`);
    object(at + 1, `<< /Length ${draw.length} >>`, draw);
    object(
      at + 2,
      `<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>`,
      page.jpeg,
    );
  });

  const tableAt = length;
  const count = 3 + pages.length * 3;
  write(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let number = 1; number < count; number += 1) write(`${String(offsets[number]).padStart(10, '0')} 00000 n \n`);
  write(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${tableAt}\n%%EOF\n`);

  const pdf = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    pdf.set(part, at);
    at += part.length;
  }
  return pdf;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

// The long side of a page in pixels. A sheet A4 of 2000 px is 240 px to the inch, and a page of 2000 x 1500 is within
// what the model reads without making it smaller (`PAGE_IMAGE_LIMITS` of the api: 2576 px and 4784 squares of 28 px).
const PAGE_LONG_SIDE = 2000;

export interface PhotoCut extends Size {
  /** The part of the camera picture, in its pixels. */
  readonly x: number;
  readonly y: number;
  /** The size of the page that part becomes. */
  readonly pageWidth: number;
  readonly pageHeight: number;
}

/**
 * The part of the picture of the camera (`video`) that a frame of the size `frame` shows when the picture fills it
 * and is cut at the sides (`object-fit: cover`), and the size of the page it becomes: the person puts the sheet in
 * the frame, so the page is the frame.
 */
export function photoCut(video: Size, frame: Size): PhotoCut {
  const scale = Math.max(frame.width / video.width, frame.height / video.height);
  const width = Math.min(video.width, Math.round(frame.width / scale));
  const height = Math.min(video.height, Math.round(frame.height / scale));
  const smaller = Math.min(1, PAGE_LONG_SIDE / Math.max(width, height));
  return {
    x: Math.round((video.width - width) / 2),
    y: Math.round((video.height - height) / 2),
    width,
    height,
    pageWidth: Math.round(width * smaller),
    pageHeight: Math.round(height * smaller),
  };
}

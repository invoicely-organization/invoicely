import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs';
import { describe, expect, it } from 'vitest';
import { pdfOfPages, photoCut, type PhotographedPage } from './pages-pdf';

// A JPEG of 16 x 24 px: a white sheet with a red square.
const JPEG_16_BY_24 =
  '/9j/4AAQSkZJRgABAQAAAQABAAD/4gHYSUNDX1BST0ZJTEUAAQEAAAHIAAAAAAQwAABtbnRyUkdCIFhZWiAH4AABAAEAAAAAAABhY3NwAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAQAA9tYAAQAAAADTLQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAlkZXNjAAAA8AAAACRyWFlaAAABFAAAABRnWFlaAAABKAAAABRiWFlaAAABPAAAABR3dHB0AAABUAAAABRyVFJDAAABZAAAAChnVFJDAAABZAAAAChiVFJDAAABZAAAAChjcHJ0AAABjAAAADxtbHVjAAAAAAAAAAEAAAAMZW5VUwAAAAgAAAAcAHMAUgBHAEJYWVogAAAAAAAAb6IAADj1AAADkFhZWiAAAAAAAABimQAAt4UAABjaWFlaIAAAAAAAACSgAAAPhAAAts9YWVogAAAAAAAA9tYAAQAAAADTLXBhcmEAAAAAAAQAAAACZmYAAPKnAAANWQAAE9AAAApbAAAAAAAAAABtbHVjAAAAAAAAAAEAAAAMZW5VUwAAACAAAAAcAEcAbwBvAGcAbABlACAASQBuAGMALgAgADIAMAAxADb/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAYABADASIAAhEBAxEB/8QAFgABAQEAAAAAAAAAAAAAAAAAAAUG/8QAHxAAAQMDBQAAAAAAAAAAAAAAEgAGEQETFBYkMUNh/8QAFQEBAQAAAAAAAAAAAAAAAAAAAwT/xAAeEQABAQkAAAAAAAAAAAAAAAAAEhQiJDFRYWOBkf/aAAwDAQACEQMRAD8A2Dncen8baZF8+wBGPKzyjYceoMnaY9gOwyKfKRwjnbmoMbd49g+syKPaRwjYbmn8nd5F8OsBGfazyifXYvhWXJuvJF5ERKQH/9k=';

const page = (width: number, height: number): PhotographedPage => ({ jpeg: Uint8Array.from(Buffer.from(JPEG_16_BY_24, 'base64')), width, height });

describe('the PDF of the photographed pages', () => {
  it('has a page for every photographed page, in order, each of the size its picture is at 200 px to the inch', async () => {
    // What the camera gives: an upright sheet, one on its side, and an upright one again.
    const pdf = pdfOfPages([page(1500, 2000), page(2000, 1125), page(1200, 1600)]);
    expect(new TextDecoder().decode(pdf.subarray(0, 8))).toBe('%PDF-1.4');

    const loading = getDocument({ data: Uint8Array.from(pdf), verbosity: 0 });
    const document = await loading.promise;
    expect(document.numPages).toBe(3);
    const sizes: [number, number][] = [];
    for (let pageNumber = 1; pageNumber <= 3; pageNumber += 1) {
      const sheet = await document.getPage(pageNumber);
      // The page renderer of the api draws a sheet at 200 px to the inch (72 points): it gets the picture's own pixels.
      const drawn = sheet.getViewport({ scale: 200 / 72 });
      sizes.push([Math.round(drawn.width), Math.round(drawn.height)]);
      // The page is one picture and nothing else.
      const operators = await sheet.getOperatorList();
      expect(operators.fnArray.filter((fn) => fn === OPS.paintImageXObject)).toHaveLength(1);
    }
    expect(sizes).toEqual([
      [1500, 2000],
      [2000, 1125],
      [1200, 1600],
    ]);
    await loading.destroy();
  });

  it('is not made of no pages', () => {
    expect(() => pdfOfPages([])).toThrow();
  });
});

describe('the part of the camera picture that becomes a page', () => {
  it('is what the person sees in the frame, not what the camera sees around it', () => {
    // A camera on its side behind an upright frame: the frame shows the middle 741 of the 1920 px across.
    expect(photoCut({ width: 1920, height: 1080 }, { width: 343, height: 500 })).toEqual({ x: 590, y: 0, width: 741, height: 1080, pageWidth: 741, pageHeight: 1080 });
  });

  it('is made smaller when its long side is over 2000 px, in the same shape', () => {
    // An upright camera of 2160 x 3840 behind the same frame: 3149 px down are seen, and 2000 / 3149 of 2160 is 1372.
    expect(photoCut({ width: 2160, height: 3840 }, { width: 343, height: 500 })).toEqual({ x: 0, y: 346, width: 2160, height: 3149, pageWidth: 1372, pageHeight: 2000 });
  });
});

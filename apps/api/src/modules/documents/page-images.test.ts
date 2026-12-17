// The pages of an uploaded file as images, in the size the model works on.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createCanvas, loadImage } from '@napi-rs/canvas';
import PDFDocument from 'pdfkit';
import { describe, expect, test } from 'vitest';
import { PAGE_IMAGE_LIMITS, modelImageSize, pageImagesOf } from './page-images.ts';

const SAMPLES = join(__dirname, '../../../fixtures/documents/samples');

// A PDF of `count` sheets A4, each with its number on it.
function pdfOf(count: number): Promise<Uint8Array> {
  return new Promise((resolve) => {
    const pdf = new PDFDocument({ size: 'A4' });
    const parts: Buffer[] = [];
    pdf.on('data', (part: Buffer) => parts.push(part));
    pdf.on('end', () => resolve(new Uint8Array(Buffer.concat(parts))));
    for (let page = 1; page <= count; page += 1) {
      if (page > 1) pdf.addPage();
      pdf.fontSize(40).text(`Page ${page}`, 72, 72);
    }
    pdf.end();
  });
}

// A JPG 200 x 100 with a red square in its top left corner.
function jpeg(): Buffer {
  const canvas = createCanvas(200, 100);
  const context = canvas.getContext('2d');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, 200, 100);
  context.fillStyle = '#ff0000';
  context.fillRect(0, 0, 50, 50);
  return canvas.toBuffer('image/jpeg', 90);
}

// The same JPG with an EXIF that says the camera was turned (orientation 6: shown turned a quarter clockwise).
function turned(picture: Buffer): Buffer {
  const tiff = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0, 0, 0, 0x01, 0x00, 0x12, 0x01, 0x03, 0x00, 0x01, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0]);
  const body = Buffer.concat([Buffer.from('Exif\0\0'), tiff]);
  const segment = Buffer.concat([Buffer.from([0xff, 0xe1, (body.length + 2) >> 8, (body.length + 2) & 255]), body]);
  return Buffer.concat([picture.subarray(0, 2), segment, picture.subarray(2)]);
}

async function pixel(bytes: Uint8Array, x: number, y: number): Promise<number[]> {
  const picture = await loadImage(bytes);
  const canvas = createCanvas(picture.width, picture.height);
  const context = canvas.getContext('2d');
  context.drawImage(picture, 0, 0);
  return [...context.getImageData(x, y, 1, 1).data];
}

describe('the size the model works on an image at', () => {
  // The two examples of the guide of the model (shared/vision-coordinates.md), for the standard tier.
  test.each([
    [1920, 1080, 1456, 819],
    [1075, 1520, 924, 1307],
  ])('standard tier: %i x %i becomes %i x %i', (width, height, toWidth, toHeight) => {
    expect(modelImageSize(width, height, { maxEdge: 1568, maxTokens: 1568 })).toEqual({ width: toWidth, height: toHeight });
  });

  // Worked out with the function of the guide itself, for the limits of the page images.
  test.each([
    // A sheet A4 at 200 points to the inch.
    [1654, 2339, 1624, 2296],
    // A photo of a phone, lying and standing.
    [4032, 3024, 2212, 1659],
    [3024, 4032, 1659, 2212],
    // Within the limits: not touched.
    [800, 600, 800, 600],
    // A long strip: the edge decides, not the tokens.
    [6000, 400, 2576, 172],
  ])('the pages: %i x %i becomes %i x %i', (width, height, toWidth, toHeight) => {
    expect(PAGE_IMAGE_LIMITS).toEqual({ maxEdge: 2576, maxTokens: 4784 });
    expect(modelImageSize(width, height)).toEqual({ width: toWidth, height: toHeight });
  });
});

describe('the pages of a file as images', () => {
  test('a PDF of three pages gives three images A4 in the size of the model', async () => {
    const { pages, pageCount } = await pageImagesOf({ bytes: await pdfOf(3), mime: 'application/pdf' }, 20);
    expect(pageCount).toBe(3);
    expect(pages.map((page) => [page.pageNumber, page.mime, page.width, page.height])).toEqual([
      [1, 'image/jpeg', 1624, 2296],
      [2, 'image/jpeg', 1624, 2296],
      [3, 'image/jpeg', 1624, 2296],
    ]);
    // Each is a JPG that says the same size, and the pages differ (each carries its own number).
    for (const page of pages) {
      const picture = await loadImage(page.bytes);
      expect([picture.width, picture.height]).toEqual([page.width, page.height]);
    }
    expect(Buffer.from(pages[0]?.bytes ?? []).equals(Buffer.from(pages[1]?.bytes ?? []))).toBe(false);
  });

  test('a PDF longer than the limit gives only its first pages and says how many it has', async () => {
    const { pages, pageCount } = await pageImagesOf({ bytes: await pdfOf(3), mime: 'application/pdf' }, 2);
    expect(pageCount).toBe(3);
    expect(pages.map((page) => page.pageNumber)).toEqual([1, 2]);
  });

  test('a sample invoice is drawn with its text: the page is not blank', async () => {
    const { pages } = await pageImagesOf({ bytes: readFileSync(join(SAMPLES, 'faktura-eu.pdf')), mime: 'application/pdf' }, 20);
    const [page] = pages;
    if (page === undefined) throw new Error('No page');
    const picture = await loadImage(page.bytes);
    const canvas = createCanvas(picture.width, picture.height);
    const context = canvas.getContext('2d');
    context.drawImage(picture, 0, 0);
    const { data } = context.getImageData(0, 0, picture.width, Math.round(picture.height / 4));
    let dark = 0;
    for (let at = 0; at < data.length; at += 4) if ((data[at] ?? 255) < 100) dark += 1;
    expect(dark).toBeGreaterThan(1000);
  });

  test('a picture is one page; a PNG keeps its size when it is within the limits', async () => {
    const png = readFileSync(join(SAMPLES, 'kasov-bon.png'));
    const original = await loadImage(png);
    const { pages, pageCount } = await pageImagesOf({ bytes: png, mime: 'image/png' }, 20);
    expect(pageCount).toBe(1);
    expect(pages).toHaveLength(1);
    expect([pages[0]?.width, pages[0]?.height]).toEqual(Object.values(modelImageSize(original.width, original.height)));
  });

  test('a photo taken with the phone turned is stood up as its EXIF says', async () => {
    const { pages } = await pageImagesOf({ bytes: turned(jpeg()), mime: 'image/jpeg' }, 20);
    const [page] = pages;
    if (page === undefined) throw new Error('No page');
    expect([page.width, page.height]).toEqual([100, 200]);
    // The red corner is now top right.
    const [red, green] = await pixel(page.bytes, 90, 10);
    expect(red).toBeGreaterThan(200);
    expect(green).toBeLessThan(60);
    expect((await pixel(page.bytes, 10, 10))[1]).toBeGreaterThan(200);
  });
});

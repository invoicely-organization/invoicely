// Where a mark of the file is on the screen. The page is a sheet A4 as the scan keeps it (1624 x 2296 pixels); the
// number of the invoice is at 900, 120 and is 240 x 36. Every expected number here is worked out by hand.
import { describe, expect, test } from 'vitest';
import { cropAround, rectOnScreen, scrollToShow } from './file-viewer-marks';

const PAGE = { width: 1624, height: 2296 };
const NUMBER = { x: 900, y: 120, width: 240, height: 36 };

describe('a rectangle of the page on the screen', () => {
  test('at 100% it is where it is on the page', () => {
    expect(rectOnScreen(NUMBER, PAGE, 1, 0)).toEqual(NUMBER);
  });

  test('at a quarter and at 250% it moves and grows with the page', () => {
    expect(rectOnScreen(NUMBER, PAGE, 0.25, 0)).toEqual({ x: 225, y: 30, width: 60, height: 9 });
    expect(rectOnScreen(NUMBER, PAGE, 2.5, 0)).toEqual({ x: 2250, y: 300, width: 600, height: 90 });
  });

  test('on a page turned clockwise it turns with it', () => {
    // A quarter turn: the top of the page is the right side; the page is 2296 wide now, and 2296 - (120 + 36) = 2140.
    expect(rectOnScreen(NUMBER, PAGE, 1, 90)).toEqual({ x: 2140, y: 900, width: 36, height: 240 });
    // Upside down: 1624 - (900 + 240) = 484 and 2296 - (120 + 36) = 2140.
    expect(rectOnScreen(NUMBER, PAGE, 1, 180)).toEqual({ x: 484, y: 2140, width: 240, height: 36 });
    // Three quarters: the top of the page is the left side; 1624 - (900 + 240) = 484.
    expect(rectOnScreen(NUMBER, PAGE, 0.5, 270)).toEqual({ x: 60, y: 242, width: 18, height: 120 });
  });

  test('a rectangle that runs out of the page is cut to it', () => {
    expect(rectOnScreen({ x: 1500, y: -20, width: 400, height: 60 }, PAGE, 0.5, 0)).toEqual({ x: 750, y: 0, width: 62, height: 20 });
  });

  test('a rectangle off the page, without a size or not of numbers is not shown', () => {
    expect(rectOnScreen({ x: 3000, y: 100, width: 200, height: 30 }, PAGE, 1, 0)).toBeNull();
    expect(rectOnScreen({ x: 100, y: 100, width: 0, height: 30 }, PAGE, 1, 0)).toBeNull();
    expect(rectOnScreen({ x: Number.NaN, y: 100, width: 200, height: 30 }, PAGE, 1, 0)).toBeNull();
    expect(rectOnScreen(NUMBER, { width: 0, height: 0 }, 1, 0)).toBeNull();
    expect(rectOnScreen(NUMBER, PAGE, 0, 0)).toBeNull();
  });
});

describe('the scroll that shows a mark', () => {
  const view = { left: 0, top: 0, width: 400, height: 600 };

  test('a mark in sight moves nothing', () => {
    expect(scrollToShow({ x: 100, y: 500, width: 120, height: 18 }, view)).toEqual({ left: 0, top: 0 });
  });

  test('a mark below comes to the middle', () => {
    // The middle of the mark is at 160, 1009; half the panel is 200, 300.
    expect(scrollToShow({ x: 100, y: 1000, width: 120, height: 18 }, view)).toEqual({ left: 0, top: 709 });
  });

  test('a mark to the right of a zoomed page comes to the middle, and the scroll is never before the start', () => {
    expect(scrollToShow({ x: 900, y: 120, width: 240, height: 36 }, view)).toEqual({ left: 820, top: 0 });
  });
});

describe('the cut of the page around a field, in the strip of a phone', () => {
  // The strip of a phone 375 wide: 343 x 112.
  const strip = { width: 343, height: 112 };

  test('the field is in the middle, at half the size of the page', () => {
    // The middle of the number is at 1020, 138: at a half 510, 69. Half the strip is 171,5 and 56.
    expect(cropAround(NUMBER, PAGE, strip)).toEqual({ scale: 0.5, x: -338.5, y: -13 });
  });

  test('a field at the edge of the page does not pull the page away from the edge of the strip', () => {
    // The top left corner: the page starts where the strip starts.
    expect(cropAround({ x: 10, y: 4, width: 100, height: 30 }, PAGE, strip)).toEqual({ scale: 0.5, x: 0, y: 0 });
    // The bottom right corner: the page ends where the strip ends: 343 - 812 and 112 - 1148.
    expect(cropAround({ x: 1500, y: 2250, width: 120, height: 40 }, PAGE, strip)).toEqual({ scale: 0.5, x: -469, y: -1036 });
  });

  test('a wide field is made smaller until it fits the strip', () => {
    // 1000 wide in 90% of 343 is a scale of 0,3087: the page is 501,33 wide. The middle of the field is at 700, 515.
    const crop = cropAround({ x: 200, y: 500, width: 1000, height: 30 }, PAGE, strip);
    expect(crop.scale).toBeCloseTo(0.3087, 4);
    expect(crop.x).toBeCloseTo(171.5 - 700 * 0.3087, 4);
    expect(crop.y).toBeCloseTo(56 - 515 * 0.3087, 4);
  });

  test('a field as large as the page shows the whole page, in the middle', () => {
    const crop = cropAround({ x: 0, y: 0, width: 1624, height: 2296 }, PAGE, strip);
    // The page fits the height of the strip: 112 / 2296.
    expect(crop.scale).toBeCloseTo(112 / 2296, 6);
    expect(crop.x).toBeCloseTo((343 - (1624 * 112) / 2296) / 2, 6);
    expect(crop.y).toBeCloseTo(0, 6);
  });

  test('no field, or a field that cannot be shown: the whole page, in the middle', () => {
    const whole = cropAround(null, PAGE, strip);
    expect(whole.scale).toBeCloseTo(112 / 2296, 6);
    expect(cropAround({ x: 5000, y: 100, width: 20, height: 20 }, PAGE, strip)).toEqual(whole);
    expect(cropAround({ x: 100, y: 100, width: 0, height: 0 }, PAGE, strip)).toEqual(whole);
  });

  test('a strip or a page that is not measured yet gives no size, never a number that is not one', () => {
    expect(cropAround(NUMBER, PAGE, { width: 0, height: 0 })).toEqual({ scale: 0, x: 0, y: 0 });
    expect(cropAround(NUMBER, { width: 0, height: 0 }, strip)).toEqual({ scale: 0, x: 0, y: 0 });
  });
});

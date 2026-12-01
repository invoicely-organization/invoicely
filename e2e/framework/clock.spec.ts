// INV-94 К10: the clock of the local stack. Tagged @clock: it moves the time of the whole stack, so (contract) the
// tests with @clock run alone, after all the others, in their own Playwright project with one worker (Agent notes).
import { expect, test } from '../support/test';
import { isLocal, web } from '../support/env';
import { apiNow, browserNow, DEFAULT_NOW, sofia } from '../support/clock';

test.skip(!isLocal, 'local stack only');
test.describe.configure({ mode: 'serial' });

const MIN = 60_000;

test('К10: without a set time the stack starts at 30.11.2026, 10:00 Sofia time, for the api and the browser', { tag: '@clock' }, async ({ page }) => {
  const start = new Date(DEFAULT_NOW).getTime(); // К10: "Без зададен час стекът тръгва от 30.11.2026, 10:00"
  const api = (await apiNow()).getTime();
  expect(api).toBeGreaterThanOrEqual(start);
  expect(api).toBeLessThan(start + 30 * MIN); // it runs on from the start of the stack, minutes before this test
  await page.goto(web('/'));
  const inBrowser = (await browserNow(page)).getTime();
  expect(Math.abs(inBrowser - api)).toBeLessThan(MIN); // the browser sees the same time
});

test('К10: a set time of 30.11.2026, 10:00 is seen by the api and the browser and runs on; +5 minutes is seen by both', { tag: '@clock' }, async ({ page, clock }) => {
  await page.goto(web('/'));
  const at = sofia('2026-11-30T10:00'); // К10: "днес е 30.11.2026, 10:00" софийско време
  expect(at.toISOString()).toBe('2026-11-30T08:00:00.000Z');
  await clock.set(at);

  const api1 = (await apiNow()).getTime();
  const web1 = (await browserNow(page)).getTime();
  expect(api1).toBeGreaterThanOrEqual(at.getTime()); // К10: "api ... вижда тази дата"
  expect(api1).toBeLessThan(at.getTime() + 20_000);
  expect(web1).toBeGreaterThanOrEqual(at.getTime()); // К10: "браузърът вижда тази дата"
  expect(web1).toBeLessThan(at.getTime() + 20_000);

  await page.waitForTimeout(2_000);
  expect((await apiNow()).getTime()).toBeGreaterThanOrEqual(api1 + 1_500); // К10: "часовникът върви от нея"
  expect((await browserNow(page)).getTime()).toBeGreaterThanOrEqual(web1 + 1_500);

  await clock.advance(5 * MIN); // К10: "когато го премести с 5 минути"
  const api2 = (await apiNow()).getTime();
  const web2 = (await browserNow(page)).getTime();
  expect(api2).toBeGreaterThanOrEqual(at.getTime() + 5 * MIN); // К10: "всички виждат новия час"
  expect(api2).toBeLessThan(at.getTime() + 5 * MIN + 60_000);
  expect(web2).toBeGreaterThanOrEqual(at.getTime() + 5 * MIN);
  expect(web2).toBeLessThan(at.getTime() + 5 * MIN + 60_000);
});

// К10 also says the api's background jobs see the time. The api has no background job yet (INV-84 brings them, with
// their pause as a short setting in the test stack); the test of it comes with the first job.
test.fixme('К10: background jobs in the api see the stack time (comes with the first job, INV-84)', { tag: '@clock' }, async () => {});

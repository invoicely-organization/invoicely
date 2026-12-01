// INV-94 К7: a scenario whose browser asks for an address outside the local stack. The request is swallowed in the
// page (as an app might), so only the framework can make the test fail, and its message must carry the address.
// e2e/framework.test.mjs runs it with E2E_SCENARIOS_DIR=e2e/broken. The address is built from parts, so a code frame
// of this file never prints it whole: the output can hold it only from the framework's message.
import { expect, test } from '../support/test';
import { web } from '../support/env';

const HOST = ['vies-proba-k7', 'invalid'].join('.');
const PATH = ['rest-api', 'ms', 'BG', 'vat', '204567893'].join('/');

test('К7 проба: заявка от браузъра извън локалния стек', async ({ page }) => {
  await page.goto(web('/'));
  await expect(page.locator('body')).toBeVisible();
  await page.evaluate(async (u) => {
    try {
      await fetch(u);
    } catch {
      // the app swallows the network error; the framework must still fail the scenario
    }
  }, `https://${HOST}/${PATH}`);
});

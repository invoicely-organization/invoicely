// INV-94 К9: a scenario registers a user; the helper returns the confirmation link from the letter in the local
// mailbox of Supabase, and opening it confirms the email. The stack has email confirmations on (as staging:
// INV-80 S-02 step 3 "Първо потвърди имейла си").
import { expect, test } from '../support/test';
import { isLocal } from '../support/env';
import { getAuthUser, newPassword, signUp, uniqueEmail } from '../support/kantora';

test.skip(!isLocal, 'local stack only');

test('К9: the confirmation link comes from the local mailbox and opening it confirms the email', async ({ mail, page }) => {
  const email = uniqueEmail('georgi', 'kantora-test.test'); // doc S-10: georgi.{прогон}@kantora-test.test
  const user = await signUp(email, newPassword(), 'Георги Тестов');
  expect(user.id).toBeTruthy();
  const before = await getAuthUser(user.id);
  expect(before.email_confirmed_at ?? null).toBeNull(); // not confirmed until the link is opened

  const link = await mail.confirmationLink(email); // К9: "връща линка за потвърждение от писмото"
  expect(link).toMatch(/^https?:\/\//);

  await page.goto(link).catch(() => undefined); // the redirect after it may land on a page the stack does not serve
  await expect
    .poll(async () => (await getAuthUser(user.id)).email_confirmed_at ?? null, { timeout: 15_000 })
    .not.toBeNull(); // К9: "отварянето му потвърждава имейла"
});

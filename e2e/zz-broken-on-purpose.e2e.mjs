// Broken on purpose (AB-318), to see the check turn red. Taken back before the review.
import { expect, test } from '@playwright/test';

test('broken on purpose', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('heading', { name: 'This heading is not there' })).toBeVisible({ timeout: 3000 });
});

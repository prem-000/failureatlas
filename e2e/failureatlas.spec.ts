import { test, expect } from '@playwright/test';

test.describe('Failure Atlas Testing', () => {

  test('01 - Homepage loads successfully', async ({ page }) => {
    const response = await page.goto('/');

    expect(response?.ok()).toBeTruthy();

    await expect(page.locator('body')).toBeVisible();
  });

  test('02 - Website has a title', async ({ page }) => {
    await page.goto('/');

    await expect(page).toHaveTitle(/\S+/);
  });

  test('03 - Website displays content', async ({ page }) => {
    await page.goto('/');

    await expect(page.locator('body')).toContainText(/\S+/);
  });

  test('04 - Check browser errors', async ({ page }) => {
    const errors: string[] = [];

    page.on('pageerror', error => {
      errors.push(error.message);
    });

    await page.goto('/');

    await expect(page.locator('body')).toBeVisible();

    expect(errors).toEqual([]);
  });

  test('05 - Mobile layout check', async ({ page }) => {
    await page.setViewportSize({
      width: 390,
      height: 844,
    });

    await page.goto('/');

    await expect(page.locator('body')).toBeVisible();

    const overflow = await page.evaluate(() =>
      document.documentElement.scrollWidth >
      window.innerWidth
    );

    expect(overflow).toBe(false);
  });

});
import { test, expect, type Page } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// Projektowanie uniwersalne w praktyce: automatyczny przegląd WCAG 2.1 AA (axe-core),
// obsługa klawiaturą i ustawienia wyświetlania. Opis zasad: docs/projektowanie-uniwersalne.md.

const WCAG = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

async function expectNoViolations(page: Page, where: string) {
  const result = await new AxeBuilder({ page }).withTags(WCAG).analyze();
  const summary = result.violations.map(
    (v) => `${where}: ${v.id} (${v.nodes.length}) ${v.nodes[0]?.target.join(' ')}`,
  );
  expect(summary, summary.join('\n')).toEqual([]);
}
async function login(page: Page) {
  await page.goto('/login');
  await page.getByLabel('Adres e-mail').fill('admin@e2e.test');
  await page.getByLabel('Hasło', { exact: true }).fill('E2e-admin-password-2026');
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(page).toHaveURL(/\/reservations$/);
}

test('Strony publiczne spełniają automatycznie sprawdzane kryteria WCAG 2.1 AA', async ({
  page,
}) => {
  await page.goto('/rooms');
  await expectNoViolations(page, 'oferta');
  await page.getByLabel('Przyjazd', { exact: true }).fill('2027-03-01');
  await page.getByLabel('Wyjazd', { exact: true }).fill('2027-03-03');
  await page.getByRole('button', { name: 'Sprawdź dostępność', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Wybierz pokój' }).first()).toBeVisible();
  await expectNoViolations(page, 'wyniki wyszukiwania');
  await page.goto('/login');
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await expectNoViolations(page, 'logowanie z błędami');
  await page.goto('/register');
  await expectNoViolations(page, 'rejestracja');
});

test('Panel recepcji i administratora spełnia automatycznie sprawdzane kryteria', async ({
  page,
}) => {
  await login(page);
  for (const path of [
    '/reservations',
    '/profile',
    '/admin/offer',
    '/admin/users',
    '/admin/integrations',
    '/admin/integrations/A/api',
    '/admin/settings',
    '/admin/audit',
  ]) {
    await page.goto(path);
    await expect(page.locator('#main-content h1')).toBeVisible();
    await expectNoViolations(page, path);
  }
  await page.goto('/rooms');
  await page.getByLabel('Przyjazd', { exact: true }).fill('2027-03-01');
  await page.getByLabel('Wyjazd', { exact: true }).fill('2027-03-03');
  await page.getByRole('button', { name: 'Sprawdź dostępność', exact: true }).click();
  await page.getByRole('button', { name: 'Wybierz pokój' }).first().click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await expectNoViolations(page, 'okno rezerwacji');
});

test('Klawiatura: link do treści, tytuł strony i fokus po zmianie strony', async ({ page }) => {
  await page.goto('/rooms');
  await expect(page).toHaveTitle('Pokoje i pobyt — Aurora Hotels');
  await page.keyboard.press('Tab');
  const skip = page.getByRole('link', { name: 'Przejdź do treści' });
  await expect(skip).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/#main-content$/);
  await page.getByRole('link', { name: 'Zaloguj się' }).click();
  await expect(page).toHaveTitle('Logowanie — Aurora Hotels');
  await expect(page.locator('#main-content h1')).toBeFocused();
});

test('Ustawienia wyświetlania: większy tekst i wysoki kontrast zostają po odświeżeniu', async ({
  page,
}) => {
  await page.goto('/rooms');
  const html = page.locator('html');
  const before = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  await page.getByText('Wygląd').click();
  await page.getByLabel('Największy').check();
  await page.getByLabel('Wysoki').check();
  await page.getByLabel('Ograniczone').check();
  await expect(html).toHaveAttribute('data-text-size', 'xlarge');
  await expect(html).toHaveAttribute('data-contrast', 'high');
  await expect(html).toHaveAttribute('data-motion', 'reduced');
  const after = await page.evaluate(() =>
    parseFloat(getComputedStyle(document.documentElement).fontSize),
  );
  expect(after).toBeGreaterThan(before * 1.25);
  await page.reload();
  await expect(html).toHaveAttribute('data-text-size', 'xlarge');
  await expect(html).toHaveAttribute('data-contrast', 'high');
  await expectNoViolations(page, 'wysoki kontrast');
});

test('System z włączonym większym kontrastem dostaje wysoki kontrast bez ustawiania', async ({
  browser,
}) => {
  const context = await browser.newContext({ contrast: 'more', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto('/rooms');
  await expect(page.locator('html')).toHaveAttribute('data-contrast', 'high');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduced');
  await context.close();
});

test('Błędy formularza są przy polach i czytnik ekranu je ogłasza', async ({ page }) => {
  await page.goto('/register');
  await page.getByLabel('Imię i nazwisko').fill('Jan Testowy');
  await page.getByLabel('Adres e-mail').fill('jan@e2e.test');
  // Hasło za krótkie dla serwera, ale dłuższe niż limit przeglądarki: omijamy walidację HTML,
  // żeby zobaczyć komunikat z API.
  await page.locator('form').evaluate((form) => form.setAttribute('novalidate', ''));
  await page.getByLabel('Hasło').fill('krotkie');
  await page.getByRole('button', { name: 'Utwórz konto' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  const password = page.locator('input[name="password"]');
  await expect(password).toHaveAttribute('aria-invalid', 'true');
  const describedBy = await password.getAttribute('aria-describedby');
  expect(describedBy).toBeTruthy();
  await expect(page.locator(`[id="${describedBy!.split(' ')[0]}"]`)).toBeVisible();
});

test('Widok telefonu: strona mieści się w 320 px bez przewijania w bok (WCAG 1.4.10)', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 640 });
  for (const path of ['/rooms', '/login', '/register']) {
    await page.goto(path);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(overflow, path).toBeLessThanOrEqual(1);
  }
});

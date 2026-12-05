import { test, expect } from '@playwright/test';

// Konfiguracja API partnera w panelu: inna grupa ma własne adresy, logowanie i nazwy pól.
test('Administrator dopasowuje API partnera A, sprawdza podgląd i przywraca kontrakt', async ({
  page,
}) => {
  await page.goto('/login');
  await page.getByLabel('Adres e-mail').fill('admin@e2e.test');
  await page.getByLabel('Hasło', { exact: true }).fill('E2e-admin-password-2026');
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(page).toHaveURL(/\/reservations$/);
  await page.goto('/admin/integrations');
  await page
    .getByRole('link', { name: /Konfiguracja API/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/admin\/integrations\/A\/api$/);
  await expect(page).toHaveTitle('Konfiguracja API partnera — Aurora Hotels');

  await page.getByLabel('Sposób logowania').selectOption('query');
  await page.getByLabel('Nazwa parametru').fill('token');
  await page.getByLabel('Dodatkowe nagłówki').fill('X-Group: C');
  await page.getByLabel('Ścieżka: Katalog usług').fill('/v2/services');
  await page.getByLabel('Koperta odpowiedzi').fill('data');
  await page.getByLabel('Mapowanie pól (JSON, opcjonalnie)').fill(
    JSON.stringify({
      responseFields: {
        offers: {
          items: 'services',
          'item.id': 'serviceId',
          'item.name': 'title',
          'item.durationMinutes': 'minutes',
        },
      },
    }),
  );

  // Podgląd: żądanie z formularza i odczyt przykładowej odpowiedzi, bez wysyłania.
  await page.getByLabel(/^Operacja/).selectOption('offers');
  await page
    .getByLabel('Przykładowa odpowiedź partnera (JSON, opcjonalnie)')
    .fill('{"data":{"services":[{"serviceId":"MAS-60","title":"Masaż","minutes":60}]}}');
  await page.getByRole('button', { name: 'Pokaż żądanie i odczyt odpowiedzi' }).click();
  const sent = page.locator('pre.code-block').first();
  await expect(sent).toContainText(/GET .*\/v2\/services\?token=/);
  await expect(sent).toContainText('X-Group: C');
  await expect(page.getByText('Odpowiedź pasuje do kontraktu hotelu.')).toBeVisible();

  // Błędny JSON w mapowaniu: komunikat przy polu, nic nie zostaje zapisane.
  await page.getByLabel('Mapowanie pól (JSON, opcjonalnie)').fill('{"responseFields": ');
  await page.getByRole('button', { name: 'Zapisz konfigurację API' }).click();
  await expect(page.getByText('To nie jest poprawny JSON.', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Mapowanie pól (JSON, opcjonalnie)')).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  await page.getByLabel('Mapowanie pól (JSON, opcjonalnie)').fill('');
  await page.getByRole('button', { name: 'Zapisz konfigurację API' }).click();
  await expect(page.getByText('Zapisano konfigurację API.', { exact: false })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Ścieżka: Katalog usług')).toHaveValue('/v2/services');
  await expect(page.getByLabel('Sposób logowania')).toHaveValue('query');

  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Przywróć domyślny kontrakt' }).click();
  await expect(page.getByText('Przywrócono domyślny kontrakt', { exact: false })).toBeVisible();
  await expect(page.getByLabel('Ścieżka: Katalog usług')).toHaveValue('');
  await expect(page.getByLabel('Sposób logowania')).toHaveValue('header');
});

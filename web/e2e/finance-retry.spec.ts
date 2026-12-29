import { fileURLToPath } from 'node:url'
import { apiGet, apiPost, expect, register, test } from './helpers'

const fixtures = fileURLToPath(new URL('../../internal/mailparse/testdata/', import.meta.url))
test.use({ serviceWorkers: 'block' })

test('una lectura limitada tras confirmar vuelve a cargar el gasto confirmado', async ({ page }) => {
  await register(page)
  await page.goto('/movimientos?month=2026-06')
  await page.getByLabel('Archivo .eml del banco').setInputFiles(fixtures + 'diners-compra-columnas.eml')
  await expect(page.getByText('Por revisar')).toBeVisible()
  await page.getByRole('button', { name: /Uber Eats.*Por revisar/ }).click()
  const sheet = page.getByRole('dialog', { name: 'Editar gasto' })
  await expect(sheet.getByText('Este gasto llegó por correo')).toBeVisible()

  let rejected = 0
  await page.route('**/api/transactions?**', async route => {
    if (rejected === 0 && route.request().method() === 'GET') {
      rejected++
      await route.fulfill({ status: 429, headers: { 'Retry-After': '0' }, json: { error: { code: 'rate_limited', message: 'Demasiados intentos.' } } })
    } else await route.continue()
  })
  await sheet.getByRole('button', { name: 'Confirmar gasto' }).click()
  await expect(page.getByText('Gasto confirmado')).toBeVisible()
  await expect.poll(() => rejected).toBe(1)
  await expect(page.getByText('Por revisar')).toHaveCount(0)
  const confirmed = await apiGet(page, '/api/transactions?month=2026-06')
  expect(confirmed.items[0].status).toBe('confirmed')
})

test('una lectura limitada tras registrar vuelve a cargar el gasto nuevo', async ({ page }) => {
  await register(page)
  const account = await apiPost(page, '/api/accounts', { name: 'Tarjeta de prueba', type: 'credit_card' })
  await page.goto('/movimientos')
  await page.getByRole('button', { name: 'Nuevo gasto' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo gasto' })
  await sheet.getByLabel('Monto').fill('8')
  await sheet.getByRole('button', { name: /Comida/ }).click()
  await sheet.getByLabel('Cuenta').selectOption(account.id)
  await sheet.getByLabel('Comercio').fill('Compra limitada')

  let rejected = 0
  await page.route('**/api/transactions?**', async route => {
    if (rejected === 0 && route.request().method() === 'GET') {
      rejected++
      await route.fulfill({ status: 429, headers: { 'Retry-After': '0' }, json: { error: { code: 'rate_limited', message: 'Demasiados intentos.' } } })
    } else await route.continue()
  })
  await sheet.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(page.getByText('Gasto guardado')).toBeVisible()
  await expect.poll(() => rejected).toBe(1)
  await expect(page.getByText('Compra limitada', { exact: true })).toBeVisible()
})

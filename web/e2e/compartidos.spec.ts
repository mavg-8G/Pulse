import { apiGet, expect, register, test } from './helpers'

test.use({ actionTimeout: 10_000, navigationTimeout: 20_000 })

test('dos personas registran, cierran y liquidan un grupo compartido en ambos idiomas', async ({ page, browser, isMobile }) => {
  test.setTimeout(120_000)
  const partnerContext = await browser.newContext({ locale: 'es-EC', timezoneId: 'America/Guayaquil' })
  const partnerPage = await partnerContext.newPage()
  try {
    await register(page)
    const partner = await register(partnerPage)
    const firstID = (await apiGet(page, '/api/me')).id
    const partnerID = (await apiGet(partnerPage, '/api/me')).id

    await page.bringToFront()
    await page.getByRole('link', { name: isMobile ? 'Gastos compartidos' : 'Compartidos', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Gastos compartidos' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.getByLabel('Nombre', { exact: true }).fill('Hogar compartido')
    await page.getByLabel('Moneda').selectOption('EUR')
    await page.getByRole('button', { name: 'Crear', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Invitar a una persona' })).toBeVisible()
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true)
    await page.getByRole('link', { name: 'Añadir gasto', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Añadir gasto' })).toBeInViewport()
    const groupID = (await apiGet(page, '/api/shared'))[0].id
    await page.getByLabel('Correo de su cuenta Pulse').fill(partner.email)
    await page.getByRole('button', { name: 'Invitar', exact: true }).click()
    await expect(page.getByRole('listitem').filter({ hasText: partner.email })).toContainText('pendiente')

    await partnerPage.bringToFront()
    await partnerPage.goto('/compartidos')
    await partnerPage.getByLabel('Grupo', { exact: true }).selectOption(groupID)
    await partnerPage.getByRole('button', { name: 'Aceptar invitación' }).click()
    await expect(partnerPage.getByRole('heading', { name: 'Añadir gasto' })).toBeVisible()
    await page.bringToFront()
    await page.getByRole('button', { name: 'Actualizar grupo' }).click()
    await expect(page.getByLabel('Quién pagó').locator(`option[value="${partnerID}"]`)).toHaveCount(1)

    await page.getByLabel('Quién pagó').selectOption(firstID)
    await page.getByLabel('Importe').fill('30')
    await page.getByLabel('Tipo', { exact: true }).fill('Supermercado')
    await page.getByLabel('Descripción').fill('Compra semanal')
    await page.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(page.getByText(/Compra semanal/)).toBeVisible()

    await partnerPage.bringToFront()
    await partnerPage.getByRole('button', { name: 'Actualizar grupo' }).click()
    await partnerPage.getByLabel('Quién pagó').selectOption(partnerID)
    await partnerPage.getByLabel('Importe').fill('20')
    await partnerPage.getByLabel('Tipo', { exact: true }).fill('Supermercado')
    await partnerPage.getByLabel('Descripción').fill('Compra siguiente')
    await partnerPage.getByRole('button', { name: 'Guardar', exact: true }).click()
    await expect(partnerPage.getByText(/Compra siguiente/)).toBeVisible()

    await page.bringToFront()
    await page.getByRole('button', { name: 'Actualizar grupo' }).click()
    const end = await page.getByLabel('Hasta').inputValue()
    const start = await page.getByLabel('Desde').inputValue()
    await expect.poll(async () => (await apiGet(page, `/api/shared/${groupID}/summary?start=${start}&end=${end}`)).payments).toMatchObject([{ from_user_id: partnerID, to_user_id: firstID, amount_cents: 1000 }])
    await expect(page.getByRole('listitem').filter({ hasText: partner.email }).filter({ hasText: '10,00' })).toBeVisible()
    page.once('dialog', dialog => dialog.accept())
    await page.getByRole('button', { name: 'Cerrar periodo' }).click()
    await expect(page.getByRole('heading', { name: 'Cierres' })).toBeVisible()
    await expect.poll(async () => (await apiGet(page, `/api/shared/${groupID}/closures`)).closures.length).toBe(1)

    await partnerPage.bringToFront()
    await partnerPage.getByRole('button', { name: 'Actualizar grupo' }).click()
    await partnerPage.getByRole('button', { name: 'Pagado por transferencia' }).click()
    await expect(partnerPage.getByText(/transferencia/)).toBeVisible()
    const closed = await apiGet(partnerPage, `/api/shared/${groupID}/summary?start=${start}&end=${end}`)
    expect(closed.payments).toEqual([])

    await page.bringToFront()
    await page.getByLabel('Idioma').selectOption('en')
    await expect(page.getByRole('heading', { name: 'Shared expenses' })).toBeVisible()
    await page.bringToFront()
    await page.reload()
    await expect(page.getByRole('heading', { name: 'Shared expenses' })).toBeVisible()
    await page.getByLabel('Group', { exact: true }).selectOption(groupID)
    await expect(page.getByText(/Compra siguiente/)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Closures' })).toBeVisible()
    await page.getByLabel('Language').selectOption('es')
    await expect(page.getByRole('heading', { name: 'Gastos compartidos' })).toBeVisible()
  } finally {
    await partnerContext.close()
  }
})

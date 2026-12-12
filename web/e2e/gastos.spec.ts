import { apiGet, apiPost, BASE_URL, expect, register, test } from './helpers'

test.describe('compras en distintas zonas horarias', () => {
  test.use({
    timezoneId: 'Europe/Paris',
    geolocation: { latitude: 40.4168, longitude: -3.7038, accuracy: 10 },
    permissions: ['geolocation'],
  })

  test('detecta Madrid, conserva los gastos de Guayaquil y permite elegir sin ubicación', async ({ page }) => {
    await register(page)
    const prefs = await page.request.patch('/api/me', { data: { timezone: 'America/Guayaquil' }, headers: { Origin: BASE_URL } })
    expect(prefs.status()).toBe(204)
    const account = await apiPost(page, '/api/accounts', { name: 'Tarjeta de viaje', type: 'credit_card' })
    const categories = await apiGet(page, '/api/categories')
    const category = categories.find((c: { name: string }) => c.name === 'Comida')
    const old = await apiPost(page, '/api/transactions', {
      account_id: account.id, category_id: category.id, amount_cents: 500,
      occurred_at: '2026-10-31T17:00', merchant: 'Compra en Guayaquil',
    })
    await page.goto('/movimientos?month=2026-11')
    await page.getByRole('button', { name: 'Nuevo gasto' }).first().click()
    const sheet = page.getByRole('dialog', { name: 'Nuevo gasto' })
    await expect(sheet.getByLabel('Zona horaria del gasto')).toHaveValue('Europe/Paris')
    await sheet.getByLabel('Fecha y hora').fill('2026-11-01T00:30')
    await sheet.getByRole('button', { name: 'Detectar zona con mi ubicación' }).click()
    await expect(sheet.getByLabel('Zona horaria del gasto')).toHaveValue('Europe/Madrid')
    await expect(sheet.getByLabel('Fecha y hora')).toHaveValue('2026-11-01T00:30')
    await sheet.getByLabel('Monto').fill('8')
    await sheet.getByRole('button', { name: /Comida/ }).click()
    await sheet.getByLabel('Cuenta').selectOption(account.id)
    await sheet.getByLabel('Comercio').fill('Compra en Madrid')
    const saved = page.waitForRequest((request) => new URL(request.url()).pathname === '/api/transactions' && request.method() === 'POST')
    await sheet.getByRole('button', { name: 'Guardar gasto' }).click()
    expect((await saved).postDataJSON()).toEqual({
      id: expect.any(String), account_id: account.id, category_id: category.id, amount_cents: 800, kind: 'purchase',
      occurred_at: '2026-10-31T23:30:00.000Z', occurred_timezone: 'Europe/Madrid', merchant: 'Compra en Madrid', notes: '',
    })
    await expect(page.getByText('Compra en Madrid', { exact: true })).toBeVisible()
    const november = await apiGet(page, '/api/transactions?month=2026-11')
    expect(november.items).toMatchObject([{ occurred_at: '2026-10-31T23:30:00Z', occurred_timezone: 'Europe/Madrid' }])

    await page.goto('/movimientos?month=2026-10')
    await page.getByText('Compra en Guayaquil', { exact: true }).click()
    const edit = page.getByRole('dialog', { name: 'Editar gasto' })
    await expect(edit.getByLabel('Fecha y hora')).toHaveValue('2026-10-31T17:00')
    await expect(edit.getByLabel('Zona horaria del gasto')).toHaveValue('America/Guayaquil')
    await edit.getByLabel('Monto').fill('6')
    await edit.getByRole('button', { name: 'Guardar cambios' }).click()
    await expect(edit).toBeHidden()
    const updated = await apiGet(page, `/api/transactions/${old.id}`)
    expect(updated).toMatchObject({ amount_cents: 600, occurred_at: old.occurred_at, occurred_timezone: 'America/Guayaquil' })
    await page.evaluate(() => {
      navigator.geolocation.getCurrentPosition = (_resolve, reject) => {
        reject?.({ code: 1 } as GeolocationPositionError)
      }
    })
    await page.getByRole('button', { name: 'Nuevo gasto' }).first().click()
    const timezone = sheet.getByLabel('Zona horaria del gasto')
    await timezone.selectOption('America/Guayaquil')
    await sheet.getByRole('button', { name: 'Detectar zona con mi ubicación' }).click()
    await expect(sheet.getByText('El navegador no dio acceso a tu ubicación. Puedes elegir la zona manualmente.')).toBeVisible()
    await expect(timezone).toHaveValue('America/Guayaquil')
  })
})

test('Ajustes sigue el cambio automático de zona del navegador', async ({ page }) => {
  await register(page)
  await page.goto('/ajustes')
  const profile = page.getByLabel('Zona horaria del perfil', { exact: true })
  const selected = profile.locator('option:checked')
  await expect(selected).toHaveText('Automática (America/Guayaquil)')

  const setBrowserTimezone = (zone: string) => page.evaluate((timezone) => {
    const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions
    Intl.DateTimeFormat.prototype.resolvedOptions = function () {
      return { ...resolvedOptions.call(this), timeZone: timezone }
    }
    window.dispatchEvent(new Event('focus'))
  }, zone)
  await setBrowserTimezone('Europe/Madrid')
  await expect(selected).toHaveText('Automática (Europe/Madrid)')
  expect(await apiGet(page, '/api/me')).toMatchObject({
    timezone: 'Europe/Madrid', mail_timezone: 'Europe/Madrid', timezone_automatic: true,
  })

  await profile.selectOption('America/Guayaquil')
  await expect(selected).toHaveText('America/Guayaquil')
  await setBrowserTimezone('Asia/Tokyo')
  await expect(page.getByText('Asia/Tokyo', { exact: true }).filter({ visible: true })).toBeVisible()
  await expect(selected).toHaveText('America/Guayaquil')
  await profile.selectOption('')
  await expect(selected).toHaveText('Automática (Asia/Tokyo)')
})

test('registrar, editar, buscar y borrar un gasto', async ({ page, isMobile }) => {
  await register(page)
  await apiPost(page, '/api/accounts', { name: 'Visa Pichincha', type: 'credit_card', card_suffix: '989', institution: 'Banco Pichincha' })
  // La preparación por API no invalida la caché de consultas del navegador.
  await page.reload()

  // Nuevo gasto desde el botón principal (tab bar en móvil, barra lateral en escritorio)
  await page.getByRole('button', { name: 'Nuevo gasto' }).first().click()
  const sheet = page.getByRole('dialog', { name: 'Nuevo gasto' })
  if (isMobile) {
    const account = await sheet.getByLabel('Cuenta', { exact: true }).boundingBox()
    const date = await sheet.getByLabel('Fecha y hora').boundingBox()
    expect(date!.x).toBeCloseTo(account!.x, 0)
    expect(date!.width).toBeCloseTo(account!.width, 0)
  }
  await sheet.getByLabel('Monto').fill('17,68')
  await sheet.getByRole('button', { name: /Comida/ }).click()
  await sheet.getByLabel('Cuenta').selectOption({ label: 'Visa Pichincha (…989)' })
  await sheet.getByLabel('Comercio').fill("Carl's Jr Albán Borja")
  await sheet.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(page.getByText('Gasto guardado')).toBeVisible()
  await expect(page.getByTestId('month-total')).toHaveText(/17,68/)

  // Monto inválido: no se guarda y avisa
  await page.getByRole('button', { name: 'Nuevo gasto' }).first().click()
  await sheet.getByLabel('Monto').fill('17,689,1')
  await sheet.getByRole('button', { name: /Transporte/ }).click()
  await sheet.getByRole('button', { name: 'Guardar gasto' }).click()
  await expect(sheet.getByRole('alert')).toContainText('monto válido')
  await sheet.getByRole('button', { name: 'Cerrar' }).click()
  await page.getByRole('alertdialog', { name: '¿Descartar los cambios?' }).getByRole('button', { name: 'Descartar cambios' }).click()

  // Movimientos: búsqueda sin tildes
  await page.goto('/movimientos')
  await page.getByLabel('Buscar').fill('alban')
  await expect(page.getByText("Carl's Jr Albán Borja")).toBeVisible()
  await page.getByLabel('Buscar').fill('netflix')
  await expect(page.getByText('Nada coincide')).toBeVisible()
  await page.getByLabel('Buscar').fill('')

  // Editar
  await page.getByText("Carl's Jr Albán Borja").click()
  const edit = page.getByRole('dialog', { name: 'Editar gasto' })
  await edit.getByLabel('Monto').fill('20')
  const refreshed = page.waitForResponse((r) => r.request().method() === 'GET' && new URL(r.url()).pathname === '/api/transactions' && r.ok())
  await edit.getByRole('button', { name: 'Guardar cambios' }).click()
  await refreshed
  await expect(page.getByTestId('list-sum')).toHaveText(/20,00/)

  // Borrar: pide confirmación en un diálogo propio; Cancelar no borra nada.
  await page.getByText("Carl's Jr Albán Borja").click()
  await edit.getByRole('button', { name: 'Borrar gasto' }).click()
  const confirmDel = page.getByRole('alertdialog', { name: '¿Borrar este gasto?' })
  await expect(confirmDel.getByRole('button', { name: 'Cancelar' })).toBeFocused()
  await confirmDel.getByRole('button', { name: 'Cancelar' }).click()
  await expect(confirmDel).toBeHidden()
  await edit.getByRole('button', { name: 'Borrar gasto' }).click()
  await confirmDel.getByRole('button', { name: 'Borrar gasto' }).click()
  await expect(page.getByText('Gasto borrado')).toBeVisible()
  const list = await apiGet(page, '/api/transactions')
  expect(list.total).toBe(0)
})

test('las cuentas se pueden crear y editar desde Ajustes', async ({ page }) => {
  await register(page)
  await page.getByRole('link', { name: 'Ajustes', exact: true }).click()
  await page.getByRole('navigation', { name: 'Secciones de ajustes' }).getByRole('link', { name: 'Cuentas y tarjetas', exact: true }).click()
  await page.getByRole('button', { name: 'Agregar cuenta' }).click()
  const sheet = page.getByRole('dialog', { name: 'Nueva cuenta' })
  await sheet.getByLabel('Nombre').fill('Titanium Visa')
  await sheet.getByLabel('Banco o emisor').fill('Diners Club')
  await sheet.getByLabel('Últimos dígitos').fill('666')
  await sheet.getByRole('button', { name: 'Guardar cuenta' }).click()
  await expect(page.getByText('termina en 666')).toBeVisible()

  await page.getByRole('button', { name: /Titanium Visa/ }).click()
  const edit = page.getByRole('dialog', { name: 'Editar cuenta' })
  await edit.getByLabel('Nombre').fill('Visa personal')
  await edit.getByRole('button', { name: 'Guardar cuenta' }).click()
  await expect(page.getByRole('button', { name: /Visa personal/ })).toBeVisible()
})

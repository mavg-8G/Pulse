import { afterEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { Shared } from './Shared'
import { api, ApiError } from '../lib/api'
import { setSharedLanguage, sharedDate } from '../lib/sharedLanguage'

vi.mock('../lib/api', async (importOriginal) => {
  const original = await importOriginal<typeof import('../lib/api')>()
  return { ...original, api: vi.fn() }
})
vi.mock('../lib/queries', () => ({ useMe: () => ({ data: { id: 'a' } }), useCategories: () => ({ data: [] }) }))

afterEach(() => { cleanup(); vi.clearAllMocks(); setSharedLanguage('es'); localStorage.clear() })

describe('shared expenses', () => {
  it('keeps expense and closure history visible when the selected range overlaps a closure', async () => {
    vi.mocked(api).mockImplementation(async (_method, path) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'EUR', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) return [{ user_id: 'a', email: 'a@example.com', status: 'accepted' }] as never
      if (path.includes('/expenses')) return [{ id: 'e', payer_id: 'a', amount_cents: 500, date: '2026-12-01', category: 'Food', description: 'Groceries' }] as never
      if (path.includes('/closures')) return { closures: [{ id: 'c', start_date: '2026-12-01', end_date: '2026-12-31' }], payments: [], contributions: [] } as never
      if (path.includes('/summary')) throw new ApiError(409, 'conflict', 'El periodo se solapa con un cierre. Selecciona exactamente sus fechas o un periodo sin cerrar.')
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    const group = await screen.findByRole('option', { name: 'Home (EUR)' })
    expect(group).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g' } })
    expect(await screen.findByText(/Groceries/)).toBeTruthy()
    expect(await screen.findByText(/El periodo se solapa/)).toBeTruthy()
    await waitFor(() => expect(document.querySelector('time[datetime="2026-12-31"]')).toBeTruthy())
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Cerrar periodo' })).toBeNull())
  })
  it('submits the displayed contribution snapshot and reloads a stale preview', async () => {
    const contributions = [{ user_id: 'a', amount_cents: 3000 }, { user_id: 'b', amount_cents: 2000 }]
    let summaryRequests = 0
    vi.mocked(api).mockImplementation(async (method, path, body) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'EUR', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) return [{ user_id: 'a', email: 'a@example.com', status: 'accepted' }, { user_id: 'b', email: 'b@example.com', status: 'accepted' }] as never
      if (path.includes('/expenses')) return [] as never
      if (path.includes('/summary')) { summaryRequests++; return { contributions, payments: [] } as never }
      if (path.includes('/closures') && method === 'POST') {
        expect(body).toMatchObject({ expected: contributions })
        throw new ApiError(409, 'conflict', 'Las aportaciones cambiaron. Revisa el resumen antes de cerrar.')
      }
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      throw new Error('Unexpected request: ' + path)
    })
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true)
    render(<Shared />)
    await screen.findByRole('option', { name: 'Home (EUR)' })
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g' } })
    const close = await screen.findByRole('button', { name: 'Cerrar periodo' })
    await waitFor(() => expect((close as HTMLButtonElement).disabled).toBe(false))
    fireEvent.click(close)
    expect(await screen.findByText(/Las aportaciones cambiaron/)).toBeTruthy()
    await waitFor(() => expect(summaryRequests).toBeGreaterThan(1))
    confirm.mockRestore()
  })
  it('shows only members who belonged on the entered expense date', async () => {
    let memberRequests = 0
    vi.mocked(api).mockImplementation(async (_method, path) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'EUR', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) {
        memberRequests++
        if (memberRequests > 1) return new Promise(() => {}) as never
        return [
          { user_id: 'a', email: 'a@example.com', status: 'accepted', periods: [{ start: '2026-01-01', end: '' }] },
          { user_id: 'b', email: 'b@example.com', status: 'left', periods: [{ start: '2026-01-01', end: '2026-01-31' }] },
          { user_id: 'c', email: 'c@example.com', status: 'accepted', periods: [{ start: '2026-02-01', end: '' }] },
        ] as never
      }
      if (path.includes('/expenses')) return [] as never
      if (path.includes('/summary')) return { contributions: [], payments: [], cohorts: [] } as never
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    await screen.findByRole('option', { name: 'Home (EUR)' })
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g' } })
    await waitFor(() => expect(document.querySelector('time[datetime="2026-01-31"]')).toBeTruthy())
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-01-31' } })
    expect(screen.getByText('Miembros en esa fecha: a@example.com, b@example.com')).toBeTruthy()
    const payer = screen.getByLabelText<HTMLSelectElement>('Quién pagó')
    expect([...payer.options].map(o=>o.value)).toEqual(['', 'a', 'b'])
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-02-01' } })
    expect(screen.getByText('Miembros en esa fecha: a@example.com, c@example.com')).toBeTruthy()
    fireEvent.change(payer, { target: { value: 'c' } })
    fireEvent.change(screen.getByLabelText('Desde'), { target: { value: '2026-01-01' } })
    expect(memberRequests).toBe(1)
    expect(payer.value).toBe('c')
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar grupo' }))
    expect(memberRequests).toBe(2)
    expect(payer.disabled).toBe(false)
    expect(payer.value).toBe('c')
    expect([...payer.options].map(o=>o.value)).toEqual(['', 'a', 'c'])
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2025-12-31' } })
    expect(payer.disabled).toBe(true)
    expect(screen.getByText('Nadie pertenecía al grupo en esa fecha. Elige otra fecha.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Fecha'), { target: { value: '2026-02-01' } })
    expect(payer.disabled).toBe(false)
    expect(payer.value).toBe('c')
  })
  it('switches errors, dates and dollar formatting between Spanish and English', async () => {
    setSharedLanguage('en')
    vi.mocked(api).mockImplementation(async (_method, path) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'USD', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) return [{ user_id: 'a', email: 'a@example.com', status: 'accepted', periods: [{ start: '2026-01-01', end: '' }] }] as never
      if (path.includes('/expenses')) return [{ id: 'e', payer_id: 'a', amount_cents: 1250, date: '2026-01-02', category: 'Food', description: 'Groceries' }] as never
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      if (path.includes('/summary')) throw new ApiError(409, 'conflict', 'El periodo se solapa con un cierre.')
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    expect(screen.getByRole('heading', { name: 'Shared expenses' })).toBeTruthy()
    await screen.findByRole('option', { name: 'Home (USD)' })
    fireEvent.change(screen.getByLabelText('Group'), { target: { value: 'g' } })
    expect((await screen.findAllByText(/\$12\.50/)).length).toBeGreaterThan(0)
    expect(await screen.findByText(/Select the exact dates of a closed period/)).toBeTruthy()
    expect(document.querySelector('time[datetime="2026-01-02"]')?.textContent).toBe(sharedDate('2026-01-02', 'en'))
    act(() => setSharedLanguage('es'))
    expect(await screen.findByRole('heading', { name: 'Gastos compartidos' })).toBeTruthy()
    expect(screen.getByText('El periodo se solapa con un cierre.')).toBeTruthy()
    expect(document.querySelector('time[datetime="2026-01-02"]')?.textContent).toBe(sharedDate('2026-01-02', 'es'))
  })

  it('formats calendar dates without shifting them between time zones', () => {
    expect(sharedDate('2026-01-02', 'es')).toBe(new Intl.DateTimeFormat('es-ES', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date('2026-01-02T12:00:00Z')))
    expect(sharedDate('2026-01-02', 'en')).toBe(new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date('2026-01-02T12:00:00Z')))
    expect(sharedDate('2026-02-30', 'en')).toBe('2026-02-30')
  })
  it('updates the shared-expense language when another tab changes it', async () => {
    vi.mocked(api).mockResolvedValue([] as never)
    render(<Shared />)
    await screen.findByRole('heading', { name: 'Gastos compartidos' })
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'pulse-shared-language', newValue: 'en' })))
    expect(screen.getByRole('heading', { name: 'Shared expenses' })).toBeTruthy()
    act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'pulse-shared-language', newValue: 'es' })))
    expect(screen.getByRole('heading', { name: 'Gastos compartidos' })).toBeTruthy()
  })
  it('refreshes shared data and keeps other sections visible when one request fails', async () => {
    let expenseRequests = 0
    vi.mocked(api).mockImplementation(async (_method, path) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'EUR', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) return [{ user_id: 'a', email: 'a@example.com', status: 'accepted', periods: [] }] as never
      if (path.includes('/expenses')) {
        expenseRequests++
        if (expenseRequests === 1) throw new ApiError(503, 'unavailable', 'No se pudieron cargar los gastos.')
        return [{ id: 'e', payer_id: 'a', amount_cents: 500, date: '2026-01-02', category: 'Food', description: 'Actualizado' }] as never
      }
      if (path.includes('/summary')) return { contributions: [], payments: [], cohorts: [] } as never
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    await screen.findByRole('option', { name: 'Home (EUR)' })
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g' } })
    expect((await screen.findByRole('alert')).textContent).toContain('No se pudieron cargar los gastos.')
    expect((await screen.findAllByText('a@example.com', { exact: false })).length).toBeGreaterThan(0)
    fireEvent.click(screen.getByRole('button', { name: 'Actualizar grupo' }))
    expect(await screen.findByText(/Actualizado/)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
  it('cancels the previous group requests when switching groups', async () => {
    const signals: AbortSignal[] = []
    vi.mocked(api).mockImplementation(async (_method, path, _body, _headers, signal) => {
      if (path === '/api/shared') return [
        { id: 'g1', name: 'First', currency: 'EUR', status: 'accepted', created_by: 'a' },
        { id: 'g2', name: 'Second', currency: 'USD', status: 'accepted', created_by: 'a' },
      ] as never
      if (path.startsWith('/api/shared/g1/')) {
        if (signal) signals.push(signal)
        return new Promise(() => {}) as never
      }
      if (path.includes('/members') || path.includes('/expenses')) return [] as never
      if (path.includes('/summary')) return { contributions: [], payments: [], cohorts: [] } as never
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    await screen.findByRole('option', { name: 'First (EUR)' })
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g1' } })
    await waitFor(() => expect(signals.length).toBe(4))
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g2' } })
    await waitFor(() => expect(signals.every(signal => signal.aborted)).toBe(true))
    expect(screen.getByRole<HTMLOptionElement>('option', { name: 'Second (USD)' }).selected).toBe(true)
  })
  it('filters expenses and submits edits without changing their group', async () => {
    Object.defineProperty(HTMLElement.prototype, 'scrollIntoView', { configurable: true, value: vi.fn() })
    vi.mocked(api).mockImplementation(async (method, path, body) => {
      if (path === '/api/shared') return [{ id: 'g', name: 'Home', currency: 'EUR', status: 'accepted', created_by: 'a' }] as never
      if (path.includes('/members')) return [{ user_id: 'a', email: 'a@example.com', status: 'accepted', periods: [{ start: '2026-01-01', end: '' }] }, { user_id: 'b', email: 'b@example.com', status: 'accepted', periods: [{ start: '2026-01-01', end: '' }] }] as never
      if (method === 'PUT' && path.includes('/expenses/')) { expect(body).toMatchObject({ description: 'Updated', amount_cents: 500, category: 'Food' }); return undefined as never }
      if (path.includes('/expenses')) return [{ id: 'e', payer_id: 'a', amount_cents: 500, date: '2026-01-02', category: 'Food', description: 'Groceries' }] as never
      if (path.includes('/summary')) return { contributions: [], payments: [], cohorts: [] } as never
      if (path.includes('/closures')) return { closures: [], payments: [], contributions: [] } as never
      throw new Error('Unexpected request: ' + path)
    })
    render(<Shared />)
    await screen.findByRole('option', { name: 'Home (EUR)' })
    fireEvent.change(screen.getByLabelText('Grupo'), { target: { value: 'g' } })
    await screen.findByText('Groceries')
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: 'b' } })
    expect(screen.queryByText('Groceries')).toBeNull()
    fireEvent.change(screen.getByLabelText('Persona'), { target: { value: '' } })
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }))
    fireEvent.change(screen.getByLabelText('Descripción'), { target: { value: 'Updated' } })
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }))
    await waitFor(() => expect(vi.mocked(api).mock.calls.some(([method,path]) => method === 'PUT' && path === '/api/shared/g/expenses/e')).toBe(true))
  })
})

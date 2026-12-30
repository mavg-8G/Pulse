import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { api } from '../lib/api'
import { SharedAlerts } from './SharedAlerts'

vi.mock('../lib/api', () => ({ api: vi.fn(), ApiError: class ApiError extends Error {} }))
afterEach(() => { cleanup(); vi.clearAllMocks() })

describe('shared notifications', () => {
  it('shows an invitation, opens its group and saves notification choices', async () => {
    vi.mocked(api).mockImplementation(async (method, path) => {
      if (path === '/api/shared-alerts') return [{ id: 'a', group_id: 'g', group_name: 'Casa', kind: 'invitation', created_at: '2026-01-01T10:00:00Z', read_at: null }] as never
      if (method === 'GET' && path === '/api/shared-alert-preferences') return { invitations: true, expenses: true, closures: true, payments: true } as never
      return undefined as never
    })
    const select = vi.fn()
    render(<SharedAlerts lang="es" revision={0} onSelect={select} />)
    fireEvent.click(screen.getByRole('button', { name: 'Ver avisos' }))
    const invitations = await screen.findByRole<HTMLInputElement>('checkbox', { name: 'Invitaciones' })
    fireEvent.click(invitations)
    await waitFor(() => expect(api).toHaveBeenCalledWith('PUT', '/api/shared-alert-preferences', expect.objectContaining({ invitations: false })))
    fireEvent.click(screen.getByRole('button', { name: /Casa.*invitado/ }))
    await waitFor(() => expect(select).toHaveBeenCalledWith('g'))
    expect(api).toHaveBeenCalledWith('POST', '/api/shared-alerts/a/read')
  })
})

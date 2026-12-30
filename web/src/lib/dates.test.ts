import { describe, expect, it } from 'vitest'
import { dayKey, localDateTimeISO, monthLabel, monthOf, shiftMonth, toLocalInput } from './dates'
import { setSharedLanguage } from './sharedLanguage'

const gye = 'America/Guayaquil'

describe('fechas en la zona del usuario', () => {
  it('31 oct 23:30 en Guayaquil sigue siendo octubre aunque en UTC sea noviembre', () => {
    const d = new Date('2026-11-01T04:30:00Z')
    expect(monthOf(d, gye)).toBe('2026-10')
    expect(dayKey(d.toISOString(), gye)).toBe('2026-10-31')
    expect(toLocalInput(d.toISOString(), gye)).toBe('2026-10-31T23:30')
  })
  it('cambia de mes y año', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01')
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
  })
  it('nombre del mes en español', () => {
    expect(monthLabel('2026-10').toLowerCase()).toContain('octubre')
  })
  it('formats the month in the selected language without shifting its date', () => {
    setSharedLanguage('en')
    try { expect(monthLabel('2026-10')).toContain('October') }
    finally { setSharedLanguage('es') }
  })
  it('convierte la hora según el lugar y la fecha de la compra', () => {
    expect(localDateTimeISO('2026-12-10T17:00', gye)).toBe('2026-12-10T22:00:00.000Z')
    expect(localDateTimeISO('2026-12-12T10:00', 'Europe/Madrid')).toBe('2026-12-12T09:00:00.000Z')
    expect(localDateTimeISO('2026-07-12T10:00', 'Europe/Madrid')).toBe('2026-07-12T08:00:00.000Z')
    expect(localDateTimeISO('2026-03-29T02:30', 'Europe/Madrid')).toBeUndefined()
    expect(localDateTimeISO('2026-10-25T02:30', 'Europe/Madrid')).toBe('2026-10-25T00:30:00.000Z')
  })
})

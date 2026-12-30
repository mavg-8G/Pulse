import { describe, expect, it } from 'vitest'
import { previousMonth, sharedCsv } from './sharedExport'

describe('shared exports', () => {
  it('handles year and leap-year boundaries', () => {
    expect(previousMonth('2026-01-03')).toEqual({ start: '2025-12-01', end: '2025-12-31' })
    expect(previousMonth('2024-03-01')).toEqual({ start: '2024-02-01', end: '2024-02-29' })
  })
  it('escapes CSV fields and spreadsheet formulas', () => {
    const csv = sharedCsv([{ type: 'Expense', date: '2026-01-01', person: '=1+2', category: 'Food', description: 'Store, "special"', amount: '30.00', status: '' }], ['Type', 'Date', 'Person', 'Category', 'Description', 'Amount', 'Status'])
    expect(csv).toContain('"\'=1+2"')
    expect(csv).toContain('"Store, ""special"""')
    expect(csv.startsWith('\uFEFF')).toBe(true)
  })
})

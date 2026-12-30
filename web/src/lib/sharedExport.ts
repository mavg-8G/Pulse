export type SharedExportRow = { type: string; date: string; person: string; category: string; description: string; amount: string; status: string }

/** Escape CSV fields and prevent spreadsheet applications from executing formulas. */
export function sharedCsv(rows: SharedExportRow[], headings: string[]): string {
  const cell = (value: string) => {
    const safe = /^[\s\u0000-\u001f]*[=+\-@]/.test(value) ? `'${value}` : value
    return `"${safe.replaceAll('"', '""')}"`
  }
  return '\uFEFF' + [headings, ...rows.map(r => [r.type, r.date, r.person, r.category, r.description, r.amount, r.status])].map(row => row.map(cell).join(',')).join('\r\n') + '\r\n'
}

export function previousMonth(today: string): { start: string; end: string } {
  const [year, month] = today.split('-').map(Number)
  const end = new Date(Date.UTC(year, month - 1, 0)).toISOString().slice(0, 10)
  return { start: end.slice(0, 7) + '-01', end }
}

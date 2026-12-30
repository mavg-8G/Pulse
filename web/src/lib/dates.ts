import { getLanguage } from './sharedLanguage'

const locale = () => getLanguage() === 'en' ? 'en-US' : 'es-EC'

export function deviceTimezone(fallback: string): string {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || fallback
}

export function timezoneOptions(...zones: string[]): string[] {
  return [...new Set([...zones.filter(Boolean), 'UTC', ...(Intl.supportedValuesOf?.('timeZone') ?? [])])].sort()
}

export function timezoneCity(tz: string): string {
  return (tz.split('/').at(-1) ?? tz).replaceAll('_', ' ')
}

export function monthOf(d: Date, tz: string): string {
  const p = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit' }).formatToParts(d)
  return `${p.find((x) => x.type === 'year')!.value}-${p.find((x) => x.type === 'month')!.value}`
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number)
  const d = new Date(Date.UTC(y, m - 1 + delta, 1))
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}

export function monthLabel(month: string): string {
  const [y, m] = month.split('-').map(Number)
  const s = new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, 15)))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function dayKey(iso: string, tz: string): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}

export function dayLabel(key: string, todayKey: string, yesterdayKey: string): string {
  if (key === todayKey) return getLanguage() === 'en' ? 'Today' : 'Hoy'
  if (key === yesterdayKey) return getLanguage() === 'en' ? 'Yesterday' : 'Ayer'
  const [y, m, d] = key.split('-').map(Number)
  const s = new Intl.DateTimeFormat(locale(), { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d, 12)))
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function timeLabel(iso: string, tz: string): string {
  return new Intl.DateTimeFormat(locale(), { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
}

export function dateTimeLabel(iso: string, tz: string): string {
  return new Intl.DateTimeFormat(locale(), { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso))
}

/** ISO UTC → "AAAA-MM-DDTHH:MM" en la zona indicada. */
export function toLocalInput(iso: string, tz: string): string {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(new Date(iso))
      .map((x) => [x.type, x.value]),
  )
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`
}

export function nowLocalInput(tz: string): string {
  return toLocalInput(new Date().toISOString(), tz)
}

/** Un cambio de horario puede dejar una hora sin equivalente o hacer que ocurra dos veces. */
export function localDateTimeISO(local: string, tz: string): string | undefined {
  const wallTime = Date.parse(`${local}:00Z`)
  if (!Number.isFinite(wallTime)) return undefined
  const day = 86_400_000
  for (const sample of [wallTime - day, wallTime + day]) {
    const sampleLocal = toLocalInput(new Date(sample).toISOString(), tz)
    const offset = Date.parse(`${sampleLocal}:00Z`) - sample
    const iso = new Date(wallTime - offset).toISOString()
    // Si la hora se repite, se elige la primera ocurrencia.
    if (toLocalInput(iso, tz) === local) return iso
  }
}

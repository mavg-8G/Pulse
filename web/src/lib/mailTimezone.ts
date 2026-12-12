import { deviceTimezone } from './dates'

export function mailTimezoneHeaders(): Record<string, string> {
  const zone = deviceTimezone('')
  return zone ? { 'X-Pulse-Mail-Timezone': zone } : {}
}

import { describe, expect, it, vi } from 'vitest'
import { detectLocationTimezone } from './locationTimezone'

describe('zona horaria por ubicación', () => {
  it.each([
    [40.4168, -3.7038, 'Europe/Madrid'],
    [-2.1894, -79.8891, 'America/Guayaquil'],
    [35.6762, 139.6503, 'Asia/Tokyo'],
  ])('convierte %s, %s a %s', async (latitude, longitude, zone) => {
    const getCurrentPosition = vi.fn<Geolocation['getCurrentPosition']>((resolve) => {
      resolve({ coords: { latitude, longitude, accuracy: 10 } } as GeolocationPosition)
    })
    const geolocation = { getCurrentPosition } as unknown as Geolocation
    await expect(detectLocationTimezone(geolocation)).resolves.toBe(zone)
    expect(getCurrentPosition).toHaveBeenCalledOnce()
    expect(getCurrentPosition.mock.calls[0][2]).toMatchObject({ maximumAge: 0, timeout: 8000 })
  })

  it.each([
    [1, 'El navegador no dio acceso a tu ubicación.'],
    [2, 'No se pudo obtener tu ubicación.'],
    [3, 'No se pudo obtener tu ubicación.'],
  ])('informa del error %s sin cambiar la zona', async (code, message) => {
    const geolocation = {
      getCurrentPosition: vi.fn<Geolocation['getCurrentPosition']>((_, reject) => {
        reject?.({ code } as GeolocationPositionError)
      }),
    } as unknown as Geolocation
    await expect(detectLocationTimezone(geolocation)).rejects.toThrow(message)
  })
})

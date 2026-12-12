export async function detectLocationTimezone(geolocation = navigator.geolocation): Promise<string> {
  if (!geolocation) throw new Error('La ubicación no está disponible en este dispositivo.')
  const { coords } = await new Promise<GeolocationPosition>((resolve, reject) => {
    geolocation.getCurrentPosition(resolve, (error) => {
      reject(new Error(error.code === 1 ? 'El navegador no dio acceso a tu ubicación.' : 'No se pudo obtener tu ubicación.'))
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 8000 })
  })
  try {
    // El mapa se carga solo al usar esta opción. Las coordenadas se resuelven localmente.
    const { default: lookup } = await import('@photostructure/tz-lookup')
    const zone = lookup(coords.latitude, coords.longitude)
    // Los navegadores antiguos pueden usar un catálogo de zonas anterior al mapa.
    new Intl.DateTimeFormat(undefined, { timeZone: zone })
    return zone
  } catch {
    throw new Error('No se pudo determinar la zona horaria con tu ubicación.')
  }
}

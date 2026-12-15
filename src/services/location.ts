export async function getBookingLocation() {
  if (!window.isSecureContext || !navigator.geolocation) {
    throw new Error('Open the booking link in a browser over HTTPS or on localhost.')
  }
  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    let best = Infinity
    const gps = navigator.geolocation
    const timer = window.setTimeout(() => {
      stop()
      const detail = Number.isFinite(best)
        ? `Best accuracy was ${Math.ceil(best)} m. Booking needs 100 m or better.`
        : 'No fresh location was available.'
      reject(new Error(`${detail} Enable precise location on your phone, move outdoors and retry, or scan the station QR.`))
    }, 25_000)
    let watch: number | undefined
    function stop() {
      window.clearTimeout(timer)
      if (watch !== undefined) gps.clearWatch(watch)
    }
    watch = gps.watchPosition(fix => {
      const age = Date.now() - fix.timestamp
      const accuracy = fix.coords.accuracy
      if (!Number.isFinite(age) || age > 30_000 || age < -5_000 || !Number.isFinite(accuracy) || accuracy <= 0) return
      best = Math.min(best, accuracy)
      if (accuracy > 100) return
      stop()
      resolve(fix)
    }, error => {
      if (error.code !== 1) return
      stop()
      reject(new Error('Allow location access in your browser settings or scan the station QR.'))
    }, { enableHighAccuracy: true, maximumAge: 0, timeout: 25_000 })
  })
  const { latitude, longitude, accuracy } = position.coords
  return { latitude, longitude, accuracy, timestamp: position.timestamp }
}

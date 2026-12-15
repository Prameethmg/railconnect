const apiBaseUrl = import.meta.env.VITE_API_BASE_URL ?? ''

export async function apiRequest<T>(
  path: string,
  init?: RequestInit,
): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, init)
  const responseText = await response.text()

  if (!response.ok) {
    let proximity: unknown
    let message = `Request failed (${response.status}).`
    if (responseText) {
      try {
        const payload = JSON.parse(responseText) as { error?: unknown; proximity?: unknown }
        proximity = payload.proximity
        if (typeof payload.error === 'string') message = payload.error
      } catch {
        message = `Request failed (${response.status}): ${responseText.slice(0, 180)}`
      }
    }
    throw Object.assign(new Error(message), { status: response.status, proximity })
  }

  try {
    return JSON.parse(responseText) as T
  } catch {
    throw new Error('The server returned an invalid response. Please try again.')
  }
}

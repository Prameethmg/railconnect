export type StationQrLinkMode = 'direct' | 'arattai'

function parseLinkMode(value: string | undefined): StationQrLinkMode {
  if (value === undefined || value === 'direct') return 'direct'
  if (value === 'arattai') return 'arattai'
  throw new Error('STATION_QR_LINK_MODE must be "direct" or "arattai".')
}

const rawTtlSeconds = process.env.STATION_QR_TOKEN_TTL_SECONDS ?? '120'
const tokenTtlSeconds = Number(rawTtlSeconds)
if (!/^\d+$/.test(rawTtlSeconds) || !Number.isSafeInteger(tokenTtlSeconds) || tokenTtlSeconds < 1) {
  throw new Error('STATION_QR_TOKEN_TTL_SECONDS must be a positive whole number.')
}

const publicAppBaseUrl = process.env.PUBLIC_APP_BASE_URL || process.env.RENDER_EXTERNAL_URL || 'http://127.0.0.1:5173'
let parsedPublicAppBaseUrl: URL
try {
  parsedPublicAppBaseUrl = new URL(publicAppBaseUrl)
} catch {
  throw new Error('PUBLIC_APP_BASE_URL must be an absolute URL.')
}
if (parsedPublicAppBaseUrl.protocol !== 'http:' && parsedPublicAppBaseUrl.protocol !== 'https:') {
  throw new Error('PUBLIC_APP_BASE_URL must use HTTP or HTTPS.')
}

export const stationQrConfig = {
  linkMode: parseLinkMode(process.env.STATION_QR_LINK_MODE),
  tokenTtlSeconds,
  publicAppBaseUrl: parsedPublicAppBaseUrl.toString(),
  arattaiClickToChatUrlTemplate: process.env.ARATTAI_CLICK_TO_CHAT_URL_TEMPLATE?.trim() ?? '',
}

export class StationQrConfigurationError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'StationQrConfigurationError'
  }
}

export function createStationQrLink(token: string): string {
  if (stationQrConfig.linkMode === 'arattai') {
    const template = stationQrConfig.arattaiClickToChatUrlTemplate
    if (!template || !template.includes('{token}')) {
      throw new StationQrConfigurationError(
        'Configure ARATTAI_CLICK_TO_CHAT_URL_TEMPLATE with a {token} placeholder before enabling Arattai links.',
      )
    }
    return template.replace('{token}', encodeURIComponent(token))
  }

  const baseUrl = new URL(stationQrConfig.publicAppBaseUrl)
  const appPath = baseUrl.pathname.endsWith('/')
    ? `${baseUrl.pathname}book`
    : `${baseUrl.pathname}/book`
  const bookingUrl = new URL(appPath, baseUrl.origin)
  bookingUrl.searchParams.set('token', token)
  return bookingUrl.toString()
}

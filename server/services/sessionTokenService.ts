import { createHash, randomBytes } from 'node:crypto'

const SESSION_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/

export function createBookingSessionCredential() {
  const token = randomBytes(32).toString('base64url')
  const tokenHash = createHash('sha256').update(token).digest('hex')
  return { token, tokenHash }
}

export function hashBookingSessionToken(value: unknown): string | undefined {
  if (typeof value !== 'string' || !SESSION_TOKEN_PATTERN.test(value)) return undefined
  return createHash('sha256').update(value).digest('hex')
}

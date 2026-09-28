import { createCipheriv, createDecipheriv, randomBytes, createHash } from 'crypto'

const PREFIX = 'v1:'

function getKey(): Buffer {
  const raw = process.env.COOKIE_ENCRYPTION_KEY || process.env.AUTH_SECRET
  if (!raw) {
    throw new Error('COOKIE_ENCRYPTION_KEY (or AUTH_SECRET) is required for secret encryption')
  }
  return createHash('sha256').update(raw).digest()
}

export function encryptSecret(value: string): string {
  const iv = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', getKey(), iv)
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()])
  const tag = cipher.getAuthTag()
  return PREFIX + Buffer.concat([iv, tag, encrypted]).toString('base64url')
}

export function decryptSecret(value: string): string {
  if (!value.startsWith(PREFIX)) return value
  const data = Buffer.from(value.slice(PREFIX.length), 'base64url')
  const iv = data.subarray(0, 12)
  const tag = data.subarray(12, 28)
  const encrypted = data.subarray(28)
  const decipher = createDecipheriv('aes-256-gcm', getKey(), iv)
  decipher.setAuthTag(tag)
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8')
}

export function maskSecret(value: string): string {
  if (value.length <= 8) return '********'
  return `${value.slice(0, 4)}…${value.slice(-4)}`
}

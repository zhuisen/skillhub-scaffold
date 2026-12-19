/**
 * Zero-login local workspace identity + strict Bearer device-token helpers.
 *
 * Pure UI scaffold mode: browser sessions automatically resolve to the local
 * workspace user (no login wall required). Device token endpoints (`/api/upload`
 * with `Authorization: Bearer skd_*`) remain strictly validated against stored hashes.
 */
import crypto from 'crypto'
import type { NextRequest, NextResponse } from 'next/server'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import type { User, UserRole } from '@/types'

export const SESSION_COOKIE_NAME = 'skillhub_scaffold_session'

export interface AuthPayload {
  userId: number
  username: string
  role: UserRole
}

const g = globalThis as unknown as { __scaffoldCookieSecret?: string }
function cookieSecret(): string {
  if (process.env.AUTH_SECRET && process.env.AUTH_SECRET.length >= 16) {
    return process.env.AUTH_SECRET
  }
  if (!g.__scaffoldCookieSecret) {
    g.__scaffoldCookieSecret = 'skillhub-scaffold-local-dev-secret-v3980'
  }
  return g.__scaffoldCookieSecret
}

function sign(payloadB64: string): string {
  return crypto.createHmac('sha256', cookieSecret()).update(payloadB64).digest('base64url')
}

export function createSessionToken(payload: AuthPayload): string {
  const body = Buffer.from(JSON.stringify({ ...payload, iat: Date.now() }), 'utf8').toString('base64url')
  return `${body}.${sign(body)}`
}

export function verifySessionToken(token: string | undefined | null): AuthPayload | null {
  if (!token) return null
  const [body, sig] = token.split('.')
  if (!body || !sig) return null
  const expected = sign(body)
  if (sig.length !== expected.length) return null
  if (!crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null
  try {
    const parsed = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Partial<AuthPayload>
    if (typeof parsed.userId !== 'number' || typeof parsed.username !== 'string') return null
    return {
      userId: parsed.userId,
      username: parsed.username,
      role: parsed.role === 'admin' ? 'admin' : 'user',
    }
  } catch {
    return null
  }
}

export function setAuthCookie(res: NextResponse, payload: AuthPayload): void {
  res.cookies.set(SESSION_COOKIE_NAME, createSessionToken(payload), {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  })
}

export function clearAuthCookie(res: NextResponse): void {
  res.cookies.set(SESSION_COOKIE_NAME, '', {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  })
}

function defaultWorkspacePayload(): AuthPayload {
  const first = getSandboxStore().users.find((u) => u.status === 'active')
  if (first) return { userId: first.id, username: first.username, role: first.role }
  return { userId: 1, username: 'admin', role: 'admin' }
}

/**
 * Resolves current local workspace user. No login wall is enforced — if no cookie
 * is present, returns the default local workspace user seamlessly.
 */
export async function getAuthPayload(request: NextRequest | Request): Promise<AuthPayload | null> {
  const cookieHeader = request.headers.get('cookie') ?? ''
  const match = cookieHeader.match(new RegExp(`(?:^|;\\s*)${SESSION_COOKIE_NAME}=([^;]+)`))
  const token = match ? decodeURIComponent(match[1]) : null
  const verified = verifySessionToken(token)
  if (verified) {
    const user = getSandboxStore().users.find((u) => u.id === verified.userId && u.status === 'active')
    if (user) return { userId: user.id, username: user.username, role: user.role }
  }
  return defaultWorkspacePayload()
}

export function getUserById(userId: number): User | null {
  return getSandboxStore().users.find((u) => u.id === userId) ?? null
}

/* ── Device tokens (`skd_*` Bearer auth for Chrome extension / sync devices) ── */

export function generateDeviceToken(): string {
  return `skd_${crypto.randomBytes(32).toString('hex')}`
}

export function hashDeviceToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex')
}

export async function verifyDeviceToken(rawToken: string): Promise<AuthPayload | null> {
  if (!rawToken.startsWith('skd_')) return null
  const hash = hashDeviceToken(rawToken)
  const store = getSandboxStore()
  const row = store.deviceTokens.find((d) => d.tokenHash === hash)
  if (!row) return null
  const user = store.users.find((u) => u.id === row.userId && u.status === 'active')
  if (!user) return null
  row.lastUsedAt = new Date().toISOString()
  return { userId: user.id, username: user.username, role: user.role }
}

import { SignJWT, jwtVerify } from 'jose'
import bcrypt from 'bcryptjs'
import { db } from './db'
import { users } from './db/schema'
import { eq } from 'drizzle-orm'

export const AUTH_COOKIE = 'skillhub_session'
/* 7-day session. Override with SESSION_DAYS env var if needed. */
const SESSION_DAYS = Math.max(1, Number(process.env.SESSION_DAYS) || 7)
export const AUTH_COOKIE_MAX_AGE = 60 * 60 * 24 * SESSION_DAYS
const TOKEN_EXP = `${SESSION_DAYS}d`

/* The Secure flag on a cookie tells browsers "only send back over HTTPS".
   In dev (http://localhost) we must NOT set it or the browser will receive
   the cookie at login then refuse to send it on subsequent requests, looking
   like every refresh logs the user out. We detect HTTPS via x-forwarded-proto
   (set by cloudflared / reverse proxies) or fall back to NODE_ENV signal. */
export function shouldSecureCookie(request: { headers: { get(name: string): string | null } }): boolean {
  const proto = request.headers.get('x-forwarded-proto')
  if (proto === 'https') return true
  if (proto === 'http') return false
  /* No proxy header — only set Secure if we're confident we're on HTTPS. */
  return false
}

/* 跨子域 SSO：设 AUTH_COOKIE_DOMAIN=.example.com 后，会话 cookie 共享给同注册域的兄弟子域
   （finance.example.com 由其后端调 /api/auth/me 校验此 cookie 实现免登录）。不设（本地 dev /
   默认）→ host-only cookie，行为不变。仅放宽到自有子域，是有意的作用域扩展。 */
export const AUTH_COOKIE_DOMAIN = process.env.AUTH_COOKIE_DOMAIN || undefined

/* 会话 cookie 统一属性（login 设 / logout 清 共用，作用域一致才能正确清除）。 */
export function sessionCookieOptions(
  request: { headers: { get(name: string): string | null } },
  maxAge: number,
) {
  /* 设了父域共享（生产 SSO）时强制 Secure：父域 cookie + 非 Secure = 任何 HTTP 子域都能收到明文 JWT，
     且 X-Forwarded-Proto 可被伪造使 secure 降级。父域共享只在生产 https 用，故此处钉死 Secure。 */
  return {
    httpOnly: true,
    secure: AUTH_COOKIE_DOMAIN ? true : shouldSecureCookie(request),
    sameSite: 'lax' as const,
    path: '/',
    maxAge,
    ...(AUTH_COOKIE_DOMAIN ? { domain: AUTH_COOKIE_DOMAIN } : {}),
  }
}

const RAW_AUTH_SECRET = process.env.AUTH_SECRET
const KNOWN_DEFAULT_SECRETS = new Set([
  'change-me',
  'change-me-dev-only',
  'change-me-in-production',
  'change-me-use-openssl-rand-hex-32',
  'skill-hub-secret-key-change-in-production',
])
if (process.env.NODE_ENV === 'production') {
  if (
    !RAW_AUTH_SECRET ||
    RAW_AUTH_SECRET.startsWith('change-me') ||
    KNOWN_DEFAULT_SECRETS.has(RAW_AUTH_SECRET) ||
    Buffer.byteLength(RAW_AUTH_SECRET, 'utf8') < 32
  ) {
    throw new Error(
      'AUTH_SECRET must be set to a strong random value in production ' +
      '(>= 32 bytes, not a known default). Generate one with: openssl rand -hex 32'
    )
  }
}
const SECRET = new TextEncoder().encode(RAW_AUTH_SECRET || 'change-me-dev-only')
const ALG = 'HS256'

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10)
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash)
}

export async function createToken(userId: number, role: string): Promise<string> {
  return new SignJWT({ userId, role })
    .setProtectedHeader({ alg: ALG })
    .setExpirationTime(TOKEN_EXP)
    .setIssuedAt()
    .sign(SECRET)
}

export async function verifyToken(token: string): Promise<{ userId: number; role: string } | null> {
  try {
    const { payload } = await jwtVerify(token, SECRET)
    return { userId: payload.userId as number, role: payload.role as string }
  } catch {
    return null
  }
}

export async function getUserFromToken(token: string) {
  const payload = await verifyToken(token)
  if (!payload) return null
  const [user] = await db.select().from(users).where(eq(users.id, payload.userId)).limit(1)
  /* 禁用账号即时失效：否则已签发 JWT 在 7 天 TTL 内仍能过 /me（含 finance 跨子域 SSO）。
     login 只在签发时查一次 status，这里补上每次校验都查，使撤权/禁用立即生效。 */
  if (!user || user.status !== 'active') return null
  return user
}

interface RequestLike {
  cookies?: { get(name: string): { value: string } | undefined }
  headers: { get(name: string): string | null }
}

function tokenFromRequest(request: RequestLike): string | null {
  const cookie = request.cookies?.get?.(AUTH_COOKIE)?.value
  if (cookie) return cookie
  const auth = request.headers.get('authorization')
  if (auth?.toLowerCase().startsWith('bearer ')) return auth.slice(7).trim()
  return null
}

export async function getUserFromRequest(request: RequestLike) {
  const token = tokenFromRequest(request)
  if (!token) return null
  const user = await getUserFromToken(token)
  if (user) {
    /* Mirror getAuthPayload's liveness ping so /me, /profile, etc. also count
       toward "last active". Throttled to once per hour per user. */
    void touchLastActive(user.id)
  }
  return user
}

/* In-process throttle so we don't hammer the DB with lastActiveAt UPDATEs on
   every API call. Key: userId. Value: epoch ms of last UPDATE we issued. */
const LAST_ACTIVE_TTL_MS = 60 * 60 * 1000  /* 1 hour */
const lastActiveCache = new Map<number, number>()

async function touchLastActive(userId: number): Promise<void> {
  const now = Date.now()
  const prev = lastActiveCache.get(userId) ?? 0
  if (now - prev < LAST_ACTIVE_TTL_MS) return
  lastActiveCache.set(userId, now)
  try {
    await db.update(users).set({ lastActiveAt: new Date(now) }).where(eq(users.id, userId))
  } catch {
    /* fall back: clear cache entry so next call retries */
    lastActiveCache.delete(userId)
  }
}

export async function getAuthPayload(request: RequestLike) {
  const token = tokenFromRequest(request)
  if (!token) return null
  const payload = await verifyToken(token)
  /* Best-effort liveness ping (throttled to once per hour per user). Fire-and-
     forget so the auth check itself stays fast. */
  if (payload) {
    void touchLastActive(payload.userId)
  }
  return payload
}

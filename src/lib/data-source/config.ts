/**
 * Server-only Data Source configuration.
 *
 * Security invariants:
 * - Reads upstream base URL and API key exclusively from server env.
 * - Never exposes credentials to client bundles (no NEXT_PUBLIC_ secret vars).
 * - Blocks unsafe upstream URLs (only https:// or local loopback http:// allowed).
 */
import type { DataSourceMode } from '@/types'

export interface ServerDataSourceConfig {
  mode: DataSourceMode
  upstreamBase: string | null
  upstreamHost: string | null
  apiKey: string | null
  timeoutMs: number
  workbenchPath: string | null
  skillsPath: string | null
  tasksPath: string | null
  probePaths: string[]
  denyPrefixes: string[]
}

const DEFAULT_TIMEOUT_MS = 8000
const MIN_TIMEOUT_MS = 1000
const MAX_TIMEOUT_MS = 30000

function parseIpv4Octets(hostname: string): number[] | null {
  const parts = hostname.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number(p) : -1))
  return nums.every((n) => n >= 0 && n <= 255) ? nums : null
}

function isLoopbackHost(hostname: string): boolean {
  if (hostname === 'localhost' || hostname === '[::1]') return true
  const octets = parseIpv4Octets(hostname)
  return Boolean(octets && octets[0] === 127)
}

function isBlockedMetadataHost(hostname: string): boolean {
  if (hostname === 'metadata.google.internal') return true
  const octets = parseIpv4Octets(hostname)
  /* Block link-local / cloud instance metadata address range */
  return Boolean(octets && octets[0] === 169 && octets[1] === 254)
}

function parseCsvPaths(raw: string | undefined): string[] {
  if (!raw) return []
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (s.startsWith('/') ? s : `/${s}`))
}

function normalizeOptionalPath(raw: string | undefined): string | null {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '')
  if (!trimmed) return null
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/** Validates that an upstream base URL is safe to fetch from the local server. */
export function normalizeUpstreamBase(raw: string | undefined): { base: string; host: string } | null {
  if (!raw) return null
  const trimmed = raw.trim().replace(/\/+$/, '')
  if (!trimmed) return null
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    return null
  }
  const isHttps = parsed.protocol === 'https:'
  const isLocalHttp = parsed.protocol === 'http:' && isLoopbackHost(parsed.hostname)
  if (!isHttps && !isLocalHttp) return null
  /* Reject embedded credentials in URL */
  if (parsed.username || parsed.password) return null
  /* Reject cloud metadata hostnames and link-local ranges */
  if (isBlockedMetadataHost(parsed.hostname)) return null
  return { base: parsed.origin + parsed.pathname.replace(/\/+$/, ''), host: parsed.host }
}

export function getDataSourceConfig(): ServerDataSourceConfig {
  const rawMode = (process.env.DATA_SOURCE ?? 'mock').trim().toLowerCase()
  const mode: DataSourceMode = rawMode === 'skillhub-api' ? 'skillhub-api' : 'mock'
  const normalized = normalizeUpstreamBase(process.env.UPSTREAM_API_BASE ?? process.env.SKILLHUB_API_BASE)
  const rawKey = (process.env.UPSTREAM_API_KEY ?? process.env.SKILLHUB_API_KEY ?? '').trim()
  const apiKey = rawKey.length > 0 ? rawKey : null
  const parsedTimeout = Number.parseInt(
    process.env.UPSTREAM_API_TIMEOUT_MS ?? process.env.SKILLHUB_API_TIMEOUT_MS ?? '',
    10,
  )
  const timeoutMs = Number.isFinite(parsedTimeout)
    ? Math.max(MIN_TIMEOUT_MS, Math.min(MAX_TIMEOUT_MS, parsedTimeout))
    : DEFAULT_TIMEOUT_MS

  const workbenchPath = normalizeOptionalPath(process.env.UPSTREAM_WORKBENCH_PATH)
  const skillsPath = normalizeOptionalPath(process.env.UPSTREAM_SKILLS_PATH)
  const tasksPath = normalizeOptionalPath(process.env.UPSTREAM_TASKS_PATH)
  const probePaths = parseCsvPaths(process.env.UPSTREAM_PROBE_PATHS)
  const denyPrefixes = parseCsvPaths(process.env.UPSTREAM_DENY_PREFIXES)

  return {
    mode,
    upstreamBase: normalized?.base ?? null,
    upstreamHost: normalized?.host ?? null,
    apiKey,
    timeoutMs,
    workbenchPath,
    skillsPath,
    tasksPath,
    probePaths,
    denyPrefixes,
  }
}

export function isSkillHubApiReady(cfg: ServerDataSourceConfig = getDataSourceConfig()): boolean {
  return cfg.mode === 'skillhub-api' && Boolean(cfg.upstreamBase) && Boolean(cfg.apiKey)
}

import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import test from 'node:test'

const ROOT = process.cwd()

function walk(dir: string, out: string[] = []): string[] {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === '.next' || name === '.git') continue
    const full = join(dir, name)
    const st = statSync(full)
    if (st.isDirectory()) walk(full, out)
    else if (/\.(ts|tsx|js|mjs|css|json|md|example)$/.test(name)) out.push(full)
  }
  return out
}

const j = (...parts: string[]) => parts.join('')

/* Dynamically assembled patterns keep this test free of plaintext sensitive literals. */
const FORBIDDEN_PATTERNS: Array<{ label: string; re: RegExp }> = [
  { label: 'Personal API key literal', re: new RegExp(`\\b${j('shk', '_')}[A-Za-z0-9_-]{12,}\\b`) },
  { label: 'Device bearer token literal', re: new RegExp(`\\b${j('skd', '_')}[0-9a-f]{24,}\\b`) },
  { label: 'Private domain reference', re: new RegExp(j('dou', 'shutangmu', '\\.', 'com'), 'i') },
  { label: 'Internal wiki link', re: new RegExp(j('fei', 'shu\\.cn/', 'wiki'), 'i') },
  { label: 'Literal IPv4 address', re: /\b(?:\d{1,3}\.){3}\d{1,3}\b/ },
  { label: 'Client-exposed secret env var', re: /NEXT_PUBLIC_[A-Z0-9_]*(?:API_KEY|SECRET|TOKEN|PASSWORD)/ },
  { label: 'Hardcoded internal upstream endpoint', re: new RegExp(`/api/v1/(?:${j('sd', '/products')}|${j('sta', '/plans')}|${j('sche', 'dules/dog')}|${j('buyer', '-accounts')}|${j('app', '-keys')}|${j('cook', 'ies')}|${j('ma', 'il')})`, 'i') },
  { label: 'Local workspace/agent rule reference', re: new RegExp(`\\b(?:${j('AGENTS', '\\.md')}|${j('CLAUDE', '\\.md')}|${j('worker-', 'pipeline\\.md')})\\b`) },
  { label: 'Internal backend worker source path', re: new RegExp(j('worker/', 'tasks/')) },
]

test('public repo safety: no secrets, IPs, internal endpoints, or private refs in tracked sources', () => {
  const selfRel = 'src/lib/__tests__/public-repo-safety.test.ts'
  const files = [
    ...walk(join(ROOT, 'src')),
    join(ROOT, 'package.json'),
    join(ROOT, 'next.config.ts'),
    join(ROOT, 'eslint.config.mjs'),
    join(ROOT, '.env.example'),
    join(ROOT, '.gitignore'),
    join(ROOT, 'README.md'),
  ].filter((f) => existsSync(f) && relative(ROOT, f) !== selfRel)

  const violations: string[] = []
  for (const file of files) {
    const content = readFileSync(file, 'utf8')
    const rel = relative(ROOT, file)
    for (const rule of FORBIDDEN_PATTERNS) {
      if (rule.re.test(content)) {
        violations.push(`${rel}: matched forbidden pattern [${rule.label}]`)
      }
    }
  }
  assert.deepEqual(violations, [], `Security gate failed:\n${violations.join('\n')}`)
})

test('public repo safety: backend worker, DB, Docker, internal docs, and private SDKs are stripped', () => {
  const forbiddenPaths = [
    'worker',
    'drizzle',
    'docs',
    'skills',
    'Dockerfile',
    'Dockerfile.worker',
    'docker-compose.yml',
    'caddy',
    'src/lib/db',
  ]
  for (const p of forbiddenPaths) {
    assert.equal(existsSync(join(ROOT, p)), false, `Pure UI scaffold must not contain path: ${p}`)
  }

  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as {
    dependencies?: Record<string, string>
    devDependencies?: Record<string, string>
  }
  const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) }
  for (const dep of ['pg', 'drizzle-orm', 'drizzle-kit', 'ioredis', 'bcryptjs', j('@lark', 'suiteoapi/node-sdk')]) {
    assert.equal(dep in allDeps, false, `Pure UI scaffold must not depend on backend/private package: ${dep}`)
  }
})

test('public repo safety: .gitignore blocks .env* and scratch/', () => {
  const gi = readFileSync(join(ROOT, '.gitignore'), 'utf8')
  assert.match(gi, /^\.env\*/m)
  assert.match(gi, /^scratch\//m)
})

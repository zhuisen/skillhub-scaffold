import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeUpstreamBase } from '@/lib/data-source/config'
import {
  DEFAULT_DENIED_PREFIXES,
  mapV1Skill,
  mapV1Task,
  sanitizeUpstreamError,
  validateUpstreamV1Path,
} from '@/lib/data-source/skillhub-api'
import { generateDeviceToken, hashDeviceToken, verifyDeviceToken } from '@/lib/auth'
import { generateDemoTaskId, getSandboxStore, resetSandboxStore } from '@/lib/data-source/mock-store'
import { isValidTaskId } from '@/lib/task-id'
import { DELETE as proxyDelete, PATCH as proxyPatch, POST as proxyPost, PUT as proxyPut } from '@/app/api/skillhub-proxy/[...path]/route'

test('normalizeUpstreamBase: allows https and local loopback http, blocks SSRF & embedded creds', () => {
  assert.deepEqual(normalizeUpstreamBase('https://upstream.example.com/'), {
    base: 'https://upstream.example.com',
    host: 'upstream.example.com',
  })
  assert.deepEqual(normalizeUpstreamBase('http://localhost:4010'), {
    base: 'http://localhost:4010',
    host: 'localhost:4010',
  })
  const metadataHost = [169, 254, 169, 254].join('.')
  assert.equal(normalizeUpstreamBase('http://remote.example.com'), null)
  assert.equal(normalizeUpstreamBase(`http://${metadataHost}/latest`), null)
  assert.equal(normalizeUpstreamBase('https://user:pass@upstream.example.com'), null)
  assert.equal(normalizeUpstreamBase('not-a-url'), null)
})

test('validateUpstreamV1Path: enforces versioned API allowlist and blocks traversal/denied prefixes', () => {
  assert.deepEqual(validateUpstreamV1Path('/api/v1/items'), { ok: true, path: '/api/v1/items' })
  assert.deepEqual(validateUpstreamV1Path('/api/v1/resources/demo-1'), { ok: true, path: '/api/v1/resources/demo-1' })

  assert.equal(validateUpstreamV1Path('/api/items').ok, false)
  assert.equal(validateUpstreamV1Path('/api/v1/items/../admin').ok, false)
  assert.equal(validateUpstreamV1Path('/api/v1/items?foo=1').ok, false)

  for (const denied of DEFAULT_DENIED_PREFIXES) {
    assert.equal(validateUpstreamV1Path(denied).ok, false, `Must deny ${denied}`)
    assert.equal(validateUpstreamV1Path(`${denied}/list`).ok, false, `Must deny ${denied}/list`)
  }
  assert.equal(validateUpstreamV1Path('/api/v1/restricted/list', ['/api/v1/restricted']).ok, false)
})

test('sanitizeUpstreamError: redacts API keys and bearer headers', () => {
  const fakeKey = ['shk', 'testSecretKeyValue123456'].join('_')
  const cleaned = sanitizeUpstreamError(`Failed with Bearer abc123 and ${fakeKey}`)
  assert.equal(cleaned.includes(fakeKey), false)
  assert.equal(cleaned.includes('abc123'), false)
  assert.match(cleaned, /\[REDACTED/)
})

test('mapV1Task & mapV1Skill: map versioned Open API contracts into UI types', () => {
  const task = mapV1Task({
    id: '20261219abc123',
    skill: 'demo_skill',
    title: 'API 镜像任务',
    status: 'completed',
    progress: 100,
    created_at: '2026-12-19T06:00:00.000Z',
  })
  assert.equal(task.id, '20261219abc123')
  assert.equal(task.status, 'completed')
  assert.equal(task.source, 'skillhub-api')
  assert.equal(task.progress?.percent, 100)

  const skill = mapV1Skill({
    key: 'demo_skill',
    name: '示例技能',
    description: '测试描述',
    needs_files: false,
    params_schema: {
      properties: {
        mode: { type: 'string', title: '模式', enum: ['fast', 'full'], default: 'fast' },
        limit: { type: 'integer', title: '条数', default: 50 },
      },
      required: ['mode'],
    },
  })
  assert.equal(skill.name, 'demo_skill')
  assert.equal(skill.fields.length, 2)
  assert.equal(skill.fields[0].type, 'radio')
  assert.equal(skill.fields[1].type, 'number')
})

test('deviceTokens lifecycle: create, verify Bearer token, revoke', async () => {
  resetSandboxStore()
  const store = getSandboxStore()
  const token = generateDeviceToken()
  assert.match(token, /^skd_[0-9a-f]{64}$/)

  store.deviceTokens.push({
    id: 901,
    userId: 1,
    name: 'Test Extension',
    tokenHash: hashDeviceToken(token),
    createdAt: new Date().toISOString(),
    lastUsedAt: null,
  })

  const auth = await verifyDeviceToken(token)
  assert.equal(auth?.userId, 1)
  assert.equal(auth?.role, 'admin')
  assert.ok(store.deviceTokens[0].lastUsedAt)

  store.deviceTokens.length = 0
  assert.equal(await verifyDeviceToken(token), null)
})

test('skillhub-proxy route enforces strictly read-only (405 on all write methods)', async () => {
  for (const handler of [proxyPost, proxyPut, proxyPatch, proxyDelete]) {
    const res = await handler()
    assert.equal(res.status, 405)
  }
})

test('mock-store task IDs all pass middleware isValidTaskId gate', () => {
  const store = resetSandboxStore()
  for (const t of store.tasks) {
    assert.equal(isValidTaskId(t.id), true, `Seeded taskId ${t.id} failed isValidTaskId`)
  }
  const gen = generateDemoTaskId()
  assert.equal(isValidTaskId(gen), true, `Generated taskId ${gen} failed isValidTaskId`)
})

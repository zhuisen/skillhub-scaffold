import { test } from 'node:test'
import assert from 'node:assert/strict'

import { scrubTaskSecrets, scrubTaskRow } from '@/lib/task-secrets'

test('scrubTaskSecrets removes explicit cookie/key secret fields', () => {
  const input = {
    asins: ['B0ABCDEFGH'],
    keywords: ['mug'],
    _cookies: [{ id: 1, value: 'Sprite-X-Token=secret' }],
    _sif_cookies: [{ id: 2, value: 'sif_token=secret.jwt.here' }],
    _api_keys: ['sk-secret-key'],
  }
  const out = scrubTaskSecrets(input) as Record<string, unknown>
  assert.deepEqual(out.asins, ['B0ABCDEFGH'])
  assert.deepEqual(out.keywords, ['mug'])
  assert.ok(!('_cookies' in out), '_cookies must be stripped')
  assert.ok(!('_sif_cookies' in out), '_sif_cookies must be stripped')
  assert.ok(!('_api_keys' in out), '_api_keys must be stripped')
})

/* Invariant test for the bug class: ANY underscore-prefixed worker-internal
 * field must be stripped, not just the three known cookie/key fields. New
 * internal plumbing added later (e.g. a hypothetical `_session_token`) is
 * covered without touching the scrubber. */
test('scrubTaskSecrets strips all underscore-prefixed internal fields', () => {
  const input = {
    months: ['2025-01'],
    country: 'US',
    _items: [{ keyword: 'x', month: '2025-01' }],
    _retry_pending: true,
    _original_title: 'orig',
    _dropped_old_months_api: ['199001(420月前)'],
    _future_secret_field: 'whatever',
  }
  const out = scrubTaskSecrets(input) as Record<string, unknown>
  assert.deepEqual(Object.keys(out).sort(), ['country', 'months'])
  for (const key of Object.keys(out)) {
    assert.ok(!key.startsWith('_'), `leaked underscore field: ${key}`)
  }
})

/* The reanalyze banner (src/app/(app)/tasks/[taskId]/page.tsx) renders
 * inputParams._reanalyze_reason / _reanalyze_from — these underscore fields are
 * non-secret UI metadata and must survive scrubbing, while injected secrets
 * sitting next to them are still stripped. */
test('scrubTaskSecrets keeps client-safe _reanalyze_* but strips secrets beside them', () => {
  const input = {
    asins: ['B0ABCDEFGH'],
    _reanalyze_reason: '广告位报表口径变了',
    _reanalyze_from: 'example_export-0042',
    _sif_cookies: ['sif_token=secret'],
    _token: 'some-future-secret',
  }
  const out = scrubTaskSecrets(input) as Record<string, unknown>
  assert.equal(out._reanalyze_reason, '广告位报表口径变了')
  assert.equal(out._reanalyze_from, 'example_export-0042')
  assert.ok(!('_sif_cookies' in out), '_sif_cookies must be stripped')
  assert.ok(!('_token' in out), 'unknown underscore field must be stripped (default-deny)')
})

test('scrubTaskSecrets preserves non-underscore display fields verbatim', () => {
  const input = {
    asins: 'B0ABCDEFGH',
    keywords: ['mug', 'cup'],
    months: ['2025-01', '2025-02'],
    country: 'DE',
    granularity: 'month',
    tag_mode: 'seasonal',
  }
  const out = scrubTaskSecrets(input)
  assert.deepEqual(out, input)
})

test('scrubTaskSecrets never mutates its input', () => {
  const input = { asins: ['B0X'], _cookies: ['secret'] }
  const out = scrubTaskSecrets(input) as Record<string, unknown>
  assert.ok('_cookies' in input, 'input must keep _cookies (worker still needs it)')
  assert.ok(!('_cookies' in out), 'output must drop _cookies')
  assert.notEqual(out, input, 'must return a fresh object')
})

test('scrubTaskSecrets handles null / non-object input', () => {
  assert.equal(scrubTaskSecrets(null), null)
  assert.equal(scrubTaskSecrets(undefined), undefined)
  // arrays pass through untouched (inputParams is always an object or null)
  const arr = [1, 2]
  assert.equal(scrubTaskSecrets(arr), arr)
})

test('scrubTaskRow scrubs inputParams on a task row, leaves null rows alone', () => {
  const row = { id: 't1', status: 'queued', inputParams: { asins: ['B0Y'], _sif_cookies: ['s'] } }
  const out = scrubTaskRow(row)
  assert.equal(out, row, 'returns same row for chaining')
  assert.ok(!('_sif_cookies' in (row.inputParams as Record<string, unknown>)))

  const nullRow = { id: 't2', inputParams: null }
  assert.doesNotThrow(() => scrubTaskRow(nullRow))
  assert.equal(nullRow.inputParams, null)
})

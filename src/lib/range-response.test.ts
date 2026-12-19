/* Range 解析回归（2026-08-07 下载链路优化批）。
   语义:单段 Range → {start,end};多段/非法 → null(退 200 全量);
   起点越界/空后缀 → 'unsatisfiable'(416)。 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseRangeHeader } from './range-response'

const SIZE = 1000

test('无 header / 空文件 → null(200 全量)', () => {
  assert.equal(parseRangeHeader(null, SIZE), null)
  assert.equal(parseRangeHeader('bytes=0-99', 0), null)
})

test('标准区间 bytes=0-99', () => {
  assert.deepEqual(parseRangeHeader('bytes=0-99', SIZE), { start: 0, end: 99 })
})

test('开区间 bytes=200- → 到文件尾(断点续传主形态)', () => {
  assert.deepEqual(parseRangeHeader('bytes=200-', SIZE), { start: 200, end: SIZE - 1 })
})

test('后缀区间 bytes=-100 → 最后 100 字节', () => {
  assert.deepEqual(parseRangeHeader('bytes=-100', SIZE), { start: 900, end: 999 })
})

test('后缀超长 bytes=-5000 → 全文件', () => {
  assert.deepEqual(parseRangeHeader('bytes=-5000', SIZE), { start: 0, end: 999 })
})

test('end 越界收敛到 size-1', () => {
  assert.deepEqual(parseRangeHeader('bytes=500-99999', SIZE), { start: 500, end: 999 })
})

test('起点越界 → unsatisfiable(416)', () => {
  assert.equal(parseRangeHeader('bytes=1000-', SIZE), 'unsatisfiable')
  assert.equal(parseRangeHeader('bytes=2000-3000', SIZE), 'unsatisfiable')
})

test('end < start → unsatisfiable', () => {
  assert.equal(parseRangeHeader('bytes=500-100', SIZE), 'unsatisfiable')
})

test('空后缀 bytes=-0 → unsatisfiable', () => {
  assert.equal(parseRangeHeader('bytes=-0', SIZE), 'unsatisfiable')
})

test('多段/非法语法 → null(忽略 Range 退 200,RFC 允许)', () => {
  assert.equal(parseRangeHeader('bytes=0-99,200-299', SIZE), null)
  assert.equal(parseRangeHeader('bytes=abc-def', SIZE), null)
  assert.equal(parseRangeHeader('items=0-99', SIZE), null)
  assert.equal(parseRangeHeader('bytes=-', SIZE), null)
})

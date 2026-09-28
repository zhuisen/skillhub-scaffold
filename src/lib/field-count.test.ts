import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { validateListInput } from './field-count'

describe('validateListInput — 列表框错配前置拦截（AGENTS.md §5）', () => {
  it('ASIN 框粘了关键词 → 拦（0 个可提取 ASIN）', () => {
    const err = validateListInput('plant cages\ntomato support\ngarden trellis', 'ASIN')
    assert.ok(err && err.includes('需要 ASIN'), `应拦截, got: ${err}`)
  })

  it('ASIN 框正常输入（裸 ASIN / URL 混排 / 逗号分隔）→ 放行', () => {
    assert.equal(validateListInput('B0ABCDEFGH', 'ASIN'), null)
    assert.equal(validateListInput('https://www.amazon.com/dp/B0ABCDEFGH?th=1', 'ASIN'), null)
    assert.equal(validateListInput('B0ABCDEFGH, B0AAAA1111', 'ASIN'), null)
  })

  it('关键词框粘了 ASIN 列表（占比 ≥50%）→ 拦', () => {
    const err = validateListInput('B0ABCDEFGH\nB0AAAA1111\nB0BBBB2222', '关键词')
    assert.ok(err && err.includes('需要关键词'), `应拦截, got: ${err}`)
    // 一半是 ASIN 也拦（1 关键词 + 1 ASIN）
    assert.ok(validateListInput('tomato cage\nB0ABCDEFGH', '关键词'))
  })

  it('关键词框少数混入 ASIN 形态（<50%）→ 放行（合法长尾）', () => {
    assert.equal(validateListInput('tomato cage\ngarden stake\nplant support\nB0ABCDEFGH', '关键词'), null)
  })

  it('关键词框正常输入 → 放行', () => {
    assert.equal(validateListInput('tomato cage\ngarden trellis', '关键词'), null)
  })

  it('空文本 / 未知单位 → 放行（空由必填校验管；判不出单位不硬拦）', () => {
    assert.equal(validateListInput('', 'ASIN'), null)
    assert.equal(validateListInput('   ', '关键词'), null)
    assert.equal(validateListInput('anything', null), null)
    assert.equal(validateListInput('anything', '月份'), null)
  })
})

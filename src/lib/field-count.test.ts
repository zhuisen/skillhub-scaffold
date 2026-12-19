import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { validateListInput } from './field-count'

describe('validateListInput — 列表框错配前置拦截', () => {
  it('ID 框粘了关键词 → 拦（0 个可提取 ID）', () => {
    const err = validateListInput('alpha item\nbeta report\ngamma sync', 'ID')
    assert.ok(err && err.includes('有效 ID'), `应拦截, got: ${err}`)
  })

  it('ID 框正常输入 → 放行', () => {
    assert.equal(validateListInput('ID-1001', 'ID'), null)
    assert.equal(validateListInput('https://example.com/item/ID-1001?tab=1', 'ID'), null)
    assert.equal(validateListInput('ID-1001, ID-2002', 'ID'), null)
  })

  it('关键词框粘了编号列表（占比 ≥50%）→ 拦', () => {
    const err = validateListInput('ID-1001\nID-2002\nID-3003', '关键词')
    assert.ok(err && err.includes('需要关键词'), `应拦截, got: ${err}`)
    assert.ok(validateListInput('normal keyword\nID-1001', '关键词'))
  })

  it('关键词框少数混入编号形态（<50%）→ 放行', () => {
    assert.equal(validateListInput('alpha\nbeta\ngamma\nID-1001', '关键词'), null)
  })

  it('关键词框正常输入 → 放行', () => {
    assert.equal(validateListInput('analytics\nreporting', '关键词'), null)
  })

  it('空文本 / 未知单位 → 放行', () => {
    assert.equal(validateListInput('', 'ID'), null)
    assert.equal(validateListInput('   ', '关键词'), null)
    assert.equal(validateListInput('anything', null), null)
    assert.equal(validateListInput('anything', '月份'), null)
  })
})

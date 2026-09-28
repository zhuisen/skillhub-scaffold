import { describe, it } from 'node:test'
import assert from 'node:assert/strict'

import { isValidTaskId } from './task-id'

describe('isValidTaskId', () => {
  it('接受正常路径（Redis 计数器）的纯数字 ID', () => {
    assert.equal(isValidTaskId('202607220005'), true)
    assert.equal(isValidTaskId('20260513143805'), true)
  })

  it('★接受 Redis 降级 fallback 的 YYYYMMDD-<16hex> ID', () => {
    // generateTaskId 在 Redis 不可用时产出这种形态；此前校验只认纯数字 →
    // middleware 400 → 任务详情永久白屏、无法重试/取消/下载。
    assert.equal(isValidTaskId('20260729-02d0fe3cbedaf145'), true)
    assert.equal(isValidTaskId('20260514-9722ccd27bc36051'), true)
    assert.equal(isValidTaskId('20260619-d07764301dd82b4e'), true)
  })

  it('拒绝路径穿越与非法字符（校验器的本职）', () => {
    for (const bad of [
      '../../etc/passwd', '2026/07/22', '20260722..0005', 'abc',
      '20260729-ZZZZ', '20260729-02d0fe3cbedaf145/x', '', '2026 0722',
      '20260729_02d0fe3cbedaf145', '20260729-02d0fe3cbedaf145-extra',
    ]) {
      assert.equal(isValidTaskId(bad), false, `应拒绝: ${bad}`)
    }
  })

  it('拒绝超长 ID', () => {
    assert.equal(isValidTaskId('1'.repeat(33)), false)
  })

  it('不变量：hex 尾巴必须恰好 16 位（对齐 randomBytes(8).toString("hex")）', () => {
    assert.equal(isValidTaskId('20260729-02d0fe3cbedaf14'), false)   // 15 位
    assert.equal(isValidTaskId('20260729-02d0fe3cbedaf1456'), false) // 18 位
  })
})

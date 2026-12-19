/* Task ID 有**两种**合法形态，必须与 `generateTaskId`（src/lib/tasks.ts）逐字对齐：
   ① 正常路径（Redis 计数器）：`YYYYMMDD` + 4 位序号 → 纯数字，如 `202607220005`
   ② Redis 不可用时的 fallback：`YYYYMMDD-<16 位 hex>`，如 `20260729-02d0fe3cbedaf145`

   ★2026-07-29 修：此前只认 ①（`/^[0-9]+$/` 且 ≤20 字符）。Redis 一抖用 fallback 建出的
     任务，其后所有 `/api/tasks/<id>` 请求都被 `src/middleware.ts` 判 400 →
     **任务详情页永久白屏，且无法重试 / 取消 / 下载产物**（本地实测 3 条这种任务）。
     生成器与校验器口径不一致 = 能创建但永远打不开的任务。改动 ID 生成格式风险更大
     （fallback 的 64-bit 熵是防撞设计，且 `-` 前缀天然标记「Redis 降级期创建」），
     故这里放宽校验对齐生成器。

   校验目的是**防路径穿越**（taskId 会被当作产物目录名使用），`[0-9a-f]` 与单个 `-`
   都不含 `/`、`.`、`\`，安全。 */
const TASK_ID_RE = /^[0-9]+(-[0-9a-f]{16})?$/
const MAX_TASK_ID_LENGTH = 32

export function isValidTaskId(taskId: string): boolean {
  return TASK_ID_RE.test(taskId) && taskId.length <= MAX_TASK_ID_LENGTH
}

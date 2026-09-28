/* 派发前注入 `inputParams` 的服务端内部键（外部凭证、重试簿记…）。
 * 它们是服务端机密 / 内部管线，**绝不能**回给客户端。
 * 因为 worker resume 时要从 DB 的 inputParams 读回来，所以只能在 API 边界剥离。
 * 新项目注入自己的凭证键时，加进这个数组。 */
const EXPLICIT_SECRET_KEYS = ['_credentials', '_api_keys'] as const

/* 允许回给客户端的下划线字段（UI 要渲染的非机密任务元信息）。
 * **默认拒绝**：其余以 `_` 开头的一律当服务端内部剥掉。
 * 前端读 `task.inputParams._*` 时同步维护这个白名单。 */
const CLIENT_SAFE_UNDERSCORE_KEYS: ReadonlySet<string> = new Set([
  '_reanalyze_reason',
  '_reanalyze_from',
])

/**
 * 返回 `inputParams` 的浅拷贝，剥掉全部机密 / 内部字段：显式机密键 + 任何以 `_`
 * 开头的字段（worker 内部管线，如 `_items`、`_retry_pending`），白名单里的除外。
 * 用户填的字段原样保留。
 *
 * **下划线字段默认拒绝**的价值：将来新注入一个机密（比如 `_token`）会被自动剥掉，
 * 不需要改这里 —— 只有白名单里的才跨过 API 边界。
 *
 * 纯函数：不修改入参 —— 调用方剥离响应副本之后，仍可把原对象交给 worker 派发。
 */
export function scrubTaskSecrets<T>(inputParams: T): T {
  if (!inputParams || typeof inputParams !== 'object' || Array.isArray(inputParams)) {
    return inputParams
  }
  const out: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(inputParams as Record<string, unknown>)) {
    if ((EXPLICIT_SECRET_KEYS as readonly string[]).includes(key)) continue
    if (key.startsWith('_') && !CLIENT_SAFE_UNDERSCORE_KEYS.has(key)) continue
    out[key] = value
  }
  return out as T
}

/**
 * Scrub `inputParams` in place on a task row (or any object that carries an
 * `inputParams` field) before returning it to the client. Returns the same row
 * for chaining. No-op when the row has no `inputParams`.
 */
export function scrubTaskRow<T extends { inputParams?: unknown }>(row: T): T {
  if (row && typeof row === 'object' && 'inputParams' in row && row.inputParams) {
    row.inputParams = scrubTaskSecrets(row.inputParams)
  }
  return row
}

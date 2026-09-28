/* v2.10.2 — 任务耗时先验预估（全局规则，所有 skill 自动适用）。
 *
 * 三层 ETA 里的第一层（历史先验），填补 queued / processing 早期的空窗：
 *   ① 历史先验（本模块）：同 skill 近 N 次完成任务 → 有处理量的按
 *      「中位单位速率 × 本次处理量」，没有的回落「历史中位耗时」；
 *   ② worker 实时 ETA（progress.etaSeconds，schemaVersion=2）——跑起来后优先；
 *   ③ 步进线性外推 fallback（ProgressSteps 内）。
 * 优先级 ② > ③ > ①：当前任务的实测数据永远好于历史先验。
 *
 * 处理量提取是启发式全局规则：扫 inputParams，数组取长度，多行/逗号分隔的
 * 粘贴列表取项数（ASIN 列表、关键词列表的普遍形态），取最大者。历史任务与
 * 新任务用同一 extractor，同 skill 的 params 结构一致，量纲自然对齐。
 */

export interface TaskWorkload {
  n: number
  key: string
}

export interface EtaPrior {
  /* 预估总耗时（秒） */
  seconds: number
  /* per_unit = 单位速率 × 处理量；median = 历史中位耗时 */
  method: 'per_unit' | 'median'
  /* 参与估算的历史样本数 */
  samples: number
  workload?: number
  workloadKey?: string
  secondsPerUnit?: number
}

/* 常见列表参数键名（优先于「取最大计数」的裸启发式，避免被
 * 无关的长逗号串——如备注/名称——抢走处理量语义） */
const PREFERRED_LIST_KEYS = [
  'asins', 'asin_list', 'asin', 'keywords', 'keyword_list', 'keyword',
  'items', 'urls', 'skus', 'seeds', 'sellers', 'seller_ids',
]

function countItems(value: unknown, opts?: { allowSingle?: boolean }): number | null {
  if (Array.isArray(value)) {
    return value.length > 0 ? value.length : null
  }
  if (typeof value === 'string') {
    const s = value.trim()
    if (!s) return null
    const tokens = s.split(/[\n,，;；]+/).map((t) => t.trim()).filter(Boolean)
    /* 超长 token（>120 字符）像 cookie/URL 拼接而非业务列表。
       裸启发式要求 ≥2 项（单项字符串≠列表）；键名命中的优先路径允许单项
       （1 个 ASIN 的 textarea 也是合法处理量，否则单项任务全部错落到
       大批量历史的 median 路径，预估离谱地偏大）。 */
    const min = opts?.allowSingle ? 1 : 2
    if (tokens.length >= min && tokens.every((t) => t.length <= 120)) {
      return tokens.length
    }
  }
  return null
}

export function extractWorkload(
  params: Record<string, unknown> | null | undefined,
): TaskWorkload | null {
  if (!params || typeof params !== 'object') return null
  const entries = Object.entries(params).filter(([k]) => !k.startsWith('_'))
  /* 键名优先：常见列表键命中即用（大小写无关、允许后缀，如 asinList/asin_list） */
  for (const pref of PREFERRED_LIST_KEYS) {
    for (const [k, v] of entries) {
      const kl = k.toLowerCase().replace(/[^a-z]/g, '')
      if (kl === pref.replace(/[^a-z]/g, '') || kl === `${pref.replace(/[^a-z]/g, '')}list`) {
        const n = countItems(v, { allowSingle: true })
        if (n != null && n >= 1) return { n, key: k }
      }
    }
  }
  /* 裸启发式只认真数组：字符串参数里 peak_months="9,10,11" 这类非处理量的
     多 token 值会被逗号切分误判成 3 项列表，抢走处理量语义（实测 keepa 表单）。
     业务列表若走字符串形态，靠上面的键名优先路径覆盖。 */
  let best: TaskWorkload | null = null
  for (const [k, v] of entries) {
    if (!Array.isArray(v)) continue
    const n = countItems(v)
    if (n != null && n > 1 && (best == null || n > best.n)) {
      best = { n, key: k }
    }
  }
  return best
}

export interface HistoryRow {
  inputParams: unknown
  startedAt: Date | string | null
  finishedAt: Date | string | null
  /* progress jsonb——用于识别重试/续跑任务（started_at 每次转 processing 都被
     覆写，重试任务的 finishedAt-startedAt 只是最后一腿，掺进样本会系统性拉低预估） */
  progress?: unknown
}

function isRetriedRow(row: HistoryRow): boolean {
  const p = row.progress
  if (!p || typeof p !== 'object') return false
  const log = (p as Record<string, unknown>).retryLog
  return Array.isArray(log) && log.length > 0
}

function durationSeconds(row: HistoryRow): number | null {
  if (isRetriedRow(row)) return null
  if (!row.startedAt || !row.finishedAt) return null
  const a = new Date(row.startedAt).getTime()
  const b = new Date(row.finishedAt).getTime()
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null
  const d = (b - a) / 1000
  /* <5s 是秒退/空跑，>6h 是卡死后手工收尾——都不是有效耗时样本 */
  return d >= 5 && d <= 6 * 3600 ? d : null
}

function median(xs: number[]): number {
  const s = [...xs].sort((a, b) => a - b)
  const mid = Math.floor(s.length / 2)
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2
}

function percentile(xs: number[], p: number): number {
  const s = [...xs].sort((a, b) => a - b)
  const idx = Math.min(s.length - 1, Math.max(0, Math.round((s.length - 1) * p)))
  return s[idx]
}

/* 单位速率样本的离散度守卫：p75/p25 超过 4 说明「处理量」与耗时相关性差
 * （比如该 skill 的耗时由别的因素主导），此时单位速率外推比中位耗时更不可信 */
const RATE_SPREAD_MAX = 4
const MIN_SAMPLES_MEDIAN = 3
const MIN_SAMPLES_PER_UNIT = 5

export function computeEtaPrior(
  newWorkload: TaskWorkload | null,
  history: HistoryRow[],
): EtaPrior | null {
  const durations: number[] = []
  const rates: number[] = []
  for (const row of history) {
    const d = durationSeconds(row)
    if (d == null) continue
    durations.push(d)
    if (newWorkload && newWorkload.n >= 1) {
      const w = extractWorkload(row.inputParams as Record<string, unknown> | null)
      /* 只有同一个参数键提取出的处理量才可比（同 skill 不同入口的 params 形态可能不同） */
      if (w && w.key === newWorkload.key && w.n >= 1) {
        rates.push(d / w.n)
      }
    }
  }
  if (durations.length < MIN_SAMPLES_MEDIAN) return null

  if (newWorkload && rates.length >= MIN_SAMPLES_PER_UNIT) {
    const spreadOk =
      percentile(rates, 0.75) / Math.max(percentile(rates, 0.25), 1e-9) <= RATE_SPREAD_MAX
    if (spreadOk) {
      const rate = median(rates)
      /* 夹到历史观测范围附近：外推不能比最快历史 ×0.5 还快、比最慢 ×2 还慢 */
      const est = Math.min(
        Math.max(rate * newWorkload.n, Math.min(...durations) * 0.5),
        Math.max(...durations) * 2,
      )
      return {
        seconds: Math.round(est),
        method: 'per_unit',
        samples: rates.length,
        workload: newWorkload.n,
        workloadKey: newWorkload.key,
        secondsPerUnit: Math.round(rate * 10) / 10,
      }
    }
  }
  return { seconds: Math.round(median(durations)), method: 'median', samples: durations.length }
}

/* ─────────────────────────────────────────────────────────────────────────
 * 步进外推（fallbackEta）的**阶段加权**。
 *
 * fallbackEta 默认按 `step/total` 均匀外推，隐含「每一步耗时一样长」。
 * 对「重活集中在少数几步」的 skill（比如某一步要调 LLM 多轮）这个假设严重失真：
 * 进到那一步时 ETA 已经显示「快完成了」，然后长时间不动 —— 用户观感是又不准又跳变。
 *
 * 这里给这类 skill 配一份「典型墙钟占比」权重，外推改按累计加权比例算。
 * 权重是估出来的先验（没有 per-step 计时持久化），按阶段性质给：重活步给大权重。
 * 真正准的 ETA 靠 worker 实时 tick —— 这张表只是把「均匀外推」纠偏成「加权外推」。
 * 未登记的 skill 自动回落 `step/total`，零行为变化。
 *
 * 例（6 步，第 3、5 步是重活）：
 *   my_skill: [11, 17, 34, 11, 21, 6],
 * ───────────────────────────────────────────────────────────────────────── */
export const STAGE_WEIGHTS: Record<string, number[]> = {}

/* 当前步在总墙钟里的进度分数（0..1），供 fallbackEta 线性外推 `remaining =
 * elapsed*(1-frac)/frac`。
 *
 * - 有权重表且步数匹配 → 已完成步权重之和 + 当前步权重的「中点」（当前步进行中，
 *   取半程，避免把仍在跑的重步当已完成而低估剩余）÷ 总权重。
 * - 无权重表 / 步数与权重长度不符（防 worker 改步数后错配）/ 越界 → 回落
 *   `step/total`，与历史行为逐位一致（其它 skill 零回归）。 */
export function stageProgressFraction(
  skill: string | null | undefined,
  step: number,
  total: number,
): number {
  const uniform = total > 0 ? step / total : 0
  if (!skill || total < 1 || step < 1 || step > total) return uniform
  const weights = STAGE_WEIGHTS[skill]
  if (!weights || weights.length !== total) return uniform
  const totalW = weights.reduce((a, b) => a + b, 0)
  if (totalW <= 0) return uniform
  let done = 0
  for (let i = 0; i < step - 1; i++) done += weights[i]
  return (done + 0.5 * weights[step - 1]) / totalW
}

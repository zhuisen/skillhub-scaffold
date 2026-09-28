/* SOP 运行日志分步过滤（2026-07-30 用户定稿）——任务详情页「运行日志」按 worker 步骤切看。
 *
 * 原理：worker 日志行天然带步骤标记（pdp `step1…`/`step3a`、seasonal `step2:`、
 * peer `[brand-mine]`），按行 **sticky 分桶**：命中标记的行开启新桶，其后无标记行
 * 继承当前桶（重试/续跑交错也会在下一个标记处正确改桶）。
 *
 * 为什么不用 manifest 时间窗：成功任务 `cleanup_workspace()` 已删 manifest，
 * 完成态任务拿不到 stage 时间戳——标记法只吃日志文本，任何状态都可用。
 * ⚠️ 标记正则与各 worker 的 log_info 文案约定对齐；改 worker 日志前缀须同步这里。
 */

export interface SopLogStep {
  key: string
  label: string
  /* 命中任一正则 → 该行起进入此步骤桶（表序优先，先命中先赢） */
  res: RegExp[]
}

export const SOP_LOG_STEPS: Record<string, SopLogStep[]> = {
  /* SOP 运行日志的「分步过滤」标记表：worker 日志行里的步骤前缀 → UI 步骤分桶。
     用标记法而不是读 manifest，因为成功任务的 workspace 已经被清理，
     标记法在任何状态下都可用。

     ⚠️ 改 SOP worker 的日志前缀（`step1` / `[stage-x]` 这类）或新增 SOP 时必须同步这里，
     否则分步过滤会静默变空。

     例：
       my_sop: [
         { step: 1, markers: ['step1', '解析输入'] },
         { step: 2, markers: ['step2', '下载'] },
       ],
  */
}

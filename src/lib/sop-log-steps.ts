/* Step-based run-log bucketing configuration.
 * Maps step marker regexes in log output to named UI buckets. */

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

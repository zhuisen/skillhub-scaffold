import { extname } from 'path'

/* v2.3.8 — Single source of truth for download saved-as filenames.
   Used by both /api/tasks/[id]/download/route.ts (main button)
   and /api/tasks/[id]/download/[filename]/route.ts (artifact card).

   Naming strategy:
   - 系统自动命名的 zip 会被加上
     `{taskName}-{skillName}` 前缀，这样用户下载多个同类
     bundles into Downloads/ can tell them apart. Component zips also get a
     -销量 / -价格 suffix.
   - 其它（含用户自定义的
     batch_name) passes through as-is. The customer chose the name via the
     form's `文件夹名` field — respect their choice, don't decorate.
*/
export function buildDownloadName(taskName: string, skillName: string, originalName: string): string {
  const ext = extname(originalName).toLowerCase()
  const stem = originalName.slice(0, originalName.length - ext.length)

  if (stem === '打包下载') {
    return `${taskName}-${skillName}${ext}`
  }
  if (stem === '销量打包下载') {
    return `${taskName}-${skillName}-销量${ext}`
  }
  if (stem === '价格打包下载') {
    return `${taskName}-${skillName}-价格${ext}`
  }
  return originalName
}

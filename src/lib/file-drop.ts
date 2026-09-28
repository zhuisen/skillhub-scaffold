/* 拖拽上传 SSOT（2026-07-31 用户定稿：一切上传入口必须支持拖拽，含拖入整个文件夹）。
 *
 * webkitGetAsEntry 目录树遍历：readEntries 每次最多返回 100 条，必须循环读到空。
 * 两种口径：
 *   - filesFromEntry        → 平铺 File[]（通用表单 FileFieldDrop：文件夹展开成散文件）
 *   - filesFromEntryWithPaths → 保内部相对路径（AI 合规标记：文件夹要保结构打包 zip）
 * 统一跳过 macOS 垃圾（._* / __MACOSX）。
 */

export function readAllEntries(reader: FileSystemDirectoryReader): Promise<FileSystemEntry[]> {
  return new Promise((resolve) => {
    const out: FileSystemEntry[] = []
    const step = () => reader.readEntries((batch) => {
      if (!batch.length) { resolve(out); return }
      out.push(...batch)
      step()
    }, () => resolve(out))
    step()
  })
}

export async function filesFromEntryWithPaths(
  entry: FileSystemEntry, base = '',
): Promise<{ rel: string; file: File }[]> {
  if (entry.name.startsWith('._') || entry.name === '__MACOSX') return []
  if (entry.isFile) {
    const f = await new Promise<File | null>((resolve) =>
      (entry as FileSystemFileEntry).file(resolve, () => resolve(null)))
    return f ? [{ rel: base ? `${base}/${entry.name}` : entry.name, file: f }] : []
  }
  if (entry.isDirectory) {
    const children = await readAllEntries((entry as FileSystemDirectoryEntry).createReader())
    const out: { rel: string; file: File }[] = []
    const nextBase = base ? `${base}/${entry.name}` : entry.name
    for (const c of children) out.push(...await filesFromEntryWithPaths(c, nextBase))
    return out
  }
  return []
}

export async function filesFromEntry(entry: FileSystemEntry): Promise<File[]> {
  return (await filesFromEntryWithPaths(entry)).map((x) => x.file)
}

/* DragEvent → FileSystemEntry 列表（无 entry 支持的环境返回空，调用方回退 dataTransfer.files） */
export function entriesFromDragEvent(e: React.DragEvent): FileSystemEntry[] {
  return Array.from(e.dataTransfer.items ?? [])
    .map((it) => it.webkitGetAsEntry?.())
    .filter((en): en is FileSystemEntry => !!en)
}

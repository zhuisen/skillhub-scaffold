import type { Task } from '@/types'

export function taskArtifactsCacheKey(
  task: Pick<Task, 'id' | 'status'> | undefined,
): string | null {
  if (!task) return null
  return `/api/tasks/${encodeURIComponent(task.id)}/artifacts?taskStatus=${encodeURIComponent(task.status)}`
}

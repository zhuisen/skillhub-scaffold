import Redis from 'ioredis'

const redis = new Redis(process.env.REDIS_URL || 'redis://localhost:6379/0')

const DISPATCH_TIMEOUT_MS = 10_000

export interface TaskWorkerActivity {
  active: boolean
  reason?: 'task_lock' | 'cookie_lanes' | 'legacy_cookie_lock' | 'redis_error'
  error?: string
}

export async function revokeSkillTask(taskId: string): Promise<void> {
  const dispatchUrl = process.env.DISPATCH_URL || 'http://localhost:8001'
  const dispatchToken = process.env.DISPATCH_TOKEN
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DISPATCH_TIMEOUT_MS)
  try {
    const res = await fetch(`${dispatchUrl}/cancel`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(dispatchToken ? { 'X-Dispatch-Token': dispatchToken } : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({ task_id: taskId }),
    })
    if (!res.ok) {
      throw new Error(`Revoke failed: ${res.status}`)
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function dispatchSkillTask(
  taskId: string,
  skillName: string,
  params: Record<string, unknown>,
  files: Record<string, unknown>,
): Promise<void> {
  const dispatchUrl = process.env.DISPATCH_URL || 'http://localhost:8001'
  const dispatchToken = process.env.DISPATCH_TOKEN
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DISPATCH_TIMEOUT_MS)
  try {
    const res = await fetch(`${dispatchUrl}/dispatch`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(dispatchToken ? { 'X-Dispatch-Token': dispatchToken } : {}),
      },
      signal: controller.signal,
      body: JSON.stringify({ task_id: taskId, skill_name: skillName, params, files }),
    })
    if (!res.ok) {
      throw new Error(`Dispatch failed: ${res.status}`)
    }
  } finally {
    clearTimeout(timer)
  }
}

export async function getTaskWorkerActivity(taskId: string): Promise<TaskWorkerActivity> {
  try {
    const taskLock = await redis.get(`skillhub:task_lock:${taskId}`)
    if (taskLock) return { active: true, reason: 'task_lock' }

    let cursor = '0'
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'cookie:lanes:*', 'COUNT', 200)
      cursor = nextCursor
      for (const key of keys) {
        const owners = await redis.hgetall(key)
        for (const value of Object.values(owners)) {
          const owner = value.split(':', 1)[0]
          if (owner === taskId) return { active: true, reason: 'cookie_lanes' }
        }
      }
    } while (cursor !== '0')

    cursor = '0'
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', 'cookie:lock:*', 'COUNT', 200)
      cursor = nextCursor
      if (!keys.length) continue
      const owners = await redis.mget(...keys)
      if (owners.some((owner) => owner === taskId)) {
        return { active: true, reason: 'legacy_cookie_lock' }
      }
    } while (cursor !== '0')

    return { active: false }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { active: true, reason: 'redis_error', error: message }
  }
}

export default redis

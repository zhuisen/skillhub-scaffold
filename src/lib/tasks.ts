import { randomBytes } from 'crypto'
import redis from '@/lib/redis'
import { db } from '@/lib/db'
import { tasks } from '@/lib/db/schema'
import { like, desc } from 'drizzle-orm'

/* Sequential task ID per day. Format: YYYYMMDD0001 (12 chars).
   Race-safe via Redis INCR (atomic). Falls back to YYYYMMDD-{hex} when
   Redis is unreachable so task creation never blocks.

   v2.6.16 — DB-aware seed on counter init: when redis returns n===1 (counter
   was just created, e.g., redis restarted mid-day and lost RDB persistence),
   seed the counter to max existing task ID for today + 1. Avoids PG duplicate
   key collisions when redis loses persistence. */
export async function generateTaskId(_skill: string): Promise<string> {
  const today = new Date()
  const dateStr =
    today.getFullYear().toString() +
    String(today.getMonth() + 1).padStart(2, '0') +
    String(today.getDate()).padStart(2, '0')
  try {
    const key = `task:counter:${dateStr}`
    let n = await redis.incr(key)
    if (n === 1) {
      await redis.expire(key, 86400 * 7)
      // Counter just initialized — DB might already have IDs for today.
      const [row] = await db
        .select({ id: tasks.id })
        .from(tasks)
        .where(like(tasks.id, `${dateStr}%`))
        .orderBy(desc(tasks.id))
        .limit(1)
      if (row?.id) {
        const tail = row.id.slice(dateStr.length)
        const lastSeq = parseInt(tail, 10)
        if (!Number.isNaN(lastSeq) && lastSeq >= 1) {
          // Re-seed counter so subsequent INCRs don't collide with DB.
          n = lastSeq + 1
          await redis.set(key, n, 'EX', 86400 * 7)
        }
      }
    }
    return `${dateStr}${n.toString().padStart(4, '0')}`
  } catch {
    /* Redis unavailable — fall back to 64-bit-entropy hex so creation still works. */
    const random = randomBytes(8).toString('hex')
    return `${dateStr}-${random}`
  }
}

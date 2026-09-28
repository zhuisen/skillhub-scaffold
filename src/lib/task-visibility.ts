import { isNull } from 'drizzle-orm'
import { tasks } from '@/lib/db/schema'

export const activeTaskCondition = isNull(tasks.deletedAt)

import { db } from '@/lib/db'
import { auditLogs } from '@/lib/db/schema'
import type { AUDIT_ACTIONS } from '@/types'

type ActionKey = keyof typeof AUDIT_ACTIONS
type ActionType = typeof AUDIT_ACTIONS[ActionKey]

interface LogAuditParams {
  actorUserId: number | null
  action: ActionType
  target?: string
  detail?: string
  ip?: string
  success?: boolean
}

export function getClientIp(request: Request): string | undefined {
  const forwarded = request.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  const real = request.headers.get('x-real-ip')
  if (real) return real
  return undefined
}

export async function logAudit(params: LogAuditParams): Promise<void> {
  try {
    await db.insert(auditLogs).values({
      actorUserId: params.actorUserId,
      action: params.action,
      target: params.target ?? null,
      detail: params.detail ?? null,
      ip: params.ip ?? null,
      success: params.success ?? true,
    })
  } catch (error) {
    console.error('[audit] failed to write audit log', {
      action: params.action,
      target: params.target ?? null,
      actorUserId: params.actorUserId,
      error,
    })
  }
}

/* Convenience wrappers for common audit patterns */

export async function auditAuth(
  userId: number,
  action: 'auth.login',
  request: Request,
  success = true,
): Promise<void> {
  await logAudit({
    actorUserId: userId,
    action,
    ip: getClientIp(request),
    success,
  })
}

export async function auditTask(
  userId: number,
  action: 'task.create' | 'task.cancel' | 'task.delete' | 'task.retry' | 'task.resume',
  taskId: string,
  request: Request,
  success = true,
): Promise<void> {
  await logAudit({
    actorUserId: userId,
    action,
    target: taskId,
    ip: getClientIp(request),
    success,
  })
}

export async function auditUser(
  actorId: number,
  action:
    | 'user.create'
    | 'user.role_change'
    | 'user.toggle'
    | 'user.password_reset'
    | 'user.password_change'
    | 'user.avatar_update'
    | 'user.name_change'
    | 'user.cookie_limit_change'
    | 'user.finance_access_change',
  targetId: number,
  request: Request,
  detail?: string,
  success = true,
): Promise<void> {
  await logAudit({
    actorUserId: actorId,
    action,
    target: String(targetId),
    detail,
    ip: getClientIp(request),
    success,
  })
}

export async function auditCookie(
  userId: number,
  action: 'cookie.upsert' | 'cookie.delete',
  target: string,
  request: Request,
  success = true,
): Promise<void> {
  await logAudit({
    actorUserId: userId,
    action,
    target,
    ip: getClientIp(request),
    success,
  })
}

import { db } from '@/lib/db'
import { skillVisibility } from '@/lib/db/schema'
import { eq } from 'drizzle-orm'

/* Skill 可见性（超管控制）。当前模型：角色级 —— 一个 skill 要么公开（全员可见可跑），
   要么「仅超管可见」（admin_only=true）。无行 = 公开。超管永远看得见全部。
   过滤 + 拦截统一走这里：/api/skills（目录）/ /api/skills/[name] / /api/tasks（建任务）。 */

export async function getAdminOnlySkills(): Promise<Set<string>> {
  const rows = await db
    .select({ skill: skillVisibility.skill })
    .from(skillVisibility)
    .where(eq(skillVisibility.adminOnly, true))
  return new Set(rows.map((r) => r.skill))
}

/** 当前用户能否看见 / 运行某 skill。adminOnly 是 getAdminOnlySkills() 的结果集。 */
export function canSeeSkill(skill: string, isAdmin: boolean, adminOnly: Set<string>): boolean {
  return isAdmin || !adminOnly.has(skill)
}

/** 单个 skill 是否对该用户隐藏（用于 API 403 判断，省一次集合传递）。 */
export async function isSkillHiddenFor(skill: string, isAdmin: boolean): Promise<boolean> {
  if (isAdmin) return false
  const [row] = await db
    .select({ adminOnly: skillVisibility.adminOnly })
    .from(skillVisibility)
    .where(eq(skillVisibility.skill, skill))
    .limit(1)
  return !!row?.adminOnly
}

import { NextRequest } from 'next/server'
import { getAuthPayload } from '@/lib/auth'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { getSandboxStore } from '@/lib/data-source/mock-store'
import { fetchSkillHubSkills } from '@/lib/data-source/skillhub-api'
import { SKILLS } from '@/lib/skills-registry'

export async function GET(request: NextRequest): Promise<Response> {
  const auth = await getAuthPayload(request)
  const store = getSandboxStore()
  const cfg = getDataSourceConfig()

  if (isSkillHubApiReady(cfg)) {
    const live = await fetchSkillHubSkills()
    if (live.ok && live.data.length > 0) {
      return Response.json({
        skills: live.data,
        source: 'skillhub-api',
        readOnly: true,
      })
    }
    const visible = SKILLS.filter((s) => auth?.role === 'admin' || store.skillVisibility[s.name] !== 'admin_only')
    return Response.json({
      skills: visible,
      source: 'mock',
      fallbackReason: live.ok ? '上游未返回技能列表' : `${live.status} · ${live.message}`,
    })
  }

  const visible = SKILLS.filter((s) => auth?.role === 'admin' || store.skillVisibility[s.name] !== 'admin_only')
  return Response.json({ skills: visible, source: 'mock' })
}

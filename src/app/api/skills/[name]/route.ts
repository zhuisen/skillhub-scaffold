import { NextRequest } from 'next/server'
import { getDataSourceConfig, isSkillHubApiReady } from '@/lib/data-source/config'
import { fetchSkillHubSkills } from '@/lib/data-source/skillhub-api'
import { getSkill } from '@/lib/skills-registry'

export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ name: string }> },
): Promise<Response> {
  const { name } = await context.params

  const cfg = getDataSourceConfig()
  if (isSkillHubApiReady(cfg)) {
    const live = await fetchSkillHubSkills()
    if (live.ok) {
      const found = live.data.find((s) => s.name === name)
      if (found) return Response.json({ skill: found, source: 'skillhub-api', readOnly: true })
    }
  }

  const local = getSkill(name)
  if (!local) return Response.json({ error: 'Skill 不存在' }, { status: 404 })
  return Response.json({ skill: local, source: 'mock' })
}

import { Icon, type IconName } from '@/components/icons'
import { SKILL_CATEGORIES, getSkillMeta } from '@/lib/ui-constants'

interface SkillIconProps {
  /* Pass either a skill name or full meta override */
  skill: string | { name?: string; cat?: string; icon?: IconName }
  size?: number
}

export function SkillIcon({ skill, size = 36 }: SkillIconProps) {
  const meta = typeof skill === 'string' ? getSkillMeta(skill) : { ...getSkillMeta(skill.name ?? ''), ...skill }
  const cat = SKILL_CATEGORIES.find(c => c.id === meta.cat)
  const color = cat?.color || '#64748b'
  return (
    <div style={{
      width: size, height: size,
      borderRadius: 'var(--radius-sm)',
      background: `color-mix(in oklch, ${color} 14%, transparent)`,
      color,
      display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    }}>
      <Icon name={meta.icon || 'package'} size={size * 0.5} strokeWidth={1.8} />
    </div>
  )
}

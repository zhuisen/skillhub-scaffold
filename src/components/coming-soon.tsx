import { Card, PageHeader } from '@/components/ui/card'
import { EmptyState } from '@/components/ui/feedback'
import { Button } from '@/components/ui/button'
import Link from 'next/link'
import type { IconName } from '@/components/icons'

interface ComingSoonProps {
  title: string
  subtitle: string
  icon?: IconName
  detail?: string
}

export function ComingSoon({ title, subtitle, icon = 'rocket', detail }: ComingSoonProps) {
  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} />
      <Card padded>
        <EmptyState
          icon={icon}
          title="即将上线"
          subtitle={detail ?? '此功能将在 P4 阶段集成。届时会同步推送通知。'}
          action={<Link href="/dashboard"><Button variant="primary" icon="home">返回 Dashboard</Button></Link>}
        />
      </Card>
    </div>
  )
}

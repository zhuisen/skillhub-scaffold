import { ComingSoon } from '@/components/coming-soon'

export default function SettingsPage() {
  return (
    <ComingSoon
      title="系统设置"
      subtitle="组织设置、通知渠道、安全策略、备份与导出"
      icon="settings"
      detail="包含飞书 / 企微 / 邮件 / Slack webhook 配置、密码策略、IP 白名单、备份策略。预计 P4 阶段上线。"
    />
  )
}

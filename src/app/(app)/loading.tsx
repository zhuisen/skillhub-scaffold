import { Skeleton } from '@/components/ui/feedback'

/* 全站路由级加载骨架（2026-08-06 五方评审第一批②，opus5/codex 盲点：此前全站零 loading.tsx，
 * 首访任何路由都在干等 cf-tunnel RSC 往返、页面无任何反馈）。
 *
 * 作用域 = (app) 段下所有路由的客户端导航等待期。骨架形状 = 通用页面轮廓
 * （面包屑行 → 标题 → subtitle → tab 条 → 内容卡），复用 ui/feedback 的 Skeleton
 * （shimmer 动画、全 token）。回访 30s 内由 staleTimes router cache 直出，不经过这里。 */
export default function AppRouteLoading() {
  return (
    <div aria-busy style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* 面包屑行 */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <Skeleton width={64} height={26} rounded="999px" />
        <Skeleton width={12} height={12} />
        <Skeleton width={88} height={16} />
      </div>
      {/* 标题 + subtitle */}
      <Skeleton width={240} height={30} />
      <Skeleton width={420} height={14} />
      {/* tab 条 */}
      <div style={{ display: 'flex', gap: 18, marginTop: 4 }}>
        <Skeleton width={76} height={18} />
        <Skeleton width={76} height={18} />
        <Skeleton width={56} height={18} />
        <Skeleton width={56} height={18} />
      </div>
      {/* 内容卡两块 */}
      <div style={{
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        background: 'var(--surface)', padding: 20,
        display: 'flex', flexDirection: 'column', gap: 12, marginTop: 6,
      }}>
        <Skeleton width="38%" height={16} />
        <Skeleton width="100%" height={12} />
        <Skeleton width="92%" height={12} />
        <Skeleton width="76%" height={12} />
      </div>
      <div style={{
        border: '1px solid var(--border)', borderRadius: 'var(--radius)',
        background: 'var(--surface)', padding: 20,
        display: 'flex', flexDirection: 'column', gap: 12,
      }}>
        <Skeleton width="28%" height={16} />
        <Skeleton width="100%" height={12} />
        <Skeleton width="84%" height={12} />
      </div>
    </div>
  )
}

import { LoadingLines } from '@/components/ui/loading'

export default function AppRouteLoading() {
  return (
    <div style={{ padding: '16px 0' }}>
      <LoadingLines rows={6} pad={8} />
    </div>
  )
}

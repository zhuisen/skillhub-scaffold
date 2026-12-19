'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import useSWR from 'swr'
import { Icon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, PageHeader, SectionHeading } from '@/components/ui/card'
import { Input } from '@/components/ui/forms'
import { LoadingLines, SkeletonTbody } from '@/components/ui/loading'
import { NumUnit } from '@/components/ui/num-unit'
import { Drawer } from '@/components/ui/overlay'
import { StickyHScroll } from '@/components/ui/sticky-hscroll'
import { toast } from '@/components/ui/feedback'
import { authFetcher } from '@/lib/client'
import { copyText } from '@/lib/copy-text'
import type { DataSourceStatus } from '@/types'

interface ProxyResponse {
  source: 'skillhub-api'
  readOnly: true
  endpoint: string
  data: unknown
}

function formatCell(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (Array.isArray(value)) {
    if (value.length === 0) return '[]'
    if (typeof value[0] !== 'object') return value.slice(0, 4).join(', ') + (value.length > 4 ? ` (+${value.length - 4})` : '')
    return `[${value.length} 项]`
  }
  return JSON.stringify(value)
}

export default function ExplorerPage() {
  const { data: status, isLoading: statusLoading, mutate: refreshStatus } = useSWR<DataSourceStatus>(
    '/api/data-source/status',
    authFetcher,
    { revalidateOnFocus: false },
  )
  const [tab, setTab] = useState<'table' | 'json' | 'guide'>('table')
  const [customPath, setCustomPath] = useState('')
  const [queryStr, setQueryStr] = useState('page=1&size=20')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ProxyResponse | null>(null)
  const [selectedRow, setSelectedRow] = useState<Record<string, unknown> | null>(null)
  const [search, setSearch] = useState('')
  const tableBoxRef = useRef<HTMLDivElement>(null)

  const liveReady = Boolean(status?.mode === 'skillhub-api' && status?.configured)

  /* Auto-select the first granted endpoint configured in local .env.local */
  const autoPickedRef = useRef(false)
  useEffect(() => {
    if (!status || autoPickedRef.current) return
    const firstGranted = status.probes.find((p) => p.granted)
    if (firstGranted) {
      autoPickedRef.current = true
      const stripped = firstGranted.path.replace(/^\/api\/v\d+\//, '')
      setCustomPath(stripped)
      void runQuery(stripped, queryStr)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status])

  async function runQuery(pathVal = customPath, qVal = queryStr) {
    const clean = pathVal.trim().replace(/^\/+/, '').replace(/^api\/v\d+\//, '')
    if (!clean) return
    setLoading(true)
    setError(null)
    try {
      const qs = qVal.trim().replace(/^\?/, '')
      const url = `/api/skillhub-proxy/${clean}${qs ? `?${qs}` : ''}`
      const res = await fetch(url, { cache: 'no-store' })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) {
        setResult(null)
        setError(`${res.status} · ${body?.error ?? '上游接口调用失败'}`)
        return
      }
      setResult(body as ProxyResponse)
    } catch {
      setError('请求本地代理失败，请确认开发服务正在运行')
    } finally {
      setLoading(false)
    }
  }

  async function handleReprobe() {
    const res = await fetch('/api/data-source/status?refresh=1', { cache: 'no-store' })
    if (res.ok) {
      const fresh = (await res.json()) as DataSourceStatus
      await refreshStatus(fresh, false)
      toast('已刷新 SkillHub Open API 权限探测结果')
    }
  }

  const items = useMemo<Array<Record<string, unknown>>>(() => {
    const d = result?.data
    if (!d) return []
    if (Array.isArray(d)) return d.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    if (typeof d === 'object' && 'items' in d && Array.isArray((d as { items?: unknown }).items)) {
      return (d as { items: unknown[] }).items.filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
    }
    if (typeof d === 'object') return [d as Record<string, unknown>]
    return []
  }, [result])

  const columns = useMemo<string[]>(() => {
    const keys = new Set<string>()
    for (const row of items.slice(0, 20)) {
      for (const k of Object.keys(row)) keys.add(k)
    }
    return Array.from(keys).slice(0, 12)
  }, [items])

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return items
    return items.filter((row) => JSON.stringify(row).toLowerCase().includes(q))
  }, [items, search])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <PageHeader
        title="API 数据浏览器"
        subtitle="通过本地服务端只读代理连接 SkillHub Open API（密钥不进前端、不进仓库），直接用 v3.9.80 UI 检验真实数据"
        actions={
          <Button size="sm" variant="secondary" icon="refresh" onClick={() => { void handleReprobe() }}>
            重新探测权限
          </Button>
        }
        tabs={[
          { label: '结构化表格', icon: 'list', active: tab === 'table', count: filteredItems.length, onClick: () => setTab('table') },
          { label: '原始 JSON', icon: 'code', active: tab === 'json', onClick: () => setTab('json') },
          { label: '接入与扩展指南', icon: 'file-text', active: tab === 'guide', onClick: () => setTab('guide') },
        ]}
      />

      {/* Connection & Capability Probe Card */}
      <Card>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <Badge color={liveReady ? 'success' : 'neutral'} dot>
              {liveReady ? 'Live API · 严格只读' : '离线 Mock 模式'}
            </Badge>
            {status?.upstreamHost && (
              <span className="mono" style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                上游主机：{status.upstreamHost}
              </span>
            )}
            <Badge color="info" size="sm">GET Only · 敏感接口已屏蔽</Badge>
          </div>
          {status?.checkedAt && (
            <span className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)' }}>
              最近探测：{new Date(status.checkedAt).toLocaleTimeString('zh-CN')}
            </span>
          )}
        </div>

        {statusLoading ? (
          <LoadingLines rows={2} pad={4} />
        ) : !liveReady ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.65 }}>
            当前运行在 <strong>离线 Mock 沙盒模式</strong>。如需拉取真实只读数据，请在本地创建（已 gitignore 的）
            <code className="mono" style={{ margin: '0 4px', padding: '1px 5px', background: 'var(--surface-3)', borderRadius: 4 }}>.env.local</code>
            并配置 <code className="mono">DATA_SOURCE=skillhub-api</code>、<code className="mono">UPSTREAM_API_BASE</code> 与你的个人只读密钥，重启 <code className="mono">npm run dev</code> 即可生效。
          </div>
        ) : (status?.probes ?? []).length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--text-muted)', lineHeight: 1.65 }}>
            已连接上游只读代理。可在下方直接输入你有权限的相对接口路径发起查询，或在本地 <code className="mono">.env.local</code> 配置 <code className="mono">UPSTREAM_PROBE_PATHS</code> 展示常用快捷入口。
          </div>
        ) : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 8 }}>
            {(status?.probes ?? []).map((p) => (
              <button
                key={p.code}
                type="button"
                onClick={() => {
                  const stripped = p.path.replace(/^\/api\/v\d+\//, '')
                  setCustomPath(stripped)
                  void runQuery(stripped, queryStr)
                }}
                style={{
                  textAlign: 'left',
                  padding: '9px 11px',
                  borderRadius: 'var(--radius-sm)',
                  border: `1px solid ${p.granted ? 'var(--success)' : 'var(--border)'}`,
                  background: p.granted ? 'var(--success-soft)' : 'var(--surface-2)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: 'var(--text)' }}>{p.label}</span>
                  <Badge size="sm" color={p.granted ? 'success' : 'neutral'}>
                    {p.granted ? `200 · ${p.itemCount ?? 0} 条` : `${p.status}`}
                  </Badge>
                </div>
                <span className="mono" style={{ fontSize: 11, color: 'var(--text-muted)', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                  {p.path}
                </span>
              </button>
            ))}
          </div>
        )}
      </Card>

      {tab === 'guide' ? (
        <Card>
          <SectionHeading title="团队协作与二次开发指南" subtitle="在不暴露 SkillHub 私有后端与密钥的前提下，共享 UI 框架并接入真实只读数据" />
          <div className="prose" style={{ fontSize: 13, lineHeight: 1.75 }}>
            <h3>1. 申请个人只读开放接口密钥</h3>
            <p>在你的开放接口管理后台申请一把个人密钥，仅勾选需要联调的只读权限。</p>
            <h3>2. 配置本地 `.env.local`（已被 `.gitignore` 忽略，绝不提交）</h3>
            <pre><code>{`DATA_SOURCE=skillhub-api\nUPSTREAM_API_BASE=https://your-upstream.example.com\nUPSTREAM_API_KEY=<your-personal-readonly-api-key>\nUPSTREAM_WORKBENCH_PATH=/api/v1/<your-resource-path>`}</code></pre>
            <h3>3. 安全红线（仓库内置自动化门禁守护）</h3>
            <ul>
              <li>密钥仅在 Next.js 服务端读取，禁止使用 <code>NEXT_PUBLIC_</code> 前缀，浏览器网络面板看不到密钥。</li>
              <li>本地代理路由强制仅允许 <code>GET</code>，所有写方法返回 <code>405</code>，永不修改线上数据。</li>
              <li>敏感路径可通过本地 <code>UPSTREAM_DENY_PREFIXES</code> 追加拦截，路径遍历与非版本化路径默认拒绝。</li>
            </ul>
            <h3>4. 扩展你自己的后端与页面</h3>
            <ul>
              <li>新增页面：在 <code>src/app/(app)/&lt;module&gt;/page.tsx</code> 直接复用 <code>@/components/ui</code> 的全套 v3.9.80 原语。</li>
              <li>新增自定义后端路由：在 <code>src/app/api/&lt;module&gt;/route.ts</code> 组合 <code>fetchSkillHubGet()</code> 与你自己的算法或本地服务。</li>
            </ul>
          </div>
        </Card>
      ) : (
        <Card padded={false}>
          {/* Query toolbar */}
          <div style={{ padding: '12px 16px', borderBottom: '1px solid var(--border)', display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <Input
                label="相对接口路径（/api/v1/…）"
                prefix="/api/v1/"
                value={customPath}
                onChange={(e) => setCustomPath(e.target.value)}
                placeholder="输入你已开通的只读资源路径，如 items"
              />
            </div>
            <div style={{ width: 210, minWidth: 160 }}>
              <Input
                label="Query 参数"
                value={queryStr}
                onChange={(e) => setQueryStr(e.target.value)}
                placeholder="page=1&size=20"
              />
            </div>
            <Button variant="primary" icon="play" loading={loading} onClick={() => { void runQuery() }}>
              发起只读查询
            </Button>
          </div>

          {error && (
            <div role="alert" style={{ margin: '12px 16px 0', padding: '8px 12px', borderRadius: 'var(--radius-sm)', background: 'var(--danger-soft)', color: 'var(--danger-ink)', fontSize: 12.5 }}>
              {error}
            </div>
          )}

          {tab === 'table' ? (
            <div style={{ padding: '12px 16px 16px' }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 10, flexWrap: 'wrap' }}>
                <div style={{ width: 260 }}>
                  <Input
                    icon="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="在当前返回结果中筛选…"
                  />
                </div>
                <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                  共 <NumUnit text={`${filteredItems.length} 条`} /> · 点击任意行查看完整字段
                </div>
              </div>

              <div
                ref={tableBoxRef}
                style={{
                  overflowX: 'auto',
                  overflowY: 'auto',
                  maxHeight: '58vh',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius-sm)',
                }}
              >
                <table className="th-sticky-box" style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                  <thead>
                    <tr>
                      {columns.length > 0 ? (
                        columns.map((col) => (
                          <th
                            key={col}
                            className="mono"
                            style={{
                              textAlign: 'left',
                              padding: '9px 12px',
                              fontSize: 11,
                              fontWeight: 600,
                              color: 'var(--text-muted)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {col}
                          </th>
                        ))
                      ) : (
                        <th style={{ textAlign: 'left', padding: '9px 12px', fontSize: 11, color: 'var(--text-muted)' }}>
                          数据列
                        </th>
                      )}
                    </tr>
                  </thead>
                  {loading ? (
                    <SkeletonTbody rows={6} rowHeight={40} />
                  ) : filteredItems.length === 0 ? (
                    <tbody>
                      <tr>
                        <td colSpan={Math.max(1, columns.length)} style={{ padding: '32px 16px', textAlign: 'center', color: 'var(--text-subtle)' }}>
                          {result ? '接口返回了 0 条记录' : '点击上方任意已开通接口或「发起只读查询」加载实时数据'}
                        </td>
                      </tr>
                    </tbody>
                  ) : (
                    <tbody>
                      {filteredItems.map((row, idx) => (
                        <tr
                          key={idx}
                          onClick={() => setSelectedRow(row)}
                          style={{ borderTop: '1px solid var(--border-subtle)', cursor: 'pointer' }}
                          onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--surface-hover)' }}
                          onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
                        >
                          {columns.map((col) => {
                            const txt = formatCell(row[col])
                            const isNum = typeof row[col] === 'number'
                            return (
                              <td
                                key={col}
                                className={isNum || col === 'id' || col.endsWith('_at') ? 'mono' : undefined}
                                style={{
                                  padding: '9px 12px',
                                  maxWidth: 260,
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                  fontVariantNumeric: isNum ? 'tabular-nums' : undefined,
                                }}
                              >
                                {txt}
                              </td>
                            )
                          })}
                        </tr>
                      ))}
                    </tbody>
                  )}
                </table>
              </div>
              <StickyHScroll target={tableBoxRef} />
            </div>
          ) : (
            <div style={{ padding: 16 }}>
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
                <Button
                  size="sm"
                  variant="ghost"
                  icon="copy"
                  disabled={!result}
                  onClick={() => {
                    if (!result) return
                    void copyText(JSON.stringify(result.data, null, 2))
                    toast('已复制 JSON')
                  }}
                >
                  复制 JSON
                </Button>
              </div>
              <pre
                className="mono"
                style={{
                  margin: 0,
                  padding: 14,
                  borderRadius: 'var(--radius-sm)',
                  background: 'var(--surface-2)',
                  border: '1px solid var(--border)',
                  fontSize: 12,
                  lineHeight: 1.6,
                  maxHeight: 540,
                  overflow: 'auto',
                }}
              >
                {result ? JSON.stringify(result.data, null, 2) : '// 尚未发起查询'}
              </pre>
            </div>
          )}
        </Card>
      )}

      <Drawer
        open={Boolean(selectedRow)}
        onClose={() => setSelectedRow(null)}
        title="记录详情（只读）"
        width={560}
      >
        {selectedRow && (
          <div style={{ padding: 18, display: 'flex', flexDirection: 'column', gap: 12 }}>
            {Object.entries(selectedRow).map(([k, v]) => (
              <div key={k} style={{ borderBottom: '1px solid var(--border-subtle)', paddingBottom: 10 }}>
                <div className="mono" style={{ fontSize: 11, color: 'var(--text-subtle)', marginBottom: 4 }}>{k}</div>
                {typeof v === 'object' && v !== null ? (
                  <pre className="mono" style={{ margin: 0, padding: 8, background: 'var(--surface-2)', borderRadius: 6, fontSize: 11.5, overflow: 'auto' }}>
                    {JSON.stringify(v, null, 2)}
                  </pre>
                ) : (
                  <div style={{ fontSize: 13, wordBreak: 'break-word' }}>{formatCell(v)}</div>
                )}
              </div>
            ))}
          </div>
        )}
      </Drawer>
    </div>
  )
}

'use client'

export function ShellSkeleton() {
  return (
    <div className="skel-now" style={{ display: 'flex', minHeight: '100vh', background: 'var(--bg)' }}>
      <aside
        style={{
          width: 'var(--sidebar-w)',
          borderRight: '1px solid var(--border)',
          background: 'var(--surface)',
          padding: 16,
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          flexShrink: 0,
        }}
      >
        <div className="ui-skeleton" style={{ height: 28, width: 132, borderRadius: 6 }} />
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="ui-skeleton" style={{ height: 30, borderRadius: 6, width: `${72 + (i % 3) * 10}%` }} />
          ))}
        </div>
      </aside>
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
        <header
          style={{
            height: 'var(--topbar-h)',
            borderBottom: '1px solid var(--border)',
            background: 'var(--surface)',
            padding: '0 24px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <div style={{ display: 'flex', gap: 8 }}>
            <div className="ui-skeleton" style={{ height: 26, width: 88, borderRadius: 999 }} />
            <div className="ui-skeleton" style={{ height: 26, width: 104, borderRadius: 999 }} />
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <div className="ui-skeleton" style={{ height: 30, width: 180, borderRadius: 6 }} />
            <div className="ui-skeleton" style={{ height: 28, width: 28, borderRadius: 999 }} />
          </div>
        </header>
        <main style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div className="ui-skeleton" style={{ height: 28, width: 220, borderRadius: 6 }} />
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 14 }}>
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="ui-skeleton" style={{ height: 96, borderRadius: 8 }} />
            ))}
          </div>
          <div className="ui-skeleton" style={{ height: 280, borderRadius: 8 }} />
        </main>
      </div>
    </div>
  )
}

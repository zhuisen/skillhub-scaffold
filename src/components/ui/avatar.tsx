interface AvatarProps {
  user?: { username?: string; name?: string | null; avatarUrl?: string | null } | null
  size?: number
  ring?: boolean
}

export function Avatar({ user, size = 28, ring }: AvatarProps) {
  if (!user) return null
  const name = user.name || user.username || '?'
  const ringStyle = ring ? '0 0 0 2px var(--surface), 0 0 0 3px var(--primary)' : undefined

  /* If the user has uploaded an avatar, render the served image. We still keep
     the title attr for hover affordance. data/avatars/<id>.<ext> is whitelisted
     by /api/avatars/[filename]/route.ts; the URL already carries `?v=<mtime>`
     for cache busting after replace-upload. */
  if (user.avatarUrl) {
    return (
      <img
        src={user.avatarUrl}
        alt={name}
        title={name}
        width={size}
        height={size}
        style={{
          width: size, height: size,
          flexShrink: 0,
          borderRadius: '50%',
          objectFit: 'cover',
          background: 'var(--surface-3)',
          boxShadow: ringStyle,
          display: 'inline-block',
        }}
      />
    )
  }

  /* 头像跟着称谓走（用户定稿 2026-07-15）：显示称谓**最后两个字**（name.slice(-2)），
     颜色 hue 也用称谓派生——name 变了字和色都跟着变；无 name 才回落 username。 */
  const ch = name.slice(-2)
  const hue = [...(user.name || user.username || name)].reduce((a, c) => a + c.charCodeAt(0), 0) % 360
  return (
    <div
      title={name}
      style={{
        width: size, height: size,
        flexShrink: 0,
        borderRadius: '50%',
        background: `oklch(0.92 0.05 ${hue})`,
        color: `oklch(0.35 0.15 ${hue})`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        fontSize: size * (ch.length > 1 ? 0.34 : 0.42),
        fontWeight: 600,
        letterSpacing: ch.length > 1 ? '-0.04em' : '-0.02em',
        boxShadow: ringStyle,
      }}>
      {ch}
    </div>
  )
}

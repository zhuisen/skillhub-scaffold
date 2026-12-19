export function staleCls(stale: boolean | undefined): string {
  return stale ? ' list-stale' : ''
}

export function listShow(s: {
  key: string | null
  dataKey: string | undefined
  isLoading: boolean
  error: unknown
}): { stale: boolean; failedBar: boolean; failedFull: boolean; current: boolean } {
  const has = s.dataKey !== undefined
  const lagging = has && s.dataKey !== s.key
  const failed = s.error !== undefined && s.error !== null
  return {
    stale: has && (lagging || s.isLoading),
    failedBar: failed && has,
    failedFull: failed && !has,
    current: has && !lagging && !s.isLoading && !failed,
  }
}

const DATA_KEY = new WeakMap<object, string>()

export function keyedFetcher<T>(fetcher: (key: string) => Promise<T>): (key: string) => Promise<T> {
  return async (key: string): Promise<T> => {
    const data = await fetcher(key)
    if (data !== null && typeof data === 'object') DATA_KEY.set(data, key)
    return data
  }
}

export function swrShow(
  swr: { data?: unknown; error?: unknown; isLoading: boolean },
  key: string | null,
): ReturnType<typeof listShow> {
  const d = swr.data
  const dataKey =
    d === undefined || d === null
      ? undefined
      : (typeof d === 'object' ? DATA_KEY.get(d) : undefined) ?? key ?? ''
  return listShow({ key, dataKey, isLoading: swr.isLoading, error: swr.error })
}

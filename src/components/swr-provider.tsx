'use client'

import { SWRConfig } from 'swr'
import type { ReactNode } from 'react'

/* SWR global config tuned for Cloudflare-tunnel deployments where every API
   request pays a Mac uplink round-trip. Default polling intervals + revalidation
   on focus would otherwise multiply request counts × users × open tabs and
   saturate the residential uplink.

   Per-page hooks can still pass a stricter `refreshInterval` when they really
   need it (e.g. running task progress). The defaults here only apply when a
   hook does NOT specify its own.
*/
export function SwrProvider({ children }: { children: ReactNode }) {
  return (
    <SWRConfig
      value={{
        // No background polling by default — pages opt in.
        refreshInterval: 0,
        // Don't re-fetch on tab focus or network reconnect; explicit user action
        // (refresh button / page navigation) is enough for most data.
        revalidateOnFocus: false,
        revalidateOnReconnect: true,
        // Coalesce duplicate requests within 5s window across components.
        dedupingInterval: 5_000,
        // Retry failed requests up to 3 times with exponential backoff.
        errorRetryCount: 3,
        errorRetryInterval: 5_000,
      }}
    >
      {children}
    </SWRConfig>
  )
}

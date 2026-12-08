import type { ReactNode } from 'react'

/** Passthrough wrapper kept so showcase chrome can swap a frame later if needed. */
export function TabletFrame({ children }: { children: ReactNode }) {
  return <>{children}</>
}

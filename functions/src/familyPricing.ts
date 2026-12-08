/**
 * Pure rules for a family term: how many profiles fit, which rate a class
 * count picks, what a release does to the bill, and which profile a roll-call
 * tick belongs to.
 */

export const MAX_PROFILES = 5

export interface DiscountBand {
  minClasses: number
  rateCents: number
}

export type SeatKind = 'term' | 'casual' | 'addon' | 'credit'

export function canAddProfile(existing: number): boolean {
  return existing < MAX_PROFILES
}

/**
 * The band with the highest minimum that is still at or below the count.
 * A smaller count therefore lands on a higher per-class rate when the admin
 * has set the table that way.
 */
export function rateCentsForCount(count: number, bands: DiscountBand[]): number | null {
  if (count <= 0) return null
  const eligible = bands
    .filter((b) => Number.isFinite(b.minClasses) && Number.isFinite(b.rateCents) && b.minClasses <= count)
    .sort((a, b) => b.minClasses - a.minClasses)
  return eligible[0]?.rateCents ?? null
}

export function releaseOutcome(input: {
  kind: SeatKind
  billLocked: boolean
  cutoffOpen: boolean
}): 'credit' | 'restore' | 'remove' | 'refuse' {
  if (!input.cutoffOpen) return 'refuse'
  if (input.kind === 'credit') return 'restore'
  if (input.kind === 'casual' && input.billLocked) return 'refuse'
  if (input.kind === 'casual') return 'remove'
  if (input.billLocked) return 'credit'
  return 'remove'
}

/** Roll call stores attendance on the profile who holds the seat. */
export function attendanceTarget(entry: {
  profileId?: string
  accountUid?: string
  memberId?: string
}): { accountUid: string; profileId: string } | null {
  const profileId = entry.profileId || entry.memberId
  const accountUid = entry.accountUid || entry.memberId
  if (!profileId || !accountUid) return null
  return { accountUid, profileId }
}

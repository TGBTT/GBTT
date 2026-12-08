/**
 * Household profiles, the enrolment form, the term quote, and credits.
 *
 * Quotes and credits are written only by callables. Health answers are the
 * lead's to edit. The form template and discount bands are the admin's.
 */

import {
  collection,
  collectionGroup,
  doc,
  onSnapshot,
  setDoc,
  updateDoc,
  type DocumentData,
} from 'firebase/firestore'
import {
  HEALTH_FORM_SEED,
  type HealthAnswer,
  type HealthAnswers,
  type HealthQuestion,
} from '../healthForm'
import { getFirestoreDb } from './init'

export type LiveStatus = 'unavailable' | 'loading' | 'ready' | 'error'

export interface FamilyProfile {
  id: string
  accountUid: string
  name: string
  isLead: boolean
  answers: HealthAnswers
  totalAttended: number
}

export interface TermQuoteLine {
  id: string
  profileId: string
  sessionId: string
  slotId: string
  label: string
  startsAt: string
  kind: 'term' | 'casual' | 'addon'
  amountCents: number
  billLocked: boolean
  released: boolean
}

export interface TermQuote {
  id: string
  accountUid: string
  seasonId: string
  status: 'draft' | 'owed'
  lockedRateCents: number | null
  committedCount: number
  ratePerClassCents: number
  totalCents: number
  lines: TermQuoteLine[]
}

export interface FamilyCredit {
  id: string
  status: string
  expiresAt: string | null
}

export interface DiscountBand {
  minClasses: number
  ratePerClass: number
}

function mapAnswer(value: unknown): HealthAnswer {
  const data = (value ?? {}) as DocumentData
  return {
    text: data.text == null ? undefined : String(data.text),
    yes: typeof data.yes === 'boolean' ? data.yes : undefined,
    detail: data.detail == null ? undefined : String(data.detail),
    selected: Array.isArray(data.selected) ? data.selected.map(String) : undefined,
  }
}

function mapProfile(id: string, accountUid: string, data: DocumentData): FamilyProfile {
  const raw = (data.answers ?? {}) as DocumentData
  const answers: HealthAnswers = {}
  for (const [key, value] of Object.entries(raw)) answers[key] = mapAnswer(value)
  return {
    id,
    accountUid,
    name: String(data.name ?? ''),
    isLead: data.isLead === true,
    answers,
    totalAttended: Number(data.attendanceSummary?.totalAttended ?? 0),
  }
}

function mapLine(value: unknown): TermQuoteLine {
  const data = (value ?? {}) as DocumentData
  const kind = data.kind === 'addon' || data.kind === 'casual' ? data.kind : 'term'
  return {
    id: String(data.id ?? ''),
    profileId: String(data.profileId ?? ''),
    sessionId: String(data.sessionId ?? ''),
    slotId: String(data.slotId ?? ''),
    label: String(data.label ?? ''),
    startsAt: String(data.startsAt ?? ''),
    kind,
    amountCents: Number(data.amountCents ?? 0),
    billLocked: data.billLocked === true,
    released: data.released === true,
  }
}

function mapQuote(id: string, accountUid: string, data: DocumentData): TermQuote {
  return {
    id,
    accountUid,
    seasonId: String(data.seasonId ?? id),
    status: data.status === 'owed' ? 'owed' : 'draft',
    lockedRateCents: typeof data.lockedRateCents === 'number' ? data.lockedRateCents : null,
    committedCount: Number(data.committedCount ?? 0),
    ratePerClassCents: Number(data.ratePerClassCents ?? 0),
    totalCents: Number(data.totalCents ?? 0),
    lines: Array.isArray(data.lines) ? data.lines.map(mapLine) : [],
  }
}

export function subscribeMyProfiles(
  uid: string | null,
  onChange: (state: { status: LiveStatus; profiles: FamilyProfile[]; error?: string }) => void,
): () => void {
  const db = getFirestoreDb()
  if (!db || !uid) {
    onChange({ status: 'unavailable', profiles: [] })
    return () => {}
  }
  onChange({ status: 'loading', profiles: [] })
  return onSnapshot(
    collection(db, 'users', uid, 'profiles'),
    (snap) => {
      const profiles = snap.docs
        .map((d) => mapProfile(d.id, uid, d.data()))
        .sort((a, b) => Number(b.isLead) - Number(a.isLead) || a.name.localeCompare(b.name))
      onChange({ status: 'ready', profiles })
    },
    (err) => onChange({ status: 'error', profiles: [], error: err.message }),
  )
}

/** Every profile, for roll call. Staff can read them; members only see their own. */
export function subscribeAllProfiles(
  onChange: (state: { status: LiveStatus; profiles: FamilyProfile[]; error?: string }) => void,
): () => void {
  const db = getFirestoreDb()
  if (!db) {
    onChange({ status: 'unavailable', profiles: [] })
    return () => {}
  }
  onChange({ status: 'loading', profiles: [] })
  return onSnapshot(
    collectionGroup(db, 'profiles'),
    (snap) => {
      const profiles = snap.docs.map((d) => {
        const accountUid = d.ref.parent.parent?.id ?? ''
        return mapProfile(d.id, accountUid, d.data())
      })
      onChange({ status: 'ready', profiles })
    },
    (err) => onChange({ status: 'error', profiles: [], error: err.message }),
  )
}

export function subscribeMyQuotes(
  uid: string | null,
  onChange: (quotes: TermQuote[]) => void,
): () => void {
  const db = getFirestoreDb()
  if (!db || !uid) {
    onChange([])
    return () => {}
  }
  return onSnapshot(
    collection(db, 'users', uid, 'termQuotes'),
    (snap) => onChange(snap.docs.map((d) => mapQuote(d.id, uid, d.data()))),
    () => onChange([]),
  )
}

export function subscribeAllQuotes(onChange: (quotes: TermQuote[]) => void): () => void {
  const db = getFirestoreDb()
  if (!db) {
    onChange([])
    return () => {}
  }
  return onSnapshot(
    collectionGroup(db, 'termQuotes'),
    (snap) =>
      onChange(
        snap.docs.map((d) => mapQuote(d.id, d.ref.parent.parent?.id ?? '', d.data())),
      ),
    () => onChange([]),
  )
}

export function subscribeMyCredits(
  uid: string | null,
  onChange: (credits: FamilyCredit[]) => void,
): () => void {
  const db = getFirestoreDb()
  if (!db || !uid) {
    onChange([])
    return () => {}
  }
  return onSnapshot(
    collection(db, 'users', uid, 'credits'),
    (snap) =>
      onChange(
        snap.docs.map((d) => ({
          id: d.id,
          status: String(d.data().status ?? ''),
          expiresAt: d.data().expiresAt?.toDate?.()?.toISOString?.() ?? null,
        })),
      ),
    () => onChange([]),
  )
}

export function subscribeHealthTemplate(
  onChange: (questions: HealthQuestion[]) => void,
): () => void {
  const db = getFirestoreDb()
  if (!db) {
    onChange(HEALTH_FORM_SEED)
    return () => {}
  }
  return onSnapshot(
    doc(db, 'healthFormTemplate', 'current'),
    (snap) => {
      const raw = snap.data()?.questions
      onChange(Array.isArray(raw) && raw.length ? (raw as HealthQuestion[]) : HEALTH_FORM_SEED)
    },
    () => onChange(HEALTH_FORM_SEED),
  )
}

export async function saveHealthAnswers(
  uid: string,
  profileId: string,
  answers: HealthAnswers,
): Promise<string | null> {
  const db = getFirestoreDb()
  if (!db) return 'Firebase not configured.'
  try {
    await updateDoc(doc(db, 'users', uid, 'profiles', profileId), { answers })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not save this health form.'
  }
}

export async function saveHealthTemplate(questions: HealthQuestion[]): Promise<string | null> {
  const db = getFirestoreDb()
  if (!db) return 'Firebase not configured.'
  try {
    await setDoc(doc(db, 'healthFormTemplate', 'current'), { questions })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not save the health form.'
  }
}

export function subscribeDiscountBands(onChange: (bands: DiscountBand[]) => void): () => void {
  const db = getFirestoreDb()
  if (!db) {
    onChange([])
    return () => {}
  }
  return onSnapshot(
    doc(db, 'discountBands', 'default'),
    (snap) => {
      const raw = snap.data()?.bands
      if (!Array.isArray(raw)) {
        onChange([])
        return
      }
      onChange(
        raw.map((band: DocumentData) => ({
          minClasses: Number(band.minClasses ?? 0),
          ratePerClass: Number(band.ratePerClass ?? 0),
        })),
      )
    },
    () => onChange([]),
  )
}

export async function saveDiscountBands(bands: DiscountBand[]): Promise<string | null> {
  const db = getFirestoreDb()
  if (!db) return 'Firebase not configured.'
  try {
    await setDoc(doc(db, 'discountBands', 'default'), { bands })
    return null
  } catch (e) {
    return e instanceof Error ? e.message : 'Could not save the discount bands.'
  }
}

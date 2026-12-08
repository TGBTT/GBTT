/**
 * Family profiles, term quotes, and class credits.
 *
 * One login holds up to five profiles. The lead profile uses the login id so
 * seats booked before this change still belong to that person. Added profiles
 * get their own roster documents and store the login id on the seat.
 *
 * Money is a term quote. The first cash or bank payment locks the per-class
 * rate. A paid term seat released early enough becomes a credit and stays on
 * the bill. An unpaid casual seat comes off the bill. Members never write the
 * roster, the quote, or a credit themselves.
 */

import { getAuth } from 'firebase-admin/auth'
import { FieldValue, getFirestore, Timestamp, type DocumentData } from 'firebase-admin/firestore'
import { onCall, HttpsError, type CallableOptions, type CallableRequest } from 'firebase-functions/v2/https'
import { setGlobalOptions } from 'firebase-functions/v2/options'
import {
  answersComplete,
  HEALTH_FORM_SEED,
  type HealthAnswers,
  type HealthQuestion,
} from './healthFormSeed'
import {
  attendanceTarget,
  canAddProfile,
  rateCentsForCount,
  releaseOutcome,
  type DiscountBand,
  type SeatKind,
} from './familyPricing'

setGlobalOptions({ region: 'australia-southeast1' })

const CALLABLE_ORIGINS = [
  'https://gbtt.co.nz',
  'https://www.gbtt.co.nz',
  'http://localhost:5173',
  'http://localhost:4173',
  'http://127.0.0.1:5173',
]

function callableOptions(): CallableOptions {
  return { cors: CALLABLE_ORIGINS, invoker: 'public' }
}

type AuthRequest = CallableRequest<Record<string, unknown>>

function db() {
  return getFirestore()
}

function requireAuth(request: AuthRequest) {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in required.')
  return request.auth
}

function isStaff(request: AuthRequest): boolean {
  const role = request.auth?.token.role
  return role === 'admin' || role === 'trainer' || role === 'substitute'
}

function requireStaff(request: AuthRequest) {
  const authCtx = requireAuth(request)
  if (!isStaff(request)) throw new HttpsError('permission-denied', 'Staff role required.')
  return authCtx
}

interface QuoteLine {
  id: string
  profileId: string
  sessionId: string
  slotId: string
  label: string
  startsAt: string
  kind: Exclude<SeatKind, 'credit'>
  amountCents: number
  billLocked: boolean
  released: boolean
}

function asLines(value: unknown): QuoteLine[] {
  if (!Array.isArray(value)) return []
  return value.filter((line) => line && typeof line === 'object') as QuoteLine[]
}

function lineId(profileId: string, sessionId: string): string {
  return `${profileId}_${sessionId}`
}

async function loadQuestions(): Promise<HealthQuestion[]> {
  const snap = await db().doc('healthFormTemplate/current').get()
  const raw = snap.data()?.questions
  if (!Array.isArray(raw) || raw.length === 0) return HEALTH_FORM_SEED
  return raw.map((item: DocumentData) => ({
    id: String(item.id ?? ''),
    section: item.section,
    label: String(item.label ?? ''),
    type: item.type === 'yesno' || item.type === 'chips' ? item.type : 'text',
    required: item.required === true,
    order: Number(item.order ?? 0),
    hidden: item.hidden === true,
    flag: item.flag ? String(item.flag) : undefined,
    options: Array.isArray(item.options)
      ? item.options.map((o: DocumentData) => ({ id: String(o.id ?? ''), label: String(o.label ?? '') }))
      : undefined,
  }))
}

async function assertHealth(accountUid: string, profileId: string) {
  const snap = await db().doc(`users/${accountUid}/profiles/${profileId}`).get()
  if (!snap.exists) {
    throw new HttpsError('failed-precondition', 'Add this person before booking a class.')
  }
  const answers = (snap.data()?.answers ?? {}) as HealthAnswers
  const questions = await loadQuestions()
  if (!answersComplete(questions, answers)) {
    throw new HttpsError('failed-precondition', 'Save the health form for this person before booking.')
  }
  return snap
}

async function requireActiveAccount(uid: string) {
  const snap = await db().doc(`users/${uid}`).get()
  if (!snap.exists) throw new HttpsError('not-found', 'No member profile found for this account.')
  const status = String((snap.data()?.profile as DocumentData | undefined)?.status ?? '')
  if (status !== 'active') {
    throw new HttpsError('permission-denied', 'This account cannot book until it is active.')
  }
  return snap
}

async function loadBands(): Promise<DiscountBand[]> {
  const snap = await db().doc('discountBands/default').get()
  const raw = snap.data()?.bands
  if (!Array.isArray(raw)) return []
  return raw
    .map((band: DocumentData) => ({
      minClasses: Number(band.minClasses ?? 0),
      rateCents: Math.round(Number(band.ratePerClass ?? band.rateCents ?? 0) * (band.rateCents != null ? 1 : 100)),
    }))
    .filter((band) => band.minClasses >= 0 && band.rateCents > 0)
}

async function casualCents(): Promise<number> {
  const snap = await db().doc('pricingPlans/casual').get()
  const rate = Number(snap.data()?.ratePerClass)
  if (!Number.isFinite(rate) || rate <= 0) {
    throw new HttpsError(
      'failed-precondition',
      'The casual rate has not been set. Add it under Pricing before taking a casual booking.',
    )
  }
  return Math.round(rate * 100)
}

async function cutoffs(): Promise<{ releaseMs: number; joinMs: number }> {
  const snap = await db().doc('meta/settings').get()
  const hours = Number(snap.data()?.releaseCutoffHours)
  const minutes = Number(snap.data()?.creditJoinCutoffMinutes)
  const releaseHours = Number.isFinite(hours) && hours >= 0 ? hours : 2
  const joinMinutes = Number.isFinite(minutes) && minutes >= 0 ? minutes : 2
  return { releaseMs: releaseHours * 60 * 60 * 1000, joinMs: joinMinutes * 60 * 1000 }
}

function startsAtOf(data: DocumentData | undefined): Date | null {
  const startsAt = data?.startsAt
  if (startsAt instanceof Timestamp) return startsAt.toDate()
  return null
}

function reprice(lines: QuoteLine[], bands: DiscountBand[], lockedRate: number | null) {
  const committedCount = lines.filter((line) => line.kind === 'term' && !line.released).length
  const priced = lockedRate ?? (committedCount > 0 ? rateCentsForCount(committedCount, bands) : 0)
  if (committedCount > 0 && lockedRate == null && (priced == null || priced <= 0)) {
    throw new HttpsError(
      'failed-precondition',
      'Add a discount band that covers this class count before booking the term.',
    )
  }
  const rate = priced ?? 0
  const next = lines.map((line) =>
    line.kind === 'term' && !line.released && lockedRate == null ? { ...line, amountCents: rate } : line,
  )
  const totalCents = next.reduce((sum, line) => {
    if (line.released && !line.billLocked) return sum
    if (line.released && line.kind === 'casual') return sum
    return sum + Number(line.amountCents ?? 0)
  }, 0)
  return { lines: next, committedCount, ratePerClassCents: rate, totalCents }
}

function quoteFields(
  seasonId: string,
  lines: QuoteLine[],
  bands: DiscountBand[],
  lockedRate: number | null,
  status: 'draft' | 'owed',
) {
  const priced = reprice(lines, bands, lockedRate)
  return {
    seasonId,
    status,
    lockedRateCents: lockedRate,
    ...priced,
    updatedAt: FieldValue.serverTimestamp(),
  }
}

async function ensureLead(uid: string) {
  const userSnap = await db().doc(`users/${uid}`).get()
  const profile = (userSnap.data()?.profile ?? {}) as DocumentData
  const ref = db().doc(`users/${uid}/profiles/${uid}`)
  const existing = await ref.get()
  if (!existing.exists) {
    await ref.set({
      name: String(profile.name ?? 'Lead'),
      isLead: true,
      answers: {},
      attendanceSummary: { totalAttended: 0 },
      createdAt: FieldValue.serverTimestamp(),
    })
  }
  return ref
}

export const ensureHousehold = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  await ensureLead(authCtx.uid)
  const snap = await db().collection(`users/${authCtx.uid}/profiles`).get()
  return {
    ok: true,
    profiles: snap.docs.map((d) => ({ id: d.id, name: String(d.data().name ?? ''), isLead: d.data().isLead === true })),
  }
})

export const createFamilyProfile = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  await requireActiveAccount(authCtx.uid)
  const name = String(request.data?.name ?? '').trim()
  if (!name) throw new HttpsError('invalid-argument', 'A name is required.')
  await ensureLead(authCtx.uid)
  const existing = await db().collection(`users/${authCtx.uid}/profiles`).get()
  if (!canAddProfile(existing.size)) {
    throw new HttpsError('failed-precondition', 'This login already has 5 profiles.')
  }
  const ref = db().collection(`users/${authCtx.uid}/profiles`).doc()
  await ref.set({
    name,
    isLead: false,
    answers: {},
    attendanceSummary: { totalAttended: 0 },
    createdAt: FieldValue.serverTimestamp(),
  })
  return { ok: true, profileId: ref.id }
})

export const selectTermClass = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  await requireActiveAccount(authCtx.uid)
  const profileId = String(request.data?.profileId ?? '').trim()
  const seasonId = String(request.data?.seasonId ?? '').trim()
  const slotId = String(request.data?.slotId ?? '').trim()
  if (!profileId || !seasonId || !slotId) {
    throw new HttpsError('invalid-argument', 'profileId, seasonId, and slotId are required.')
  }
  await assertHealth(authCtx.uid, profileId)
  const season = await db().doc(`seasons/${seasonId}`).get()
  if (!season.exists) throw new HttpsError('not-found', 'Term not found.')

  const sessions = await db().collection('sessions').where('seasonId', '==', seasonId).get()
  const now = Date.now()
  const matches = sessions.docs.filter((docSnap) => {
    const data = docSnap.data()
    if (data.cancelled === true || String(data.slotId ?? '') !== slotId) return false
    const starts = startsAtOf(data)
    return Boolean(starts && starts.getTime() > now)
  })
  if (!matches.length) {
    throw new HttpsError('failed-precondition', 'That class has no remaining dates in this term.')
  }

  const bands = await loadBands()
  const quoteRef = db().doc(`users/${authCtx.uid}/termQuotes/${seasonId}`)

  const result = await db().runTransaction(async (tx) => {
    const quoteSnap = await tx.get(quoteRef)
    const profileSnap = await tx.get(db().doc(`users/${authCtx.uid}/profiles/${profileId}`))
    const displayName = String(profileSnap.data()?.name ?? '')
    const locked = quoteSnap.exists ? (quoteSnap.data()?.lockedRateCents as number | null) : null
    const lockedRate = typeof locked === 'number' ? locked : null
    let lines = asLines(quoteSnap.data()?.lines)
    let booked = 0
    let full = 0

    const reads: {
      ref: FirebaseFirestore.DocumentReference
      session: DocumentData
      rosterSize: number
      already: boolean
      cap: number
    }[] = []

    for (const docSnap of matches) {
      const sessionRef = docSnap.ref
      const session = await tx.get(sessionRef)
      const entry = await tx.get(sessionRef.collection('roster').doc(profileId))
      const roster = await tx.get(sessionRef.collection('roster'))
      reads.push({
        ref: sessionRef,
        session: session.data() ?? {},
        rosterSize: roster.size,
        already: entry.exists,
        cap: Number(session.data()?.cap ?? 0),
      })
    }

    for (const read of reads) {
      const sessionId = read.ref.id
      const id = lineId(profileId, sessionId)
      if (read.already || lines.some((line) => line.id === id && !line.released)) {
        continue
      }
      if (read.cap > 0 && read.rosterSize >= read.cap) {
        full += 1
        continue
      }
      const starts = startsAtOf(read.session)
      const kind: QuoteLine['kind'] = lockedRate != null ? 'addon' : 'term'
      const label = `${String(read.session.dayLabel ?? '')} ${String(read.session.time ?? '')}`.trim()
      lines.push({
        id,
        profileId,
        sessionId,
        slotId,
        label,
        startsAt: starts ? starts.toISOString() : '',
        kind,
        amountCents: 0,
        billLocked: false,
        released: false,
      })
      tx.set(read.ref.collection('roster').doc(profileId), {
        memberId: profileId,
        profileId,
        accountUid: authCtx.uid,
        displayName,
        kind: 'member',
        seatKind: kind,
        showName: true,
        status: 'booked',
        bookedBy: 'self',
        quoteId: seasonId,
        lineId: id,
        bookedAt: FieldValue.serverTimestamp(),
      })
      tx.update(read.ref, { bookedCount: read.rosterSize + 1 })
      booked += 1
    }

    const status = quoteSnap.data()?.status === 'owed' || lockedRate != null ? 'owed' : 'draft'
    tx.set(quoteRef, quoteFields(seasonId, lines, bands, lockedRate, status), { merge: true })
    return { booked, full, ...reprice(lines, bands, lockedRate) }
  })

  return { ok: true, ...result }
})

export const unselectTermDate = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  const profileId = String(request.data?.profileId ?? '').trim()
  const sessionId = String(request.data?.sessionId ?? '').trim()
  const seasonId = String(request.data?.seasonId ?? '').trim()
  if (!profileId || !sessionId || !seasonId) {
    throw new HttpsError('invalid-argument', 'profileId, sessionId, and seasonId are required.')
  }
  const bands = await loadBands()
  const quoteRef = db().doc(`users/${authCtx.uid}/termQuotes/${seasonId}`)
  const sessionRef = db().doc(`sessions/${sessionId}`)

  const result = await db().runTransaction(async (tx) => {
    const quoteSnap = await tx.get(quoteRef)
    if (!quoteSnap.exists) throw new HttpsError('not-found', 'No term bill to change.')
    if (typeof quoteSnap.data()?.lockedRateCents === 'number') {
      throw new HttpsError(
        'failed-precondition',
        'These dates are on the bill. Release a class for a credit instead.',
      )
    }
    const lines = asLines(quoteSnap.data()?.lines)
    const id = lineId(profileId, sessionId)
    const line = lines.find((item) => item.id === id && !item.released)
    if (!line || line.kind !== 'term') {
      throw new HttpsError('not-found', 'That date is not on the draft bill.')
    }
    const roster = await tx.get(sessionRef.collection('roster'))
    const entry = await tx.get(sessionRef.collection('roster').doc(profileId))
    const next = lines.filter((item) => item.id !== id)
    if (entry.exists) {
      tx.delete(entry.ref)
      tx.update(sessionRef, { bookedCount: Math.max(0, roster.size - 1) })
    }
    const priced = reprice(next, bands, null)
    tx.set(quoteRef, { ...quoteFields(seasonId, next, bands, null, 'draft') }, { merge: true })
    return priced
  })

  return { ok: true, ...result }
})

async function bookOne(
  accountUid: string,
  profileId: string,
  sessionId: string,
  bookedBy: 'self' | 'admin',
) {
  const sessionSnap = await db().doc(`sessions/${sessionId}`).get()
  if (!sessionSnap.exists) throw new HttpsError('not-found', 'Session not found.')
  const seasonId = String(sessionSnap.data()?.seasonId ?? 'open')
  const bands = await loadBands()
  const casual = await casualCents()
  const quoteRef = db().doc(`users/${accountUid}/termQuotes/${seasonId}`)

  return db().runTransaction(async (tx) => {
    const session = await tx.get(sessionSnap.ref)
    const entry = await tx.get(session.ref.collection('roster').doc(profileId))
    const roster = await tx.get(session.ref.collection('roster'))
    if (entry.exists) throw new HttpsError('already-exists', 'This person is already booked into that class.')
    const cap = Number(session.data()?.cap ?? 0)
    if (cap > 0 && roster.size >= cap) throw new HttpsError('resource-exhausted', 'This session is full.')
    const quoteSnap = await tx.get(quoteRef)
    const lockedRaw = quoteSnap.data()?.lockedRateCents
    const lockedRate = typeof lockedRaw === 'number' ? lockedRaw : null
    const lines = asLines(quoteSnap.data()?.lines)
    const hasTerm = lines.some((line) => line.profileId === profileId && line.kind === 'term')
    const kind: QuoteLine['kind'] = lockedRate != null && hasTerm ? 'addon' : 'casual'
    const amountCents = kind === 'addon' ? lockedRate ?? casual : casual
    const starts = startsAtOf(session.data())
    const id = lineId(profileId, sessionId)
    const profile = await tx.get(db().doc(`users/${accountUid}/profiles/${profileId}`))
    lines.push({
      id,
      profileId,
      sessionId,
      slotId: String(session.data()?.slotId ?? ''),
      label: `${String(session.data()?.dayLabel ?? '')} ${String(session.data()?.time ?? '')}`.trim(),
      startsAt: starts ? starts.toISOString() : '',
      kind,
      amountCents,
      billLocked: false,
      released: false,
    })
    tx.set(session.ref.collection('roster').doc(profileId), {
      memberId: profileId,
      profileId,
      accountUid,
      displayName: String(profile.data()?.name ?? ''),
      kind: 'member',
      seatKind: kind,
      showName: true,
      status: 'booked',
      bookedBy,
      quoteId: seasonId,
      lineId: id,
      bookedAt: FieldValue.serverTimestamp(),
    })
    tx.update(session.ref, { bookedCount: roster.size + 1 })
    const status = lockedRate != null ? 'owed' : 'draft'
    tx.set(quoteRef, quoteFields(seasonId, lines, bands, lockedRate, status), { merge: true })
    return { amountCents, kind }
  })
}

export const bookProfileSession = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  await requireActiveAccount(authCtx.uid)
  const profileId = String(request.data?.profileId ?? '').trim()
  const sessionId = String(request.data?.sessionId ?? '').trim()
  if (!profileId || !sessionId) {
    throw new HttpsError('invalid-argument', 'profileId and sessionId are required.')
  }
  await assertHealth(authCtx.uid, profileId)
  const result = await bookOne(authCtx.uid, profileId, sessionId, 'self')
  return { ok: true, sessionId, ...result }
})

async function mintCredit(
  accountUid: string,
  sourceSeasonId: string,
  expiresAt: Timestamp,
  profileId: string,
  sessionId: string,
) {
  const ref = db().collection(`users/${accountUid}/credits`).doc()
  await ref.set({
    status: 'available',
    sourceSeasonId,
    expiresAt,
    profileId,
    sessionId,
    createdAt: FieldValue.serverTimestamp(),
  })
  return ref.id
}

function seasonExpiry(endDate: string): Timestamp {
  const parsed = new Date(`${endDate}T23:59:59+13:00`)
  return Timestamp.fromDate(Number.isNaN(parsed.getTime()) ? new Date() : parsed)
}

export const releaseProfileSeat = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  const staff = isStaff(request)
  const accountUid = staff ? String(request.data?.accountUid ?? authCtx.uid).trim() : authCtx.uid
  const profileId = String(request.data?.profileId ?? '').trim()
  const sessionId = String(request.data?.sessionId ?? '').trim()
  if (!profileId || !sessionId) {
    throw new HttpsError('invalid-argument', 'profileId and sessionId are required.')
  }
  const override = staff && request.data?.override === true
  const grantCredit = staff && request.data?.grantCredit === true
  const { releaseMs } = await cutoffs()
  const sessionRef = db().doc(`sessions/${sessionId}`)
  const sessionSnap = await sessionRef.get()
  if (!sessionSnap.exists) throw new HttpsError('not-found', 'Session not found.')
  const starts = startsAtOf(sessionSnap.data())
  if (!starts) {
    throw new HttpsError('failed-precondition', 'This class has no start time, so it cannot be released.')
  }
  const cutoffOpen = override || starts.getTime() - Date.now() >= releaseMs
  const seasonId = String(sessionSnap.data()?.seasonId ?? request.data?.seasonId ?? 'open')
  const quoteRef = db().doc(`users/${accountUid}/termQuotes/${seasonId}`)
  const bands = await loadBands()

  const outcome = await db().runTransaction(async (tx) => {
    const entryRef = sessionRef.collection('roster').doc(profileId)
    const entry = await tx.get(entryRef)
    if (!entry.exists) throw new HttpsError('not-found', 'That person is not booked into this class.')
    if (String(entry.data()?.accountUid ?? accountUid) !== accountUid && !staff) {
      throw new HttpsError('permission-denied', 'That seat belongs to another login.')
    }
    const quoteSnap = await tx.get(quoteRef)
    const lines = asLines(quoteSnap.data()?.lines)
    const id = String(entry.data()?.lineId ?? lineId(profileId, sessionId))
    const line = lines.find((item) => item.id === id)
    const kind = (String(entry.data()?.seatKind ?? line?.kind ?? 'casual') || 'casual') as SeatKind
    const billLocked = line?.billLocked === true
    const decision = releaseOutcome({ kind, billLocked, cutoffOpen: cutoffOpen || grantCredit })
    if (decision === 'refuse' && !grantCredit) {
      throw new HttpsError(
        'failed-precondition',
        kind === 'casual' && billLocked
          ? 'This casual class is already paid. Ask the studio to adjust it.'
          : 'This class is inside the release cutoff.',
      )
    }
    const roster = await tx.get(sessionRef.collection('roster'))
    tx.delete(entryRef)
    tx.update(sessionRef, { bookedCount: Math.max(0, roster.size - 1) })

    if (decision === 'restore') {
      const creditId = String(entry.data()?.creditId ?? '')
      if (creditId) {
        tx.set(
          db().doc(`users/${accountUid}/credits/${creditId}`),
          { status: 'available', spentSessionId: FieldValue.delete(), restoredAt: FieldValue.serverTimestamp() },
          { merge: true },
        )
      }
      return { decision, creditId: creditId || null }
    }

    if (decision === 'remove' && line) {
      const next = lines.filter((item) => item.id !== id)
      const lockedRaw = quoteSnap.data()?.lockedRateCents
      const lockedRate = typeof lockedRaw === 'number' ? lockedRaw : null
      tx.set(
        quoteRef,
        quoteFields(seasonId, next, bands, lockedRate, lockedRate != null ? 'owed' : 'draft'),
        { merge: true },
      )
      return { decision, creditId: null }
    }

    if (line) {
      const next = lines.map((item) => (item.id === id ? { ...item, released: true } : item))
      const lockedRaw = quoteSnap.data()?.lockedRateCents
      const lockedRate = typeof lockedRaw === 'number' ? lockedRaw : null
      tx.set(quoteRef, quoteFields(seasonId, next, bands, lockedRate, 'owed'), { merge: true })
    }
    return { decision: grantCredit || decision === 'credit' ? 'credit' : decision, creditId: null }
  })

  if (outcome.decision === 'credit') {
    const season = seasonId === 'open' ? null : await db().doc(`seasons/${seasonId}`).get()
    const expiresAt = seasonExpiry(String(season?.data()?.endDate ?? ''))
    const creditId = await mintCredit(accountUid, seasonId, expiresAt, profileId, sessionId)
    return { ok: true, decision: 'credit', creditId }
  }

  return { ok: true, decision: outcome.decision, creditId: outcome.creditId }
})

export const spendCredit = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  await requireActiveAccount(authCtx.uid)
  const profileId = String(request.data?.profileId ?? '').trim()
  const sessionId = String(request.data?.sessionId ?? '').trim()
  if (!profileId || !sessionId) {
    throw new HttpsError('invalid-argument', 'profileId and sessionId are required.')
  }
  await assertHealth(authCtx.uid, profileId)
  const { joinMs } = await cutoffs()
  const sessionRef = db().doc(`sessions/${sessionId}`)

  const result = await db().runTransaction(async (tx) => {
    const session = await tx.get(sessionRef)
    if (!session.exists) throw new HttpsError('not-found', 'Session not found.')
    const starts = startsAtOf(session.data())
    if (!starts || starts.getTime() - Date.now() < joinMs) {
      throw new HttpsError('failed-precondition', 'This class is inside the credit cutoff.')
    }
    const entry = await tx.get(sessionRef.collection('roster').doc(profileId))
    const roster = await tx.get(sessionRef.collection('roster'))
    if (entry.exists) throw new HttpsError('already-exists', 'This person is already booked into that class.')
    const cap = Number(session.data()?.cap ?? 0)
    if (cap > 0 && roster.size >= cap) throw new HttpsError('resource-exhausted', 'This session is full.')
    const credits = await tx.get(db().collection(`users/${authCtx.uid}/credits`))
    const now = Date.now()
    const open = credits.docs
      .filter((docSnap) => docSnap.data().status === 'available')
      .filter((docSnap) => {
        const expires = docSnap.data().expiresAt
        return expires instanceof Timestamp && expires.toDate().getTime() > now
      })
      .sort((a, b) => a.data().expiresAt.toMillis() - b.data().expiresAt.toMillis())
    const credit = open[0]
    if (!credit) throw new HttpsError('failed-precondition', 'No credit is available.')
    const profile = await tx.get(db().doc(`users/${authCtx.uid}/profiles/${profileId}`))
    tx.set(sessionRef.collection('roster').doc(profileId), {
      memberId: profileId,
      profileId,
      accountUid: authCtx.uid,
      displayName: String(profile.data()?.name ?? ''),
      kind: 'member',
      seatKind: 'credit',
      showName: true,
      status: 'booked',
      bookedBy: 'self',
      creditId: credit.id,
      bookedAt: FieldValue.serverTimestamp(),
    })
    tx.update(sessionRef, { bookedCount: roster.size + 1 })
    tx.set(
      credit.ref,
      { status: 'spent', spentSessionId: sessionId, spentByProfileId: profileId, spentAt: FieldValue.serverTimestamp() },
      { merge: true },
    )
    return { creditId: credit.id }
  })

  return { ok: true, sessionId, ...result }
})

export const giftCredit = onCall(callableOptions(), async (request) => {
  const authCtx = requireAuth(request)
  const email = String(request.data?.email ?? '').trim().toLowerCase()
  if (!email.includes('@')) throw new HttpsError('invalid-argument', 'Enter the friend’s email.')
  let recipientUid = ''
  try {
    recipientUid = (await getAuth().getUserByEmail(email)).uid
  } catch {
    throw new HttpsError('not-found', 'That person needs their own login before they can take a credit.')
  }
  if (recipientUid === authCtx.uid) {
    throw new HttpsError('invalid-argument', 'Choose someone else’s login.')
  }

  const creditId = await db().runTransaction(async (tx) => {
    const credits = await tx.get(db().collection(`users/${authCtx.uid}/credits`))
    const now = Date.now()
    const open = credits.docs.find((docSnap) => {
      if (docSnap.data().status !== 'available') return false
      const expires = docSnap.data().expiresAt
      return expires instanceof Timestamp && expires.toDate().getTime() > now
    })
    if (!open) throw new HttpsError('failed-precondition', 'No credit is available to send.')
    const next = db().collection(`users/${recipientUid}/credits`).doc()
    tx.set(next, {
      ...open.data(),
      status: 'available',
      giftedFrom: authCtx.uid,
      createdAt: FieldValue.serverTimestamp(),
    })
    tx.delete(open.ref)
    return next.id
  })

  return { ok: true, creditId }
})

export const addProfileToSession = onCall(callableOptions(), async (request) => {
  requireStaff(request)
  const sessionId = String(request.data?.sessionId ?? '').trim()
  const accountUid = String(request.data?.accountUid ?? request.data?.memberId ?? '').trim()
  const profileId = String(request.data?.profileId ?? accountUid).trim()
  if (!sessionId || !accountUid || !profileId) {
    throw new HttpsError('invalid-argument', 'sessionId and profileId are required.')
  }
  await ensureLead(accountUid)
  await assertHealth(accountUid, profileId)
  const complimentary = request.data?.complimentary === true
  if (complimentary) {
    const seasonSnap = await db().doc(`sessions/${sessionId}`).get()
    const seasonId = String(seasonSnap.data()?.seasonId ?? 'open')
    const season = seasonId === 'open' ? null : await db().doc(`seasons/${seasonId}`).get()
    const expiresAt = seasonExpiry(String(season?.data()?.endDate ?? ''))
    const creditRef = db().collection(`users/${accountUid}/credits`).doc()
    await db().runTransaction(async (tx) => {
      const sessionRef = db().doc(`sessions/${sessionId}`)
      const session = await tx.get(sessionRef)
      if (!session.exists) throw new HttpsError('not-found', 'Session not found.')
      const entry = await tx.get(sessionRef.collection('roster').doc(profileId))
      const roster = await tx.get(sessionRef.collection('roster'))
      if (entry.exists) throw new HttpsError('already-exists', 'This person is already booked.')
      const cap = Number(session.data()?.cap ?? 0)
      if (cap > 0 && roster.size >= cap) throw new HttpsError('resource-exhausted', 'This session is full.')
      const profile = await tx.get(db().doc(`users/${accountUid}/profiles/${profileId}`))
      tx.set(creditRef, {
        status: 'spent',
        sourceSeasonId: seasonId,
        expiresAt,
        profileId,
        sessionId,
        spentSessionId: sessionId,
        spentByProfileId: profileId,
        createdAt: FieldValue.serverTimestamp(),
      })
      tx.set(sessionRef.collection('roster').doc(profileId), {
        memberId: profileId,
        profileId,
        accountUid,
        displayName: String(profile.data()?.name ?? ''),
        kind: 'member',
        seatKind: 'credit',
        showName: true,
        status: 'booked',
        bookedBy: 'admin',
        complimentary: true,
        creditId: creditRef.id,
        bookedAt: FieldValue.serverTimestamp(),
      })
      tx.update(sessionRef, { bookedCount: roster.size + 1 })
    })
    return { ok: true, complimentary: true }
  }

  await bookOne(accountUid, profileId, sessionId, 'admin')
  return { ok: true, complimentary: false }
})

/** First payment locks every household quote. Later payments lock any new lines. */
export async function lockHouseholdQuotes(uid: string): Promise<void> {
  const quotes = await db().collection(`users/${uid}/termQuotes`).get()
  for (const quote of quotes.docs) {
    const data = quote.data()
    const lines = asLines(data.lines).map((line) => ({ ...line, billLocked: true }))
    const lockedRate =
      typeof data.lockedRateCents === 'number' ? data.lockedRateCents : (data.ratePerClassCents ?? null)
    await quote.ref.set(
      {
        lines,
        lockedRateCents: lockedRate,
        status: 'owed',
        lockedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    )
  }
}

export { attendanceTarget }

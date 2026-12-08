import { useEffect, useMemo, useState } from 'react'
import { collection, onSnapshot, query, where } from 'firebase/firestore'
import { answersComplete, HEALTH_FORM_SEED, type HealthQuestion } from '@gbtt/shared/studio/healthForm'
import { getFirestoreDb } from '@gbtt/shared/studio/firebase/init'
import {
  saveHealthAnswers,
  subscribeHealthTemplate,
  subscribeMyCredits,
  subscribeMyProfiles,
  subscribeMyQuotes,
  type FamilyProfile,
  type TermQuote,
} from '@gbtt/shared/studio/firebase/liveFamily'
import { subscribeSeasons, type LiveSeason } from '@gbtt/shared/studio/firebase/liveSeasons'
import {
  studioBookProfileSession,
  studioCreateFamilyProfile,
  studioEnsureHousehold,
  studioGiftCredit,
  studioReleaseProfileSeat,
  studioSelectTermClass,
  studioSpendCredit,
  studioUnselectTermDate,
} from '@gbtt/shared/studio/studioAuth'
import type { ClassOccurrence } from '@gbtt/shared/studio/fitnessStudio'
import { HealthFormSteps } from './HealthFormSteps'

interface SlotChoice {
  slotId: string
  label: string
  classTypeId: string
}

/**
 * Term booking for one login. The selected person stays in the chips.
 * One tap on a class holds every remaining date. A date chip turns that
 * date off while the bill is still a draft.
 */
export function FamilyDesk({
  uid,
  selected,
  classNames,
  onSessionIds,
}: {
  uid: string
  selected: ClassOccurrence | null
  classNames: Record<string, string>
  onSessionIds?: (ids: string[]) => void
}) {
  const [profiles, setProfiles] = useState<FamilyProfile[]>([])
  const [profileId, setProfileId] = useState<string | null>(null)
  const [quotes, setQuotes] = useState<TermQuote[]>([])
  const [credits, setCredits] = useState(0)
  const [questions, setQuestions] = useState<HealthQuestion[]>(HEALTH_FORM_SEED)
  const [seasons, setSeasons] = useState<LiveSeason[]>([])
  const [seasonId, setSeasonId] = useState('')
  const [slots, setSlots] = useState<SlotChoice[]>([])
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [showHealth, setShowHealth] = useState(false)
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    void studioEnsureHousehold()
  }, [uid])

  useEffect(() => subscribeMyProfiles(uid, (state) => setProfiles(state.profiles)), [uid])
  useEffect(() => subscribeMyQuotes(uid, setQuotes), [uid])
  useEffect(
    () =>
      subscribeMyCredits(uid, (rows) =>
        setCredits(rows.filter((row) => row.status === 'available').length),
      ),
    [uid],
  )
  useEffect(() => subscribeHealthTemplate(setQuestions), [])
  useEffect(
    () =>
      subscribeSeasons((state) => {
        setSeasons(state.seasons)
        setSeasonId((current) => current || state.seasons[0]?.id || '')
      }),
    [],
  )

  useEffect(() => {
    setProfileId((current) => current ?? profiles[0]?.id ?? null)
  }, [profiles])

  useEffect(() => {
    const db = getFirestoreDb()
    if (!db || !seasonId) {
      setSlots([])
      return
    }
    return onSnapshot(query(collection(db, 'sessions'), where('seasonId', '==', seasonId)), (snap) => {
      const now = Date.now()
      const seen = new Map<string, SlotChoice>()
      for (const docSnap of snap.docs) {
        const data = docSnap.data()
        if (data.cancelled === true) continue
        const starts = data.startsAt?.toDate?.()?.getTime?.() ?? 0
        if (starts && starts < now) continue
        const slotId = String(data.slotId ?? '')
        if (!slotId || seen.has(slotId)) continue
        const classTypeId = String(data.classTypeId ?? '')
        seen.set(slotId, {
          slotId,
          label: `${classTypeId} · ${data.dayLabel ?? ''} ${data.time ?? ''}`.trim(),
          classTypeId,
        })
      }
      setSlots([...seen.values()])
    })
  }, [seasonId])

  const profile = profiles.find((item) => item.id === profileId) ?? null
  const quote = quotes.find((item) => item.seasonId === seasonId) ?? quotes[0] ?? null
  const healthReady = profile ? answersComplete(questions, profile.answers) : false
  const mine = useMemo(
    () => (quote?.lines ?? []).filter((line) => line.profileId === profileId && !line.released),
    [quote, profileId],
  )
  const selectedLine = selected ? mine.find((line) => line.sessionId === selected.id) : undefined
  const money = (cents: number) => `$${(cents / 100).toFixed(2)}`

  useEffect(() => {
    const ids = quotes.flatMap((item) =>
      item.lines.filter((line) => !line.released).map((line) => line.sessionId),
    )
    onSessionIds?.(ids)
  }, [quotes, onSessionIds])

  const run = async (action: () => Promise<string | null>, success: string) => {
    setBusy(true)
    setError(null)
    setNote(null)
    const err = await action()
    setBusy(false)
    if (err) setError(err)
    else setNote(success)
  }

  return (
    <section className="family-desk">
      <h2>Family</h2>
      <div className="family-chips">
        {profiles.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`chip${item.id === profileId ? ' selected' : ''}`}
            onClick={() => {
              setProfileId(item.id)
              setShowHealth(false)
            }}
          >
            {item.name || 'Profile'}
          </button>
        ))}
      </div>

      {profiles.length < 5 ? (
        <form
          className="family-add"
          onSubmit={(e) => {
            e.preventDefault()
            const next = name.trim()
            if (!next) return
            void run(async () => {
              const err = await studioCreateFamilyProfile(next)
              if (!err) setName('')
              return err
            }, `${next} added.`)
          }}
        >
          <input
            value={name}
            placeholder="Add a person"
            aria-label="New profile name"
            onChange={(e) => setName(e.target.value)}
          />
          <button type="submit" className="btn ghost" disabled={busy || !name.trim()}>
            Add
          </button>
        </form>
      ) : (
        <p className="hint">5 profiles on this login.</p>
      )}

      {profile ? (
        <div className="btn-row">
          <button type="button" className="btn ghost" onClick={() => setShowHealth((open) => !open)}>
            {healthReady ? 'Health form' : 'Health form required'}
          </button>
          <p className="hint family-credit-count">{credits} credit{credits === 1 ? '' : 's'}</p>
        </div>
      ) : (
        <p className="hint">Opening profiles…</p>
      )}

      {showHealth && profile ? (
        <HealthFormSteps
          key={profile.id}
          questions={questions}
          answers={profile.answers}
          busy={busy}
          onSave={(answers) => saveHealthAnswers(uid, profile.id, answers)}
        />
      ) : null}

      {profile && healthReady && !showHealth ? (
        <>
          {seasons.length > 1 ? (
            <div className="family-chips">
              {seasons.map((season) => (
                <button
                  key={season.id}
                  type="button"
                  className={`chip${season.id === seasonId ? ' selected' : ''}`}
                  onClick={() => setSeasonId(season.id)}
                >
                  {season.name}
                </button>
              ))}
            </div>
          ) : null}
          {!seasons.length ? <p className="hint">No term is open yet.</p> : null}
          <div className="family-chips">
            {slots.map((slot) => (
              <button
                key={slot.slotId}
                type="button"
                className="chip"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => studioSelectTermClass({ profileId: profile.id, seasonId, slotId: slot.slotId }),
                    'Whole term selected.',
                  )
                }
              >
                {(classNames[slot.classTypeId] ?? slot.classTypeId) +
                  slot.label.slice(slot.classTypeId.length)}
              </button>
            ))}
          </div>
          {quote ? (
            <p className="family-total">
              {quote.committedCount} classes · {money(quote.ratePerClassCents)} · {money(quote.totalCents)}
              {quote.lockedRateCents != null ? ' · rate locked' : ''}
            </p>
          ) : null}
          {quote && quote.lockedRateCents == null ? (
            <div className="family-chips">
              {mine
                .filter((line) => line.kind === 'term')
                .map((line) => (
                  <button
                    key={line.id}
                    type="button"
                    className="chip selected"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () =>
                          studioUnselectTermDate({
                            profileId: profile.id,
                            sessionId: line.sessionId,
                            seasonId: quote.seasonId,
                          }),
                        'Date removed.',
                      )
                    }
                  >
                    {line.label || line.startsAt.slice(0, 10)}
                  </button>
                ))}
            </div>
          ) : null}
        </>
      ) : null}

      {profile && selected ? (
        <div className="btn-row">
          {selectedLine ? (
            <button
              type="button"
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(
                  () =>
                    studioReleaseProfileSeat({
                      profileId: profile.id,
                      sessionId: selected.id,
                      seasonId: selected.seasonId,
                    }),
                  'Released.',
                )
              }
            >
              {selectedLine.billLocked && selectedLine.kind !== 'casual' ? 'Release · 1 credit' : 'Release'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="btn primary"
                disabled={busy || !healthReady}
                onClick={() =>
                  void run(() => studioBookProfileSession(profile.id, selected.id), 'Booked.')
                }
              >
                Book this class
              </button>
              {credits > 0 ? (
                <button
                  type="button"
                  className="btn ghost"
                  disabled={busy || !healthReady}
                  onClick={() =>
                    void run(() => studioSpendCredit(profile.id, selected.id), 'Credit used.')
                  }
                >
                  Use credit
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : null}

      {credits > 0 ? (
        <form
          className="family-add"
          onSubmit={(e) => {
            e.preventDefault()
            void run(async () => {
              const err = await studioGiftCredit(email.trim())
              if (!err) setEmail('')
              return err
            }, 'Credit sent.')
          }}
        >
          <input
            type="email"
            value={email}
            placeholder="Friend’s email"
            aria-label="Friend’s email"
            onChange={(e) => setEmail(e.target.value)}
          />
          <button type="submit" className="btn ghost" disabled={busy || !email.includes('@')}>
            Send credit
          </button>
        </form>
      ) : null}

      {note ? <p className="form-success">{note}</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
    </section>
  )
}

import type { LiveStatus } from '@gbtt/shared/studio/firebase/liveSessions'
import type { RosterEntry } from '@gbtt/shared/studio/fitnessStudio'

export interface RollPerson {
  uid: string
  name: string
  accountUid?: string
  limitations?: string
  riskNotes?: string
  healthFlag?: string
  healthLines?: string[]
}

interface RoleCallRosterProps {
  heading?: string
  roster: RosterEntry[]
  rosterStatus: LiveStatus
  fromCache?: boolean
  error: string | null
  members: RollPerson[]
  addMemberId: string
  onAddMemberIdChange: (id: string) => void
  complimentaryAdd?: boolean
  onComplimentaryAddChange?: (value: boolean) => void
  onMarkAttendance: (memberId: string, attended: boolean) => void
  onAddMember: () => void
  addBusy?: boolean
}

function personFor(memberId: string | undefined, members: RollPerson[]): RollPerson | null {
  if (!memberId) return null
  return members.find((m) => m.uid === memberId) ?? null
}

function staffNoteFor(person: RollPerson | null): string | null {
  if (!person) return null
  const bits = [person.limitations?.trim() ?? '', person.riskNotes?.trim() ?? ''].filter(Boolean)
  return bits.length ? bits.join(' · ') : null
}

/** Tick list + walk-in add, shared by the calendar detail and the Role call overlay. */
export function RoleCallRoster({
  heading,
  roster,
  rosterStatus,
  fromCache,
  error,
  members,
  addMemberId,
  onAddMemberIdChange,
  complimentaryAdd = false,
  onComplimentaryAddChange,
  onMarkAttendance,
  onAddMember,
  addBusy = false,
}: RoleCallRosterProps) {
  return (
    <div className="role-call-panel">
      {heading ? <h3>{heading}</h3> : null}
      {error ? <p className="form-error">{error}</p> : null}
      {rosterStatus === 'loading' ? <p className="hint">Loading roster…</p> : null}
      {fromCache ? (
        <p className="hint">Showing the last roster while we check for changes…</p>
      ) : null}
      {rosterStatus === 'ready' && !roster.length ? (
        <p className="hint">Nobody booked into this session yet.</p>
      ) : null}
      <ul className="role-call-list">
        {roster.map((r) => {
          const person = personFor(r.memberId, members)
          const note = staffNoteFor(person)
          const flag = person?.healthFlag
          const lines = person?.healthLines ?? []
          return (
          <li key={`${r.memberId ?? r.displayName}`}>
            <label className={`exercise-check${r.status === 'attended' ? ' on' : ''}`}>
              <input
                type="checkbox"
                checked={r.status === 'attended'}
                onChange={(e) => {
                  if (!r.memberId) return
                  onMarkAttendance(r.memberId, e.target.checked)
                }}
              />
              <span>
                {r.displayName}
                {r.kind === 'guest' ? ' *' : ''}
                {flag ? ` · ${flag}` : ''}
                {r.complimentary
                  ? ' (makeup)'
                  : r.bookedBy === 'admin'
                    ? ' (admin added)'
                    : ''}
              </span>
            </label>
            {lines.length ? (
              <details className="role-call-health">
                <summary>Health form</summary>
                <ul>
                  {lines.map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                </ul>
              </details>
            ) : null}
            {note ? <p className="hint role-call-note">{note}</p> : null}
          </li>
          )
        })}
      </ul>
      <div className="add-exercise-row">
        <select
          value={addMemberId}
          onChange={(e) => onAddMemberIdChange(e.target.value)}
          aria-label="Add member to session"
        >
          <option value="">Add client to session…</option>
          {members
            .filter((u) => !roster.some((r) => r.memberId === u.uid))
            .map((u) => (
              <option key={u.uid} value={u.uid}>
                {u.name}
              </option>
            ))}
        </select>
        <button
          type="button"
          className="btn ghost"
          disabled={!addMemberId || addBusy}
          onClick={onAddMember}
        >
          Add
        </button>
      </div>
      {onComplimentaryAddChange ? (
        <label className="exercise-check">
          <input
            type="checkbox"
            checked={complimentaryAdd}
            onChange={(e) => onComplimentaryAddChange(e.target.checked)}
          />
          <span>Complimentary / makeup (no extra charge)</span>
        </label>
      ) : null}
    </div>
  )
}

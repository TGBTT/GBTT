import { useState } from 'react'
import {
  HEALTH_SECTIONS,
  questionsForSection,
  type HealthAnswers,
  type HealthQuestion,
  type HealthSectionId,
} from '@gbtt/shared/studio/healthForm'

/**
 * One section of the enrolment form. Yes/no is two buttons. A detail box
 * opens only after Yes. Injury areas are chips, with a note only once one is on.
 */
export function HealthFormSteps({
  questions,
  answers,
  onSave,
  busy,
}: {
  questions: HealthQuestion[]
  answers: HealthAnswers
  onSave: (answers: HealthAnswers) => Promise<string | null>
  busy?: boolean
}) {
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<HealthAnswers>(answers)
  const [error, setError] = useState<string | null>(null)
  const section = HEALTH_SECTIONS[step]
  const fields = questionsForSection(questions, section.id)

  const setAnswer = (id: string, patch: HealthAnswers[string]) => {
    setDraft((current) => ({ ...current, [id]: { ...current[id], ...patch } }))
  }

  const save = async (nextStep: number) => {
    setError(null)
    const err = await onSave(draft)
    setError(err)
    if (!err) setStep(nextStep)
  }

  return (
    <div className="family-step">
      <div className="family-chips" role="tablist">
        {HEALTH_SECTIONS.map((item, index) => (
          <button
            key={item.id}
            type="button"
            className={`chip${index === step ? ' selected' : ''}`}
            onClick={() => setStep(index)}
          >
            {item.label}
          </button>
        ))}
      </div>
      <SectionFields section={section.id} fields={fields} draft={draft} onChange={setAnswer} />
      {error ? <p className="form-error">{error}</p> : null}
      <div className="btn-row">
        {step > 0 ? (
          <button type="button" className="btn ghost" disabled={busy} onClick={() => void save(step - 1)}>
            Back
          </button>
        ) : null}
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={() => void save(Math.min(step + 1, HEALTH_SECTIONS.length - 1))}
        >
          {step === HEALTH_SECTIONS.length - 1 ? 'Save' : 'Save and continue'}
        </button>
      </div>
    </div>
  )
}

function SectionFields({
  section,
  fields,
  draft,
  onChange,
}: {
  section: HealthSectionId
  fields: HealthQuestion[]
  draft: HealthAnswers
  onChange: (id: string, patch: HealthAnswers[string]) => void
}) {
  if (section === 'injury') {
    const question = fields[0]
    if (!question) return <p className="hint">No injury questions.</p>
    const selected = new Set(draft[question.id]?.selected ?? [])
    return (
      <div>
        <p className="hint">{question.label}</p>
        <div className="family-chips">
          {(question.options ?? []).map((option) => {
            const on = selected.has(option.id)
            return (
              <button
                key={option.id}
                type="button"
                className={`chip${on ? ' selected' : ''}`}
                onClick={() => {
                  const next = new Set(selected)
                  if (on) next.delete(option.id)
                  else next.add(option.id)
                  onChange(question.id, { selected: [...next] })
                }}
              >
                {option.label}
              </button>
            )
          })}
        </div>
        {selected.size ? (
          <label className="field">
            Notes
            <input
              value={draft[question.id]?.detail ?? ''}
              onChange={(e) => onChange(question.id, { detail: e.target.value })}
            />
          </label>
        ) : null}
      </div>
    )
  }

  return (
    <div>
      {fields.map((question) => {
        const answer = draft[question.id]
        if (question.type === 'yesno') {
          return (
            <div key={question.id} className="family-yesno">
              <p>{question.label}</p>
              <div className="btn-row">
                <button
                  type="button"
                  className={`chip${answer?.yes === true ? ' selected' : ''}`}
                  onClick={() => onChange(question.id, { yes: true })}
                >
                  Yes
                </button>
                <button
                  type="button"
                  className={`chip${answer?.yes === false ? ' selected' : ''}`}
                  onClick={() => onChange(question.id, { yes: false, detail: '' })}
                >
                  No
                </button>
              </div>
              {answer?.yes ? (
                <label className="field">
                  Details
                  <input
                    value={answer.detail ?? ''}
                    onChange={(e) => onChange(question.id, { detail: e.target.value })}
                  />
                </label>
              ) : null}
            </div>
          )
        }
        return (
          <label key={question.id} className="field">
            {question.label}
            <input
              value={answer?.text ?? ''}
              onChange={(e) => onChange(question.id, { text: e.target.value })}
            />
          </label>
        )
      })}
    </div>
  )
}

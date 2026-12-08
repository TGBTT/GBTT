import { useEffect, useState } from 'react'
import {
  HEALTH_FORM_SEED,
  HEALTH_SECTIONS,
  questionsForSection,
  type HealthQuestion,
  type HealthSectionId,
} from '@gbtt/shared/studio/healthForm'
import { saveHealthTemplate, subscribeHealthTemplate } from '@gbtt/shared/studio/firebase/liveFamily'

/** One section of the enrolment form at a time. Admin renames, reorders, hides, and adds. */
export function HealthTemplateEditor() {
  const [questions, setQuestions] = useState<HealthQuestion[]>(HEALTH_FORM_SEED)
  const [section, setSection] = useState<HealthSectionId>('details')
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => subscribeHealthTemplate(setQuestions), [])

  const fields = questionsForSection(questions, section)

  const patch = (id: string, next: Partial<HealthQuestion>) => {
    setSaved(false)
    setQuestions((current) => current.map((q) => (q.id === id ? { ...q, ...next } : q)))
  }

  const move = (id: string, direction: -1 | 1) => {
    setSaved(false)
    setQuestions((current) => {
      const ordered = questionsForSection(current, section)
      const index = ordered.findIndex((q) => q.id === id)
      const swap = ordered[index + direction]
      if (!swap) return current
      const from = ordered[index]
      return current.map((q) => {
        if (q.id === from.id) return { ...q, order: swap.order }
        if (q.id === swap.id) return { ...q, order: from.order }
        return q
      })
    })
  }

  const add = () => {
    const id = `q-${Date.now()}`
    setQuestions((current) => [
      ...current,
      {
        id,
        section,
        label: 'New question',
        type: 'text',
        required: false,
        order: fields.length,
      },
    ])
  }

  return (
    <div>
      <h3>Health form</h3>
      <div className="family-chips">
        {HEALTH_SECTIONS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`chip${item.id === section ? ' selected' : ''}`}
            onClick={() => setSection(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>
      {fields.map((question) => (
        <div key={question.id} className="family-question">
          <input
            value={question.label}
            aria-label="Question"
            onChange={(e) => patch(question.id, { label: e.target.value })}
          />
          <label className="exercise-check">
            <input
              type="checkbox"
              checked={question.required}
              onChange={(e) => patch(question.id, { required: e.target.checked })}
            />
            <span>Required</span>
          </label>
          <button type="button" className="btn ghost" onClick={() => move(question.id, -1)}>
            Up
          </button>
          <button type="button" className="btn ghost" onClick={() => move(question.id, 1)}>
            Down
          </button>
          <button type="button" className="btn ghost" onClick={() => patch(question.id, { hidden: !question.hidden })}>
            {question.hidden ? 'Show' : 'Hide'}
          </button>
        </div>
      ))}
      <div className="btn-row">
        <button type="button" className="btn ghost" onClick={add}>
          Add question
        </button>
        <button type="button" className="btn ghost" onClick={() => setQuestions(HEALTH_FORM_SEED)}>
          Reset to enrolment form
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            void (async () => {
              const err = await saveHealthTemplate(questions)
              setError(err)
              setSaved(!err)
            })()
          }}
        >
          Save form
        </button>
      </div>
      {saved ? <p className="form-success">Form saved.</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
    </div>
  )
}

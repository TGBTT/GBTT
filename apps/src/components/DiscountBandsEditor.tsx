import { useEffect, useState } from 'react'
import {
  saveDiscountBands,
  subscribeDiscountBands,
  type DiscountBand,
} from '@gbtt/shared/studio/firebase/liveFamily'

/** Minimum class count and the per-class rate. A higher count should be a lower rate. */
export function DiscountBandsEditor() {
  const [bands, setBands] = useState<DiscountBand[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saved, setSaved] = useState(false)

  useEffect(() => subscribeDiscountBands(setBands), [])

  const update = (index: number, patch: Partial<DiscountBand>) => {
    setSaved(false)
    setBands((current) => current.map((band, i) => (i === index ? { ...band, ...patch } : band)))
  }

  return (
    <div>
      <h3>Family term discount</h3>
      <p className="hint">The class total across the family picks the highest band it still reaches.</p>
      {bands.map((band, index) => (
        <div key={`${band.minClasses}-${index}`} className="family-question">
          <label className="field">
            From this many classes
            <input
              type="number"
              min={1}
              value={band.minClasses}
              onChange={(e) => update(index, { minClasses: Number(e.target.value) })}
            />
          </label>
          <label className="field">
            Rate per class ($)
            <input
              type="number"
              min={0}
              step="0.50"
              value={band.ratePerClass}
              onChange={(e) => update(index, { ratePerClass: Number(e.target.value) })}
            />
          </label>
          <button type="button" className="btn ghost" onClick={() => setBands((current) => current.filter((_, i) => i !== index))}>
            Remove
          </button>
        </div>
      ))}
      <div className="btn-row">
        <button
          type="button"
          className="btn ghost"
          onClick={() => setBands((current) => [...current, { minClasses: 1, ratePerClass: 0 }])}
        >
          Add band
        </button>
        <button
          type="button"
          className="btn primary"
          onClick={() => {
            void (async () => {
              const err = await saveDiscountBands(
                bands.filter((band) => band.minClasses > 0 && band.ratePerClass > 0),
              )
              setError(err)
              setSaved(!err)
            })()
          }}
        >
          Save bands
        </button>
      </div>
      {saved ? <p className="form-success">Bands saved.</p> : null}
      {error ? <p className="form-error">{error}</p> : null}
    </div>
  )
}

/**
 * Family term rules: profile cap, discount bands, a release, and roll call.
 *
 *   cd functions && npm test
 */

const { describe, it } = require('node:test')
const assert = require('node:assert/strict')

const {
  MAX_PROFILES,
  canAddProfile,
  rateCentsForCount,
  releaseOutcome,
  attendanceTarget,
} = require('../lib/familyPricing')
const { answersComplete } = require('../lib/healthFormSeed')

const bands = [
  { minClasses: 1, rateCents: 2500 },
  { minClasses: 12, rateCents: 2000 },
  { minClasses: 24, rateCents: 1600 },
]

describe('family profile cap', () => {
  it('allows a fifth profile and refuses a sixth', () => {
    assert.equal(canAddProfile(MAX_PROFILES - 1), true)
    assert.equal(canAddProfile(MAX_PROFILES), false)
  })
})

describe('discount bands', () => {
  it('uses the highest band the class count still qualifies for', () => {
    assert.equal(rateCentsForCount(24, bands), 1600)
    assert.equal(rateCentsForCount(12, bands), 2000)
    assert.equal(rateCentsForCount(4, bands), 2500)
  })

  it('a smaller draft is a worse per-class rate', () => {
    const full = rateCentsForCount(24, bands)
    const reduced = rateCentsForCount(10, bands)
    assert.ok(reduced > full)
  })
})

describe('releaseOutcome', () => {
  it('turns a paid term class into a credit when the cutoff is open', () => {
    assert.equal(releaseOutcome({ kind: 'term', billLocked: true, cutoffOpen: true }), 'credit')
  })

  it('removes an unpaid casual class and refuses a paid one', () => {
    assert.equal(releaseOutcome({ kind: 'casual', billLocked: false, cutoffOpen: true }), 'remove')
    assert.equal(releaseOutcome({ kind: 'casual', billLocked: true, cutoffOpen: true }), 'refuse')
  })

  it('refuses a release inside the cutoff', () => {
    assert.equal(releaseOutcome({ kind: 'term', billLocked: true, cutoffOpen: false }), 'refuse')
  })

  it('restores a credit seat instead of minting a second credit', () => {
    assert.equal(releaseOutcome({ kind: 'credit', billLocked: false, cutoffOpen: true }), 'restore')
  })
})

describe('attendanceTarget', () => {
  it('ticks the profile on the seat', () => {
    assert.deepEqual(
      attendanceTarget({ profileId: 'child-1', accountUid: 'mum', memberId: 'child-1' }),
      { accountUid: 'mum', profileId: 'child-1' },
    )
  })

  it('falls back to the login when the seat is a legacy booking', () => {
    assert.deepEqual(attendanceTarget({ memberId: 'mum' }), {
      accountUid: 'mum',
      profileId: 'mum',
    })
  })
})

describe('answersComplete', () => {
  const questions = [
    { id: 'name', type: 'text', required: true, hidden: false },
    { id: 'asthma', type: 'yesno', required: true, hidden: false },
    { id: 'goals', type: 'text', required: false, hidden: false },
  ]

  it('blocks booking until required answers are saved', () => {
    assert.equal(answersComplete(questions, { name: { text: 'Sam' } }), false)
    assert.equal(
      answersComplete(questions, { name: { text: 'Sam' }, asthma: { yes: false } }),
      true,
    )
  })
})

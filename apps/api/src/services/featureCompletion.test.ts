import assert from 'node:assert/strict'
import test from 'node:test'

process.env.DATABASE_URL ??= 'postgres://test:test@localhost:5432/test'
process.env.REDIS_URL ??= 'redis://localhost:6379'
process.env.CRM_PROVIDER ??= 'mock'

const RUPEE = '\u20B9'

test('call outcomes map onto campaign-wise interest status and default level', async () => {
  const { defaultInterestLevel, interestFromOutcome } = await import('./campaignInterest.js')
  assert.deepEqual(interestFromOutcome('Interested'), { status: 'interested', level: 'high' })
  assert.deepEqual(interestFromOutcome('Not interested'), { status: 'not_interested', level: 'low' })
  assert.deepEqual(interestFromOutcome('Callback requested'), { status: 'callback_requested', level: 'medium' })
  assert.deepEqual(interestFromOutcome('interested'), { status: 'interested', level: 'high' })
  for (const unanswered of ['no_answer', 'No answer', 'missed', 'busy', 'failed', 'no conversation']) {
    assert.deepEqual(interestFromOutcome(unanswered), { status: 'unknown', level: 'unknown' }, unanswered)
  }
  assert.deepEqual(interestFromOutcome('Spoke to parent'), { status: 'unknown', level: 'unknown' })

  assert.equal(defaultInterestLevel('interested'), 'high')
  assert.equal(defaultInterestLevel('callback_requested'), 'medium')
  assert.equal(defaultInterestLevel('not_interested'), 'low')
  assert.equal(defaultInterestLevel('unknown'), 'unknown')
})

test('formatPaise renders whole rupee amounts and omits missing values', async () => {
  const { formatPaise } = await import('./whatsappAutomation.js')
  assert.equal(formatPaise(null), null)
  assert.equal(formatPaise(undefined), null)
  assert.equal(formatPaise(Number.NaN), null)
  assert.equal(formatPaise(0), `${RUPEE}0`)
  assert.equal(formatPaise(20_000_000), `${RUPEE}2,00,000`)
  assert.equal(formatPaise(5_000_000), `${RUPEE}50,000`)
  assert.equal(formatPaise(12_345), `${RUPEE}123`)
})

test('college details message includes only factual template, course, hostel and placement data', async () => {
  const { buildCollegeDetailsMessage } = await import('./whatsappAutomation.js')
  const body = buildCollegeDetailsMessage(
    'Hi {{name}}, here are the details you asked for.',
    {
      name: 'QA Test College',
      city: 'Hyderabad',
      placements: {
        averagePackageLpa: 9.1,
        placementRate: '94%',
        recruiters: ['Acme Corp', 'Globex', 'Initech'],
        empty: '',
        missing: null,
      },
      hostelDetails: 'AC rooms with mess.',
    },
    [
      { name: 'B.Tech AI & DS', specialization: 'AI', tuitionFeePaise: 20_000_000, hostelFeePaise: 5_000_000 },
      { name: 'B.Tech CSE', specialization: null, tuitionFeePaise: null, hostelFeePaise: null },
      { name: 'BBA', specialization: null, tuitionFeePaise: 10_000_000, hostelFeePaise: null },
      { name: 'B.Sc Data Science', specialization: null, tuitionFeePaise: 8_000_000, hostelFeePaise: null },
    ],
  )

  assert.ok(body.startsWith('Hi {{name}}, here are the details you asked for.'))
  assert.ok(body.includes('QA Test College, Hyderabad'))
  assert.ok(body.includes('- B.Tech AI & DS (AI): Tuition ' + RUPEE + '2,00,000, Hostel ' + RUPEE + '50,000'))
  assert.ok(body.includes('- B.Tech CSE: fee on request'))
  assert.ok(body.includes('- BBA: Tuition ' + RUPEE + '1,00,000'))
  assert.ok(!body.includes('B.Sc Data Science'), 'only the first three courses are listed')
  assert.ok(body.includes('Hostel: AC rooms with mess.'))
  assert.ok(body.includes('Placements: average package lpa: 9.1, placement rate: 94%, recruiters: Acme Corp, Globex, Initech'))
  assert.ok(!body.includes('empty:'))
  assert.ok(!body.includes('missing:'))
})

test('college details message omits missing college sections without inventing facts', async () => {
  const { buildCollegeDetailsMessage } = await import('./whatsappAutomation.js')
  assert.equal(buildCollegeDetailsMessage('  Just the template.  ', null, []), 'Just the template.')
  const minimal = buildCollegeDetailsMessage('Hello', {
    name: 'Bare College',
    city: null,
    placements: {},
    hostelDetails: '   ',
  }, [])
  assert.equal(minimal, 'Hello\n\nBare College')
})

test('transcript analysis summary falls back to transcript content, never invents fields', async () => {
  const { deriveSummaryFromAnalysis } = await import('./recordings.js')
  const full = deriveSummaryFromAnalysis({
    summary: '  Parent asked about hostel fees.  ',
    interestLevel: 'medium',
    budgetConcern: true,
            admissionTimeline: 'next month',
    followUpRecommendation: 'Share fee structure',
    rejection: null,
  }, 'Parent: What is the hostel fee?')
  assert.deepEqual(full, {
    summary: 'Parent asked about hostel fees.',
    interestLevel: 'medium',
    budgetConcern: true,
    admissionTimeline: 'next month',
    followUpRecommendation: 'Share fee structure',
    rejectionReason: null,
  })

  const fallback = deriveSummaryFromAnalysis({
    summary: '   ',
    interestLevel: null,
    budgetConcern: null,
            admissionTimeline: null,
    followUpRecommendation: null,
    rejection: { reason: 'High fees', summary: 'Too expensive.' },
  }, '  Parent said the fees are too high.  ')
  assert.equal(fallback.summary, 'Parent said the fees are too high.')
  assert.equal(fallback.rejectionReason, 'High fees')
  assert.equal(fallback.interestLevel, null)

  const empty = deriveSummaryFromAnalysis({
    summary: '',
    interestLevel: null,
    budgetConcern: null,
            admissionTimeline: null,
    followUpRecommendation: null,
    rejection: null,
  }, '   ')
  assert.equal(empty.summary, 'No conversation content was detected.')
})

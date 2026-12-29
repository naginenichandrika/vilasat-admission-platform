import { describe, expect, it } from 'vitest'
import {
  buildReportQuery,
  bytesToBase64,
  callerIdentitySourceLabel,
  describeCallResponse,
  formatBytes,
  formatDuration,
  formatImportJobSummary,
  formatLabel,
  formatPeriod,
  formatPlacementValue,
  importFormatForFile,
  importIssues,
  interestStatusLabel,
  interestSummaryBuckets,
  notificationTone,
  paiseToRupeeInput,
  parsePlacementsText,
  parseRupeeAmountToPaise,
  readImportFile,
  reportMetricEntries,
  stringifyPlacements,
  summaryDraftFrom,
  summaryPatchFromDraft,
  validateSummaryDraft,
  type ImportJob,
  type SummaryRow,
} from '../featureCompletionModel'

describe('featureCompletionModel: import helpers', () => {
  it('detects csv/xlsx extensions and rejects legacy or unknown files', () => {
    expect(importFormatForFile('students.csv')).toBe('csv')
    expect(importFormatForFile(' STUDENTS.XLSX ')).toBe('xlsx')
    expect(importFormatForFile('students.xls')).toBeNull()
    expect(importFormatForFile('students.txt')).toBeNull()
  })

  it('reads CSV text and XLSX bytes into the API request shape', async () => {
    await expect(readImportFile({ name: 'leads.csv', text: async () => 'Full name,Phone\nAnanya,+911234567890' }))
      .resolves.toEqual({ format: 'csv', fileName: 'leads.csv', content: 'Full name,Phone\nAnanya,+911234567890' })
    await expect(readImportFile({ name: 'bad.txt', text: async () => 'x' }))
      .rejects.toThrow(/Choose a \.csv or \.xlsx file/i)
    await expect(readImportFile({ name: 'empty.csv', text: async () => '   ' }))
      .rejects.toThrow(/empty/i)
    await expect(readImportFile({ name: 'empty.xlsx', arrayBuffer: async () => new ArrayBuffer(0) }))
      .rejects.toThrow(/empty/i)

    const bytes = new Uint8Array([80, 75, 3, 4])
    expect(bytesToBase64(bytes)).toBe('UEsDBA==')
    await expect(readImportFile({ name: 'leads.xlsx', arrayBuffer: async () => bytes.buffer }))
      .resolves.toEqual({ format: 'xlsx', fileName: 'leads.xlsx', content: 'UEsDBA==' })
  })

  it('formats import job summary and extracts issues safely', () => {
    const job: ImportJob = {
      id: 'job-1',
      organizationId: 'org-1',
      fileName: 'leads.csv',
      format: 'csv',
      totalRows: 3,
      createdRows: 1,
      duplicateRows: 1,
      errorRows: 1,
      status: 'completed',
      result: { issues: [{ row: 3, field: 'Phone', message: 'Invalid phone', value: '123' }] },
      createdBy: 'user-1',
      createdAt: '2026-12-22T10:00:00.000Z',
    }
    expect(formatImportJobSummary(job)).toBe('3 rows: 1 imported, 1 duplicate, 1 error.')
    expect(importIssues(job)).toEqual([{ row: 3, field: 'Phone', message: 'Invalid phone', value: '123' }])
    expect(importIssues(null)).toEqual([])
  })
})

describe('featureCompletionModel: formatting helpers', () => {
  it('formats durations, bytes, periods and labels', () => {
    expect(formatDuration(null)).toBe('—')
    expect(formatDuration(42)).toBe('42s')
    expect(formatDuration(125)).toBe('2m 5s')
    expect(formatBytes(512)).toBe('512 B')
    expect(formatBytes(2048)).toBe('2.0 KB')
    expect(formatBytes(2 * 1024 * 1024)).toBe('2.0 MB')
    expect(formatPeriod(null, null)).toBe('—')
    expect(formatPeriod('2026-12-22T09:00:00.000Z', '2026-12-22T10:00:00.000Z')).toMatch(/–/)
    expect(formatLabel('not_interested')).toBe('not interested')
    expect(formatLabel(null)).toBe('—')
  })

  it('describes mock vs live call responses truthfully', () => {
    expect(describeCallResponse({
      attemptId: 'a1',
      providerCallId: 'p1',
      provider: 'mock',
      simulated: true,
      live: false,
      status: 'simulated',
      callerIdentity: '+911140000000',
      callerIdentitySource: 'explicit',
      message: 'Simulated.',
    })).toContain('no real call was placed')
    expect(describeCallResponse({
      attemptId: 'a2',
      providerCallId: 'p2',
      provider: 'exotel',
      simulated: false,
      live: true,
      status: 'queued',
      callerIdentity: '+911140000001',
      callerIdentitySource: 'campaign_college',
    })).toContain('live telephony')
  })

  it('labels caller identity sources', () => {
    expect(callerIdentitySourceLabel('explicit')).toBe('explicit request')
    expect(callerIdentitySourceLabel('campaign_college')).toBe('campaign college')
    expect(callerIdentitySourceLabel('student_preference')).toBe('student college preference')
    expect(callerIdentitySourceLabel(null)).toBe('not recorded')
    expect(callerIdentitySourceLabel('org_default')).toBe('org default')
  })
})

describe('featureCompletionModel: summary helpers', () => {
  const row: SummaryRow = {
    id: 's1',
    summary: 'Student is interested in CSE.',
    interestLevel: 'high',
    budgetConcern: true,
    admissionTimeline: 'June 2027',
    followUpRecommendation: 'Share fee structure',
    rejectionReason: null,
    reviewStatus: 'draft',
    reviewNote: null,
  }

  it('builds drafts and patches while preserving nullable fields', () => {
    const draft = summaryDraftFrom(row)
    expect(draft.budgetConcern).toBe('yes')
    expect(summaryPatchFromDraft(draft)).toEqual({
      summary: 'Student is interested in CSE.',
      interestLevel: 'high',
      budgetConcern: true,
      admissionTimeline: 'June 2027',
      followUpRecommendation: 'Share fee structure',
      rejectionReason: null,
      reviewStatus: 'draft',
      reviewNote: null,
    })

    expect(summaryPatchFromDraft({
      ...draft,
      interestLevel: 'unknown',
      budgetConcern: 'unknown',
      admissionTimeline: ' ',
      reviewStatus: 'reviewed',
    })).toMatchObject({ interestLevel: null, budgetConcern: null, admissionTimeline: null, reviewStatus: 'reviewed' })
  })

  it('validates empty summaries and required rejection notes', () => {
    const draft = summaryDraftFrom(row)
    expect(validateSummaryDraft(draft)).toBeNull()
    expect(validateSummaryDraft({ ...draft, summary: '  ' })).toMatch(/cannot be empty/i)
    expect(validateSummaryDraft({ ...draft, reviewStatus: 'rejected', reviewNote: '' })).toMatch(/review note/i)
    expect(validateSummaryDraft({ ...draft, reviewStatus: 'rejected', reviewNote: 'Wrong student' })).toBeNull()
  })
})

describe('featureCompletionModel: money and placements', () => {
  it('parses rupee inputs to paise and back', () => {
    expect(parseRupeeAmountToPaise('₹1,80,000 / year')).toBe(18000000)
    expect(parseRupeeAmountToPaise('80000')).toBe(8000000)
    expect(parseRupeeAmountToPaise('')).toBeUndefined()
    expect(parseRupeeAmountToPaise('abc')).toBeUndefined()
    expect(parseRupeeAmountToPaise(250)).toBe(25000)
    expect(paiseToRupeeInput(18000000)).toBe('180000')
    expect(paiseToRupeeInput(null)).toBe('')
  })

  it('parses and stringifies placements JSON objects', () => {
    expect(parsePlacementsText('')).toEqual({ ok: true, value: {} })
    expect(parsePlacementsText('{"highestPackage":"₹12 LPA"}')).toEqual({ ok: true, value: { highestPackage: '₹12 LPA' } })
    expect(parsePlacementsText('not json')).toMatchObject({ ok: false })
    expect(parsePlacementsText('[]')).toMatchObject({ ok: false })
    const tooMany = Object.fromEntries(Array.from({ length: 101 }, (_, i) => [`k${i}`, i]))
    expect(parsePlacementsText(JSON.stringify(tooMany))).toMatchObject({ ok: false })
    expect(stringifyPlacements({ placementRate: '92%' })).toContain('"placementRate": "92%"')
    expect(stringifyPlacements({})).toBe('')
    expect(formatPlacementValue(42)).toBe('42')
    expect(formatPlacementValue(null)).toBe('—')
    expect(formatPlacementValue({ a: 1 })).toBe('{"a":1}')
  })
})

describe('featureCompletionModel: campaigns, reports and notifications', () => {
  it('builds campaign interest buckets and labels', () => {
    expect(interestSummaryBuckets({
      total: 10,
      interested: 4,
      callbackRequested: 2,
      notInterested: 1,
      unknown: 3,
    }).map((bucket) => `${bucket.label}:${bucket.value}`)).toEqual([
      'Total:10', 'Interested:4', 'Callback requested:2', 'Not interested:1', 'Unknown:3',
    ])
    expect(interestStatusLabel('callback_requested')).toBe('Callback requested')
    expect(interestStatusLabel('other')).toBe('other')
    expect(interestStatusLabel(null)).toBe('—')
  })

  it('formats report metrics and builds query strings', () => {
    expect(reportMetricEntries(null)).toEqual([])
    expect(reportMetricEntries({
      totalCalls: 1200,
      connected: 50,
      ignored: null,
      breakdown: { a: 1 },
      period: 'daily',
    })).toEqual([
      { key: 'totalCalls', label: 'Total Calls', value: '1,200' },
      { key: 'connected', label: 'Connected', value: '50' },
      { key: 'period', label: 'Period', value: 'daily' },
    ])
    expect(buildReportQuery({})).toBe('')
    expect(buildReportQuery({ from: '2026-12-01', to: '2026-12-22', limit: 10, offset: 0 }))
      .toBe('?from=2026-12-01&to=2026-12-22&limit=10&offset=0')
  })

  it('tone-maps notification types', () => {
    expect(notificationTone('reassignment')).toBe('badge-blue')
    expect(notificationTone('report')).toBe('badge-green')
    expect(notificationTone('alert')).toBe('badge-red')
    expect(notificationTone('other')).toBe('badge-gold')
    expect(notificationTone(null)).toBe('badge-gray')
  })
})

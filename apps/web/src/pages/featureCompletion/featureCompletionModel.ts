// Shared API models, pure helpers and validation for the feature-completion
// web modules (imports, reassignments, recordings, calls, CRM sync, WhatsApp
// templates, campaign interest, reports and notifications).

export type ImportFormat = 'csv' | 'xlsx'

export interface ImportIssue {
  row: number
  field?: string
  message: string
  value?: string
}

export interface ImportJob {
  id: string
  organizationId: string
  fileName: string | null
  format: ImportFormat
  totalRows: number
  createdRows: number
  duplicateRows: number
  errorRows: number
  status: string
  result?: { issues?: ImportIssue[]; createdIds?: string[] } | null
  createdBy: string | null
  createdAt: string
}

export interface ImportResponse {
  job: ImportJob
  message: string
}

export type ReassignmentStatus = 'pending' | 'applied' | 'rejected' | 'cancelled'

export interface ReassignmentRequestRow {
  id: string
  organizationId: string
  studentId: string
  studentName?: string | null
  fromCounsellorId: string | null
  fromCounsellorName: string | null
  toCounsellorId: string
  toCounsellorName: string | null
  status: ReassignmentStatus
  triggerReason: string
  selectionReason: string | null
  followUpCount: number
  requestedBy: string | null
  decidedBy: string | null
  decidedAt: string | null
  decisionNote: string | null
  appliedAt: string | null
  createdAt: string
  updatedAt: string
}

export type RecordingStatus = 'pending' | 'available' | 'failed' | 'deleted'

export interface RecordingRow {
  id: string
  callAttemptId?: string | null
  provider?: string
  storageProvider?: string
  url: string | null
  mimeType: string | null
  sizeBytes: number | null
  durationSeconds: number | null
  status: RecordingStatus
  source?: string
  transcriptId?: string | null
  createdAt?: string
}

export interface TranscriptRow {
  id: string
  callAttemptId?: string | null
  recordingId?: string | null
  language?: string | null
  provider?: string | null
  status: string
  transcript: string | null
  error?: string | null
  createdAt?: string
}

export type SummaryReviewStatus = 'draft' | 'reviewed' | 'rejected'
export type InterestLevel = 'low' | 'medium' | 'high'

export interface SummaryRow {
  id: string
  summary: string
  interestLevel: string | null
  budgetConcern?: boolean | null
  admissionTimeline?: string | null
  followUpRecommendation?: string | null
  rejectionReason: string | null
  source?: string
  reviewStatus?: SummaryReviewStatus
  reviewNote?: string | null
  editCount?: number
  model?: string | null
  createdAt?: string
  updatedAt?: string
}

export interface SummaryDraft {
  summary: string
  interestLevel: string
  budgetConcern: 'unknown' | 'yes' | 'no'
  admissionTimeline: string
  followUpRecommendation: string
  rejectionReason: string
  reviewStatus: SummaryReviewStatus
  reviewNote: string
}

export interface SummaryPatch {
  summary?: string
  interestLevel?: InterestLevel | null
  budgetConcern?: boolean | null
  admissionTimeline?: string | null
  followUpRecommendation?: string | null
  rejectionReason?: string | null
  reviewStatus?: SummaryReviewStatus
  reviewNote?: string | null
}

export interface CallHistoryRow {
  id: string
  providerCallId: string | null
  studentId: string | null
  studentName: string | null
  phone: string | null
  counsellorId: string | null
  counsellorName: string | null
  campaignId: string | null
  campaignName: string | null
  outcome: string | null
  durationSeconds: number | null
  language?: string | null
  provider?: string | null
  direction?: string | null
  callerIdentity: string | null
  startedAt: string | null
  endedAt: string | null
  createdAt?: string | null
  recordingId: string | null
  recordingUrl: string | null
  recordingStatus: string | null
  transcriptId: string | null
  transcriptStatus: string | null
}

export interface InitiateCallResponse {
  simulated?: boolean
  live: boolean
  providerCallId: string
  attemptId: string
  callId: string
  callerIdentity: string
  callerIdentitySource?: string
  campaignId: string | null
  status?: string
  message?: string
}

export interface CrmSyncJob {
  id: string
  organizationId: string
  integrationId: string
  studentId: string
  studentName?: string | null
  status: 'pending' | 'processing' | 'success' | 'failed'
  attempts: number
  nextAttemptAt: string
  lastError: string | null
  externalRecordId: string | null
  response: Record<string, unknown> | null
  createdAt: string
  updatedAt: string
}

export interface CrmSyncResponse {
  queued: number
  integrationId: string
  adapter: string
  live: boolean
  processed: number | null
  note: string
}

export interface WhatsAppTemplateRow {
  id: string
  name: string
  language: string
  category: 'marketing' | 'utility' | 'authentication'
  providerTemplateName: string | null
  body: string
  mediaUrl: string | null
  variables: string[]
  status: 'draft' | 'approved' | 'rejected'
  createdBy?: string | null
  createdAt?: string
  updatedAt?: string
}

export type CampaignInterestStatus = 'unknown' | 'interested' | 'not_interested' | 'callback_requested'
export type CampaignInterestLevel = 'unknown' | 'low' | 'medium' | 'high'

export interface CampaignStudentRow {
  id: string
  fullName: string
  phone: string
  city: string | null
  status: string | null
  assignedCounselorId: string | null
  counsellorName: string | null
  addedAt: string
  interestStatus: CampaignInterestStatus
  interestLevel: CampaignInterestLevel
  interestNotes: string | null
  interestUpdatedAt: string | null
  interestUpdatedBy: string | null
}

export interface CampaignInterestSummary {
  campaignId?: string
  total: number
  interested: number
  notInterested: number
  callbackRequested: number
  unknown: number
  byStatus: Record<CampaignInterestStatus, number>
  byLevel: Record<CampaignInterestLevel, number>
}

export interface DailyReport {
  id: string
  reportDate: string
  metrics: Record<string, unknown>
  generatedAt: string
}

export interface HourlyReport {
  id: string
  periodStart: string
  periodEnd: string
  metrics: Record<string, number>
  generatedAt?: string
}

export interface ReasonReportRow {
  reason: string
  count: number
  confirmed: number
  suggested: number
  share: number
}

export interface ReasonsReport {
  from: string
  to: string
  total: number
  confirmed: number
  suggested: number
  reasons: ReasonReportRow[]
}

export interface NotificationRow {
  id: string
  type: string
  title: string
  body: string
  data?: Record<string, unknown> | null
  readAt: string | null
  createdAt: string
}

export interface AutomationSettingsFields {
  autoReassignmentMode: 'off' | 'approval_required' | 'automatic'
  autoReassignmentAfterFollowups: number
  interestedWhatsappEnabled: boolean
  interestedWhatsappTemplateId: string | null
  dailyReportEnabled: boolean
  interestedWhatsappTemplateName?: string | null
}

// ---------- Import helpers ----------

export function importFormatForFile(fileName: string): ImportFormat | null {
  const lower = fileName.trim().toLowerCase()
  if (lower.endsWith('.csv')) return 'csv'
  if (lower.endsWith('.xlsx')) return 'xlsx'
  return null
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunk = 0x8000
  for (let index = 0; index < bytes.length; index += chunk) {
    binary += String.fromCharCode(...bytes.subarray(index, index + chunk))
  }
  return btoa(binary)
}

/**
 * Reads a user-selected CSV/XLSX file into the API request shape.
 * CSV is sent as UTF-8 text; XLSX bytes are base64 encoded.
 */
export async function readImportFile(file: {
  name: string
  text?: () => Promise<string>
  arrayBuffer?: () => Promise<ArrayBuffer>
}): Promise<{ format: ImportFormat; fileName: string; content: string }> {
  const fileName = file.name?.trim() || 'students'
  const format = importFormatForFile(fileName)
  if (!format) {
    throw new Error('Choose a .csv or .xlsx file. Legacy .xls files are not supported.')
  }
  if (format === 'csv') {
    if (typeof file.text !== 'function') throw new Error('This browser cannot read CSV files.')
    const content = await file.text()
    if (!content.trim()) throw new Error('The selected CSV file is empty.')
    return { format, fileName, content }
  }
  if (typeof file.arrayBuffer !== 'function') throw new Error('This browser cannot read XLSX files.')
  const buffer = await file.arrayBuffer()
  if (!buffer || buffer.byteLength === 0) throw new Error('The selected XLSX file is empty.')
  return { format, fileName, content: bytesToBase64(new Uint8Array(buffer)) }
}

export function formatImportJobSummary(job: ImportJob): string {
  const parts = [
    `${job.createdRows} imported`,
    `${job.duplicateRows} duplicate${job.duplicateRows === 1 ? '' : 's'}`,
    `${job.errorRows} error${job.errorRows === 1 ? '' : 's'}`,
  ]
  return `${job.totalRows} row${job.totalRows === 1 ? '' : 's'}: ${parts.join(', ')}.`
}

export function importIssues(job: ImportJob | null | undefined): ImportIssue[] {
  const issues = job?.result?.issues
  return Array.isArray(issues) ? issues : []
}

// ---------- Formatting helpers ----------

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds)) return '—'
  const total = Math.max(0, Math.round(seconds))
  const minutes = Math.floor(total / 60)
  const rest = total % 60
  if (minutes === 0) return `${rest}s`
  return `${minutes}m ${rest}s`
}

export function formatBytes(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

export function formatPeriod(start: string | null | undefined, end: string | null | undefined): string {
  if (!start || !end) return '—'
  const startDate = new Date(start)
  const endDate = new Date(end)
  if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) return `${start} – ${end}`
  const sameDay = startDate.toDateString() === endDate.toDateString()
  const time = (value: Date) => value.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })
  const date = startDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })
  return sameDay ? `${date}, ${time(startDate)}–${time(endDate)}` : `${date} ${time(startDate)} – ${endDate.toLocaleDateString('en-IN', { day: '2-digit', month: 'short' })} ${time(endDate)}`
}

export function formatLabel(value: string | null | undefined): string {
  if (!value) return '—'
  return value.replaceAll('_', ' ')
}

export function describeCallResponse(result: InitiateCallResponse): string {
  if (result.simulated || !result.live) {
    return `Mock telephony: no real call was placed. Simulated attempt recorded (caller ID ${result.callerIdentity}). ${result.message ?? ''}`.trim()
  }
  return `Call initiated through live telephony (caller ID ${result.callerIdentity}, status ${result.status ?? 'queued'}).`
}

export function callerIdentitySourceLabel(source: string | null | undefined): string {
  if (!source) return 'not recorded'
  if (source === 'explicit') return 'explicit request'
  if (source === 'campaign_college') return 'campaign college'
  if (source === 'student_preference') return 'student college preference'
  return formatLabel(source)
}

// ---------- Summary editing helpers ----------

export function summaryDraftFrom(summary: SummaryRow): SummaryDraft {
  return {
    summary: summary.summary ?? '',
    interestLevel: summary.interestLevel ?? '',
    budgetConcern: summary.budgetConcern === true ? 'yes' : summary.budgetConcern === false ? 'no' : 'unknown',
    admissionTimeline: summary.admissionTimeline ?? '',
    followUpRecommendation: summary.followUpRecommendation ?? '',
    rejectionReason: summary.rejectionReason ?? '',
    reviewStatus: summary.reviewStatus ?? 'draft',
    reviewNote: summary.reviewNote ?? '',
  }
}

export function summaryPatchFromDraft(draft: SummaryDraft): SummaryPatch {
  const patch: SummaryPatch = {}
  const summary = draft.summary.trim()
  if (summary) patch.summary = summary
  patch.interestLevel = draft.interestLevel === 'low' || draft.interestLevel === 'medium' || draft.interestLevel === 'high'
    ? draft.interestLevel
    : null
  patch.budgetConcern = draft.budgetConcern === 'yes' ? true : draft.budgetConcern === 'no' ? false : null
  patch.admissionTimeline = draft.admissionTimeline.trim() || null
  patch.followUpRecommendation = draft.followUpRecommendation.trim() || null
  patch.rejectionReason = draft.rejectionReason.trim() || null
  patch.reviewStatus = draft.reviewStatus
  patch.reviewNote = draft.reviewNote.trim() || null
  return patch
}

export function validateSummaryDraft(draft: SummaryDraft): string | null {
  if (!draft.summary.trim()) return 'Summary text cannot be empty.'
  if (draft.summary.trim().length > 4000) return 'Summary text must be 4000 characters or fewer.'
  if (draft.reviewStatus === 'rejected' && !draft.reviewNote.trim()) {
    return 'Add a review note explaining why the summary is rejected.'
  }
  return null
}

// ---------- Money / placements helpers ----------

export function parseRupeeAmountToPaise(value: string | number | null | undefined): number | undefined {
  if (value === null || value === undefined) return undefined
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? Math.round(value * 100) : undefined
  }
  const cleaned = value.replace(/,/g, '').replace(/[^\d.]/g, '')
  if (!cleaned) return undefined
  const parsed = Number(cleaned)
  if (!Number.isFinite(parsed) || parsed < 0) return undefined
  return Math.round(parsed * 100)
}

export function paiseToRupeeInput(paise: number | null | undefined): string {
  if (paise === null || paise === undefined || !Number.isFinite(paise)) return ''
  return String(Math.round(paise) / 100)
}

export function parsePlacementsText(text: string): { ok: true; value: Record<string, unknown> } | { ok: false; error: string } {
  const trimmed = text.trim()
  if (!trimmed) return { ok: true, value: {} }
  let parsed: unknown
  try {
    parsed = JSON.parse(trimmed)
  } catch {
    return { ok: false, error: 'Placements must be a valid JSON object, e.g. {"highestPackage":"₹12 LPA"}.' }
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Placements must be a JSON object of key/value facts.' }
  }
  if (Object.keys(parsed as Record<string, unknown>).length > 100) {
    return { ok: false, error: 'Placements can contain at most 100 fields.' }
  }
  return { ok: true, value: parsed as Record<string, unknown> }
}

export function stringifyPlacements(value: Record<string, unknown> | null | undefined): string {
  if (!value || Object.keys(value).length === 0) return ''
  return JSON.stringify(value, null, 2)
}

export function formatPlacementValue(value: unknown): string {
  if (value === null || value === undefined) return '—'
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// ---------- Campaign interest helpers ----------

export const CAMPAIGN_INTEREST_STATUSES: Array<{ value: CampaignInterestStatus; label: string }> = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'interested', label: 'Interested' },
  { value: 'callback_requested', label: 'Callback requested' },
  { value: 'not_interested', label: 'Not interested' },
]

export const CAMPAIGN_INTEREST_LEVELS: Array<{ value: CampaignInterestLevel; label: string }> = [
  { value: 'unknown', label: 'Unknown' },
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
]

export function interestStatusLabel(status: string | null | undefined): string {
  return CAMPAIGN_INTEREST_STATUSES.find((item) => item.value === status)?.label ?? formatLabel(status)
}

export function interestSummaryBuckets(summary: CampaignInterestSummary): Array<{ label: string; value: number; tone: string }> {
  return [
    { label: 'Total', value: summary.total, tone: 'badge-blue' },
    { label: 'Interested', value: summary.interested, tone: 'badge-green' },
    { label: 'Callback requested', value: summary.callbackRequested, tone: 'badge-gold' },
    { label: 'Not interested', value: summary.notInterested, tone: 'badge-red' },
    { label: 'Unknown', value: summary.unknown, tone: 'badge-gray' },
  ]
}

// ---------- Reports helpers ----------

export function reportMetricEntries(metrics: Record<string, unknown> | null | undefined): Array<{ key: string; label: string; value: string }> {
  if (!metrics) return []
  return Object.entries(metrics)
    .filter(([, value]) => value !== null && value !== undefined && typeof value !== 'object')
    .map(([key, value]) => ({
      key,
      label: key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase()).replaceAll('_', ' '),
      value: typeof value === 'number' ? value.toLocaleString('en-IN') : String(value),
    }))
}

export function buildReportQuery(params: { from?: string; to?: string; limit?: number; offset?: number }): string {
  const query = new URLSearchParams()
  if (params.from) query.set('from', params.from)
  if (params.to) query.set('to', params.to)
  if (params.limit !== undefined) query.set('limit', String(params.limit))
  if (params.offset !== undefined) query.set('offset', String(params.offset))
  const text = query.toString()
  return text ? `?${text}` : ''
}

export function notificationTone(type: string | null | undefined): string {
  if (!type) return 'badge-gray'
  if (type === 'reassignment' || type === 'assignment') return 'badge-blue'
  if (type === 'report' || type === 'daily_report') return 'badge-green'
  if (type === 'alert' || type === 'error') return 'badge-red'
  return 'badge-gold'
}

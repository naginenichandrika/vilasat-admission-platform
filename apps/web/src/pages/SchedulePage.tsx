import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CalendarClock, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  Badge, EmptyPanel, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDate, isoDateToday,
} from './common'
import {
  localAddScheduleException,
  localDeleteTeamSchedule,
  localGetAccessState,
  localGetScheduleSettings,
  localListScheduleExceptions,
  localListTeamSchedules,
  localSaveScheduleSettings,
  localSaveTeamSchedule,
} from './scheduleLocalStore'

interface OrganizationSettings {
  organizationId: string
  timezone: string
  workingDays: number[]
  workdayStart: string
  workdayEnd: string
  breakStart: string | null
  breakEnd: string | null
  outsideHoursPolicy: 'full_access' | 'read_only' | 'restricted'
  reportIntervalMinutes: number
  autoAssignmentMode: 'manual' | 'automatic'
  maxCallAttempts: number
  retryIntervalsMinutes: number[]
  callingWindowStart: string
  callingWindowEnd: string
  leaderboardVisibility: 'admins' | 'all'
  scoringWeights: Record<string, number>
  interestedWhatsappEnabled?: boolean
  interestedWhatsappTemplateId?: string | null
  interestedWhatsappTemplateName?: string | null
  autoReassignmentMode?: 'off' | 'approval_required' | 'automatic'
  autoReassignmentAfterFollowups?: number
  dailyReportEnabled?: boolean
}

interface TeamSchedule {
  userId: string
  fullName: string
  email: string
  role: string
  active: boolean
  scheduleId: string | null
  timezone: string | null
  workingDays: number[] | null
  startTime: string | null
  endTime: string | null
  breakStart: string | null
  breakEnd: string | null
  effectiveFrom: string | null
  effectiveTo: string | null
}

interface ScheduleException {
  id: string
  exceptionDate: string
  kind: string
  startTime: string | null
  endTime: string | null
  note: string | null
}

interface AccessState {
  allowed: boolean
  reason: string
  policy: string
  localTime: string | null
  schedule?: { source?: string; startTime?: string; endTime?: string } | null
}

const DAYS = [
  { value: 1, label: 'Mon' }, { value: 2, label: 'Tue' }, { value: 3, label: 'Wed' },
  { value: 4, label: 'Thu' }, { value: 5, label: 'Fri' }, { value: 6, label: 'Sat' }, { value: 7, label: 'Sun' },
]

function hhmm(value: string | null | undefined): string {
  return (value ?? '').slice(0, 5)
}

function hasCustomSchedule(member: TeamSchedule): boolean {
  return Boolean(member.scheduleId || member.startTime)
}

function formatWorkingDays(days: number[] | null | undefined): string {
  if (!days || days.length === 0) return 'Organization default'
  const labelMap = new Map(DAYS.map((day) => [day.value, day.label]))
  const formatted = [...days]
    .sort((a, b) => a - b)
    .map((day) => labelMap.get(day))
    .filter((label): label is string => Boolean(label))
  return formatted.length > 0 ? formatted.join(', ') : 'Organization default'
}

function formatEffectiveDates(effectiveFrom: string | null, effectiveTo: string | null): string {
  if (effectiveFrom && effectiveTo) {
    return `${formatDate(effectiveFrom)} – ${formatDate(effectiveTo)}`
  }
  if (effectiveFrom) return `From ${formatDate(effectiveFrom)}`
  if (effectiveTo) return `Until ${formatDate(effectiveTo)}`
  return '—'
}

function parseTimeMinutes(value: string): number | null {
  const trimmed = value.trim()
  const match = /^(\d{2}):(\d{2})$/.exec(trimmed)
  if (!match) return null
  const hours = Number(match[1])
  const minutes = Number(match[2])
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null
  return hours * 60 + minutes
}

function isValidTimezone(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  try {
    new Intl.DateTimeFormat(undefined, { timeZone: trimmed })
    return true
  } catch {
    return false
  }
}

type FieldErrors = Record<string, string>

function validateTimezoneField(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return 'Timezone is required.'
  return isValidTimezone(trimmed) ? null : 'Enter a valid IANA timezone (e.g. Asia/Kolkata).'
}

function validateTimeRange(
  errors: FieldErrors,
  startKey: string,
  endKey: string,
  startVal: string,
  endVal: string,
  label: string,
): { startMin: number | null; endMin: number | null } {
  const startMin = parseTimeMinutes(startVal)
  const endMin = parseTimeMinutes(endVal)
  if (!startVal.trim()) {
    errors[startKey] = `${label} start time is required.`
  } else if (startMin === null) {
    errors[startKey] = `Enter a valid ${label.toLowerCase()} start time.`
  }
  if (!endVal.trim()) {
    errors[endKey] = `${label} end time is required.`
  } else if (endMin === null) {
    errors[endKey] = `Enter a valid ${label.toLowerCase()} end time.`
  }
  if (startMin !== null && endMin !== null && endMin <= startMin) {
    errors[endKey] = `${label} end time must be later than start time.`
  }
  return { startMin, endMin }
}

function validateBreakWindow(
  errors: FieldErrors,
  breakStart: string,
  breakEnd: string,
  workStartMin: number | null,
  workEndMin: number | null,
  scopeLabel: string,
): void {
  const hasStart = Boolean(breakStart.trim())
  const hasEnd = Boolean(breakEnd.trim())
  if (!hasStart && !hasEnd) return
  if (hasStart && !hasEnd) {
    errors.breakEnd = 'Break end time is required when break start is set.'
    return
  }
  if (!hasStart && hasEnd) {
    errors.breakStart = 'Break start time is required when break end is set.'
    return
  }
  const bStart = parseTimeMinutes(breakStart)
  const bEnd = parseTimeMinutes(breakEnd)
  if (bStart === null) errors.breakStart = 'Enter a valid break start time.'
  if (bEnd === null) errors.breakEnd = 'Enter a valid break end time.'
  if (bStart === null || bEnd === null) return

  if (bEnd <= bStart) {
    errors.breakEnd = 'Break end must be later than break start.'
    return
  }
  if (workStartMin !== null && workEndMin !== null && workEndMin > workStartMin) {
    if (bStart < workStartMin) {
      errors.breakStart = `Break start must be within ${scopeLabel}.`
    }
    if (bEnd > workEndMin) {
      errors.breakEnd = `Break end must be within ${scopeLabel}.`
    }
  }
}

function validateOrganizationSettingsForm(input: {
  timezone: string
  days: number[]
  workdayStart: string
  workdayEnd: string
  breakStart: string
  breakEnd: string
  reportInterval: string
  maxAttempts: string
  intervals: string
  windowStart: string
  windowEnd: string
  weights: Record<string, string>
}): { errors: FieldErrors; parsedIntervals: number[]; parsedWeights: Record<string, number> } {
  const errors: FieldErrors = {}

  const tzErr = validateTimezoneField(input.timezone)
  if (tzErr) errors.timezone = tzErr

  const workday = validateTimeRange(errors, 'workdayStart', 'workdayEnd', input.workdayStart, input.workdayEnd, 'Workday')
  validateTimeRange(errors, 'windowStart', 'windowEnd', input.windowStart, input.windowEnd, 'Calling window')
  validateBreakWindow(errors, input.breakStart, input.breakEnd, workday.startMin, workday.endMin, 'workday hours')

  if (input.days.length === 0) {
    errors.days = 'Select at least one working day.'
  }

  const reportTrim = input.reportInterval.trim()
  const reportNum = Number(reportTrim)
  if (!reportTrim || !Number.isFinite(reportNum) || reportNum < 0) {
    errors.reportInterval = 'Enter a valid non-negative report interval.'
  } else if (reportNum < 15 || reportNum > 1440) {
    errors.reportInterval = 'Report interval must be between 15 and 1440 minutes.'
  }

  const attemptsTrim = input.maxAttempts.trim()
  const attemptsNum = Number(attemptsTrim)
  if (!attemptsTrim || !Number.isFinite(attemptsNum) || attemptsNum < 0 || !Number.isInteger(attemptsNum)) {
    errors.maxAttempts = 'Enter a valid non-negative whole number for call attempts.'
  } else if (attemptsNum < 1 || attemptsNum > 10) {
    errors.maxAttempts = 'Maximum call attempts must be between 1 and 10.'
  }

  const intervalTokens = input.intervals.split(',').map((token) => token.trim()).filter(Boolean)
  const parsedIntervals: number[] = []
  if (intervalTokens.length === 0) {
    errors.intervals = 'Enter at least one positive retry interval in minutes.'
  } else {
    for (const token of intervalTokens) {
      const value = Number(token)
      if (!Number.isFinite(value) || value <= 0) {
        errors.intervals = 'Retry intervals must be positive numbers (e.g. 30, 120, 1440).'
        break
      }
      parsedIntervals.push(value)
    }
  }

  const parsedWeights: Record<string, number> = {}
  for (const [key, rawValue] of Object.entries(input.weights)) {
    const trimmed = rawValue.trim()
    const num = Number(trimmed)
    if (!trimmed || !Number.isFinite(num) || num < 0) {
      errors[`weight_${key}`] = 'Weight must be a non-negative number (0 or greater).'
    } else {
      parsedWeights[key] = num
    }
  }

  return { errors, parsedIntervals, parsedWeights }
}

function validateTeamScheduleForm(input: {
  timezone: string
  days: number[]
  startTime: string
  endTime: string
  breakStart: string
  breakEnd: string
}): FieldErrors {
  const errors: FieldErrors = {}

  const tzErr = validateTimezoneField(input.timezone)
  if (tzErr) errors.timezone = tzErr

  const work = validateTimeRange(errors, 'startTime', 'endTime', input.startTime, input.endTime, 'Working')
  if (input.days.length === 0) {
    errors.days = 'Select at least one working day.'
  }
  validateBreakWindow(errors, input.breakStart, input.breakEnd, work.startMin, work.endMin, 'working hours')

  return errors
}

function validateExceptionForm(input: {
  date: string
  kind: string
  startTime: string
  endTime: string
}): FieldErrors {
  const errors: FieldErrors = {}
  if (!input.date.trim()) {
    errors.date = 'Date is required.'
  }
  if (input.kind === 'custom_hours') {
    validateTimeRange(errors, 'startTime', 'endTime', input.startTime, input.endTime, 'Custom hours')
  }
  return errors
}

export function SchedulePage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [settings, setSettings] = useState<OrganizationSettings | null>(null)
  const [team, setTeam] = useState<TeamSchedule[]>([])
  const [access, setAccess] = useState<AccessState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState<TeamSchedule | null>(null)
  const [adding, setAdding] = useState(false)
  const [confirmAction, setConfirmAction] = useState<{ kind: 'delete' | 'revert'; member: TeamSchedule } | null>(null)
  const [confirmBusy, setConfirmBusy] = useState(false)
  const [confirmError, setConfirmError] = useState<string | null>(null)
  const [exceptionsFor, setExceptionsFor] = useState<TeamSchedule | null>(null)

  const load = useCallback(async (): Promise<boolean> => {
    setLoading(true)
    setError(null)
    try {
      if (!apiMode) {
        setSettings(localGetScheduleSettings())
        setTeam(canManage ? localListTeamSchedules() : [])
        setAccess(localGetAccessState())
        return true
      }
      const [settingsResult, teamResult, accessResult] = await Promise.all([
        apiRequest<{ settings: OrganizationSettings | null }>('/v1/settings'),
        canManage ? apiRequest<{ schedules: TeamSchedule[] }>('/v1/team/schedules') : Promise.resolve({ schedules: [] }),
        apiRequest<AccessState>('/v1/me/access').catch(() => null),
      ])
      setSettings(settingsResult.settings)
      setTeam(teamResult.schedules)
      setAccess(accessResult)
      return true
    } catch (loadError) {
      setError(errorMessage(loadError))
      return false
    } finally {
      setLoading(false)
    }
  }, [apiMode, canManage])

  useEffect(() => { void load() }, [load])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => {
      setMessage((current) => (current === value ? null : current))
    }, 6000)
  }, [])

  async function saveSettings(next: Partial<OrganizationSettings>) {
    try {
      if (!apiMode) {
        localSaveScheduleSettings(next)
        const ok = await load()
        if (ok) toast('Organization settings saved to local demo storage.')
        return
      }
      await apiRequest('/v1/settings', { method: 'PATCH', body: JSON.stringify(next) })
      const ok = await load()
      if (ok) toast('Organization settings saved. Changes apply to API checks immediately.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  async function executeConfirmAction() {
    if (!confirmAction) return
    if (apiMode) {
      setConfirmError('Deleting or reverting a team schedule override is not supported by the existing backend API.')
      return
    }
    setConfirmBusy(true)
    setConfirmError(null)
    try {
      localDeleteTeamSchedule(confirmAction.member.userId)
      const ok = await load()
      if (ok) {
        const name = confirmAction.member.fullName
        const actionKind = confirmAction.kind
        setConfirmAction(null)
        toast(
          actionKind === 'delete'
            ? `Deleted team schedule for ${name}. Counsellor profile preserved.`
            : `Reverted ${name} to organization default schedule.`,
        )
      }
    } catch (actionError) {
      setConfirmError(errorMessage(actionError))
    } finally {
      setConfirmBusy(false)
    }
  }

  const eligibleCounsellors = team.filter((member) => member.active && !hasCustomSchedule(member))

  return (
    <>
      <PageHeader
        eyebrow="Access control"
        title="Working hours & assignment"
        description="Counsellor access is enforced by the API on every request, not just hidden in the interface. Admins are exempt. Configure the schedule, outside-hours policy, retry limits and automatic assignment here."
        actions={<button type="button" className="button button-secondary" onClick={() => void load()}><RefreshCw size={15} />Refresh</button>}
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {loading && <Loading label="Loading schedules…" />}

      {access && (
        <Notice kind={access.allowed ? 'success' : 'warning'}>
          Your current access: {access.allowed ? 'allowed' : `blocked (${(access.reason ?? 'restricted').replaceAll('_', ' ')})`}
          {access.localTime ? ` · local time ${access.localTime}` : ''} · policy {(access.policy ?? 'standard').replaceAll('_', ' ')}
          {access.schedule?.startTime ? ` · ${hhmm(access.schedule.startTime)}–${hhmm(access.schedule.endTime)}` : ''}
        </Notice>
      )}

      {!loading && !error && !settings && canManage && (
        <section className="panel">
          <EmptyPanel
            title="Organization settings unavailable"
            detail="Working hours defaults could not be loaded for this workspace. Try refreshing to reload settings."
            action={<button type="button" className="button button-secondary button-small" onClick={() => void load()}>Try again</button>}
          />
        </section>
      )}

      {settings && canManage && (
        <section className="panel">
          <div className="section-head"><h2><CalendarClock size={18} /> Organization defaults</h2></div>
          <SettingsForm apiMode={apiMode} settings={settings} onSave={saveSettings} />
        </section>
      )}

      {canManage && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="section-head">
            <div>
              <h2>Team schedules</h2>
              <span className="muted">{team.length} counsellors</span>
            </div>
            <button
              type="button"
              className="button button-primary button-small"
              onClick={() => setAdding(true)}
            >
              <Plus size={14} /> Add team schedule
            </button>
          </div>
          {apiMode && team.some(hasCustomSchedule) && (
            <Notice kind="info">
              Deleting or reverting a team schedule override requires Demo Mode because the backend API supports creating/updating schedules (`PUT /v1/team/:userId/schedule`) without a delete endpoint.
            </Notice>
          )}
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Counsellor</th>
                  <th>Schedule &amp; breaks</th>
                  <th>Working days</th>
                  <th>Effective dates</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {team.map((member) => {
                  const hasOverride = hasCustomSchedule(member)
                  const breakText = member.breakStart && member.breakEnd
                    ? `Break ${hhmm(member.breakStart)}–${hhmm(member.breakEnd)}`
                    : null
                  const subParts = [breakText, member.timezone ? `TZ ${member.timezone}` : null].filter(Boolean)
                  return (
                    <tr key={member.userId}>
                      <td>
                        <div style={{ display: 'grid', gap: 4 }}>
                          <strong>{member.fullName}</strong>
                          <span className="lead-phone" style={{ display: 'block', marginTop: 0 }}>{member.email}</span>
                        </div>
                      </td>
                      <td>
                        <div>{member.startTime ? `${hhmm(member.startTime)}–${hhmm(member.endTime)}` : 'Organization default'}</div>
                        {subParts.length > 0 && (
                          <span className="lead-phone" style={{ display: 'block', marginTop: 4 }}>
                            {subParts.join(' · ')}
                          </span>
                        )}
                      </td>
                      <td>{formatWorkingDays(member.workingDays)}</td>
                      <td>{formatEffectiveDates(member.effectiveFrom, member.effectiveTo)}</td>
                      <td><Badge value={member.active ? 'active' : 'archived'} /></td>
                      <td>
                        <div className="toolbar-group">
                          <button type="button" className="button button-secondary button-small" onClick={() => setEditing(member)}>Edit</button>
                          <button type="button" className="button button-secondary button-small" onClick={() => setExceptionsFor(member)}>Exceptions</button>
                          {hasOverride && (
                            <>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={apiMode}
                                title={apiMode ? 'Not supported by the current backend API' : `Revert ${member.fullName} to organization default`}
                                onClick={() => {
                                  setConfirmError(null)
                                  setConfirmAction({ kind: 'revert', member })
                                }}
                              >
                                <RotateCcw size={13} /> Revert to default
                              </button>
                              <button
                                type="button"
                                className="button button-secondary button-small"
                                disabled={apiMode}
                                title={apiMode ? 'Not supported by the current backend API' : `Delete schedule for ${member.fullName}`}
                                onClick={() => {
                                  setConfirmError(null)
                                  setConfirmAction({ kind: 'delete', member })
                                }}
                              >
                                <Trash2 size={13} /> Delete
                              </button>
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {team.length === 0 && !loading && (
              <div style={{ padding: 16 }}>
                <EmptyPanel
                  title="No counsellor accounts yet"
                  detail="No counsellor accounts in this organization yet. Add counsellors in Team to configure individual schedules."
                />
              </div>
            )}
          </div>
        </section>
      )}

      {adding && (
        <ScheduleForm
          apiMode={apiMode}
          mode="add"
          eligibleCounsellors={eligibleCounsellors}
          allTeam={team}
          onClose={() => setAdding(false)}
          onSaved={() => {
            setAdding(false)
            void (async () => {
              const ok = await load()
              if (ok) toast('Team schedule added.')
            })()
          }}
          onError={setError}
        />
      )}
      {editing && (
        <ScheduleForm
          apiMode={apiMode}
          mode="edit"
          member={editing}
          allTeam={team}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void (async () => {
              const ok = await load()
              if (ok) toast('Counsellor schedule saved.')
            })()
          }}
          onError={setError}
        />
      )}
      {confirmAction && (
        <DialogShell
          title={
            confirmAction.kind === 'delete'
              ? `Delete schedule · ${confirmAction.member.fullName}`
              : `Revert to default · ${confirmAction.member.fullName}`
          }
          onClose={() => { if (!confirmBusy) setConfirmAction(null) }}
        >
          {confirmError && <ErrorNotice message={confirmError} />}
          <p style={{ marginTop: 0, lineHeight: 1.5 }}>
            {confirmAction.kind === 'delete'
              ? `Delete the custom team schedule for ${confirmAction.member.fullName}? Their schedule override will be removed without deleting their counsellor account or profile.`
              : `Revert ${confirmAction.member.fullName} to organization default? This removes their team-specific schedule override and preserves all unrelated counsellor details.`}
          </p>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" disabled={confirmBusy} onClick={() => setConfirmAction(null)}>Cancel</button>
            <button type="button" className="button button-primary" disabled={confirmBusy} onClick={() => void executeConfirmAction()}>
              {confirmBusy
                ? (confirmAction.kind === 'delete' ? 'Deleting…' : 'Reverting…')
                : (confirmAction.kind === 'delete' ? 'Confirm delete' : 'Confirm revert')}
            </button>
          </div>
        </DialogShell>
      )}
      {exceptionsFor && <ExceptionsPanel apiMode={apiMode} member={exceptionsFor} onClose={() => setExceptionsFor(null)} onError={setError} />}
    </>
  )
}

function SettingsForm({ apiMode, settings, onSave }: { apiMode: boolean; settings: OrganizationSettings; onSave: (next: Partial<OrganizationSettings>) => Promise<void> }) {
  const [timezone, setTimezone] = useState(settings.timezone)
  const [days, setDays] = useState<number[]>(settings.workingDays)
  const [workdayStart, setWorkdayStart] = useState(hhmm(settings.workdayStart))
  const [workdayEnd, setWorkdayEnd] = useState(hhmm(settings.workdayEnd))
  const [breakStart, setBreakStart] = useState(hhmm(settings.breakStart))
  const [breakEnd, setBreakEnd] = useState(hhmm(settings.breakEnd))
  const [policy, setPolicy] = useState(settings.outsideHoursPolicy)
  const [reportInterval, setReportInterval] = useState(String(settings.reportIntervalMinutes))
  const [assignmentMode, setAssignmentMode] = useState(settings.autoAssignmentMode)
  const [maxAttempts, setMaxAttempts] = useState(String(settings.maxCallAttempts))
  const [intervals, setIntervals] = useState(settings.retryIntervalsMinutes.join(', '))
  const [windowStart, setWindowStart] = useState(hhmm(settings.callingWindowStart))
  const [windowEnd, setWindowEnd] = useState(hhmm(settings.callingWindowEnd))
  const [visibility, setVisibility] = useState(settings.leaderboardVisibility)
  const [weights, setWeights] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(settings.scoringWeights ?? {}).map(([key, value]) => [key, String(value)])))
  const [interestedWhatsappEnabled, setInterestedWhatsappEnabled] = useState(settings.interestedWhatsappEnabled ?? false)
  const [interestedWhatsappTemplateId, setInterestedWhatsappTemplateId] = useState(settings.interestedWhatsappTemplateId ?? '')
  const [autoReassignmentMode, setAutoReassignmentMode] = useState<OrganizationSettings['autoReassignmentMode']>(
    settings.autoReassignmentMode ?? 'off',
  )
  const [autoReassignmentAfter, setAutoReassignmentAfter] = useState(
    String(settings.autoReassignmentAfterFollowups ?? 2),
  )
  const [dailyReportEnabled, setDailyReportEnabled] = useState(settings.dailyReportEnabled ?? true)
  const [templates, setTemplates] = useState<Array<{ id: string; name: string; language: string; status: string }>>([])
  const [templatesError, setTemplatesError] = useState<string | null>(null)
  const [formError, setFormError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  useEffect(() => {
    if (!apiMode) return
    let cancelled = false
    apiRequest<{ templates: Array<{ id: string; name: string; language: string; status: string }> }>('/v1/whatsapp/templates?limit=100')
      .then((result) => {
        if (!cancelled) setTemplates(result.templates ?? [])
      })
      .catch((templateError: unknown) => {
        if (!cancelled) setTemplatesError(errorMessage(templateError))
      })
    return () => { cancelled = true }
  }, [apiMode])

  function clearFieldError(key: string) {
    setFieldErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function toggleDay(value: number) {
    clearFieldError('days')
    setDays((current) => current.includes(value) ? current.filter((day) => day !== value) : [...current, value].sort())
  }

  async function submit() {
    if (saving) return
    setFormError(null)
    const { errors, parsedIntervals, parsedWeights } = validateOrganizationSettingsForm({
      timezone,
      days,
      workdayStart,
      workdayEnd,
      breakStart,
      breakEnd,
      reportInterval,
      maxAttempts,
      intervals,
      windowStart,
      windowEnd,
      weights,
    })
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    const selectedTemplate = templates.find((template) => template.id === interestedWhatsappTemplateId)
    if (interestedWhatsappEnabled) {
      if (!interestedWhatsappTemplateId) {
        setFieldErrors({})
        setFormError('Choose an approved WhatsApp template before enabling interested-student WhatsApp.')
        return
      }
      if (selectedTemplate && selectedTemplate.status !== 'approved') {
        setFieldErrors({})
        setFormError('Only an owner-confirmed approved WhatsApp template can be used for automatic interested-student messages.')
        return
      }
    }
    const afterFollowups = Number(autoReassignmentAfter)
    if (!Number.isInteger(afterFollowups) || afterFollowups < 1 || afterFollowups > 10) {
      setFieldErrors({})
      setFormError('Auto-reassignment follow-up threshold must be a whole number between 1 and 10.')
      return
    }
    setFieldErrors({})
    setSaving(true)
    try {
      await onSave({
        timezone: timezone.trim(),
        workingDays: days,
        workdayStart,
        workdayEnd,
        breakStart: breakStart || null,
        breakEnd: breakEnd || null,
        outsideHoursPolicy: policy,
        reportIntervalMinutes: Number(reportInterval),
        autoAssignmentMode: assignmentMode,
        maxCallAttempts: Number(maxAttempts),
        retryIntervalsMinutes: parsedIntervals,
        callingWindowStart: windowStart,
        callingWindowEnd: windowEnd,
        leaderboardVisibility: visibility,
        scoringWeights: parsedWeights,
        interestedWhatsappEnabled,
        interestedWhatsappTemplateId: interestedWhatsappTemplateId || null,
        autoReassignmentMode,
        autoReassignmentAfterFollowups: afterFollowups,
        dailyReportEnabled,
      })
    } finally {
      setSaving(false)
    }
  }

  return (
    <>
      <div className="form-grid">
        <div className="field">
          <label htmlFor="org-timezone">Timezone</label>
          <input
            id="org-timezone"
            aria-invalid={Boolean(fieldErrors.timezone)}
            aria-describedby={fieldErrors.timezone ? 'org-timezone-err' : undefined}
            value={timezone}
            onChange={(event) => { setTimezone(event.target.value); clearFieldError('timezone') }}
          />
          {fieldErrors.timezone && <span id="org-timezone-err" role="alert" className="cm-field-error">{fieldErrors.timezone}</span>}
        </div>
        <div className="field"><label htmlFor="org-policy">Outside-hours policy</label>
          <select id="org-policy" value={policy} onChange={(event) => setPolicy(event.target.value as OrganizationSettings['outsideHoursPolicy'])}>
            <option value="restricted">Restricted (block all)</option>
            <option value="read_only">Read-only (block writes)</option>
            <option value="full_access">Full access</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="org-start">Workday start</label>
          <input
            id="org-start"
            type="time"
            aria-invalid={Boolean(fieldErrors.workdayStart)}
            aria-describedby={fieldErrors.workdayStart ? 'org-start-err' : undefined}
            value={workdayStart}
            onChange={(event) => { setWorkdayStart(event.target.value); clearFieldError('workdayStart'); clearFieldError('workdayEnd'); clearFieldError('breakEnd') }}
          />
          {fieldErrors.workdayStart && <span id="org-start-err" role="alert" className="cm-field-error">{fieldErrors.workdayStart}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-end">Workday end</label>
          <input
            id="org-end"
            type="time"
            aria-invalid={Boolean(fieldErrors.workdayEnd)}
            aria-describedby={fieldErrors.workdayEnd ? 'org-end-err' : undefined}
            value={workdayEnd}
            onChange={(event) => { setWorkdayEnd(event.target.value); clearFieldError('workdayEnd'); clearFieldError('breakEnd') }}
          />
          {fieldErrors.workdayEnd && <span id="org-end-err" role="alert" className="cm-field-error">{fieldErrors.workdayEnd}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-break-start">Break start</label>
          <input
            id="org-break-start"
            type="time"
            aria-invalid={Boolean(fieldErrors.breakStart)}
            aria-describedby={fieldErrors.breakStart ? 'org-break-start-err' : undefined}
            value={breakStart}
            onChange={(event) => { setBreakStart(event.target.value); clearFieldError('breakStart'); clearFieldError('breakEnd') }}
          />
          {fieldErrors.breakStart && <span id="org-break-start-err" role="alert" className="cm-field-error">{fieldErrors.breakStart}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-break-end">Break end</label>
          <input
            id="org-break-end"
            type="time"
            aria-invalid={Boolean(fieldErrors.breakEnd)}
            aria-describedby={fieldErrors.breakEnd ? 'org-break-end-err' : undefined}
            value={breakEnd}
            onChange={(event) => { setBreakEnd(event.target.value); clearFieldError('breakEnd'); clearFieldError('breakStart') }}
          />
          {fieldErrors.breakEnd && <span id="org-break-end-err" role="alert" className="cm-field-error">{fieldErrors.breakEnd}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-report">Report interval (minutes)</label>
          <input
            id="org-report"
            type="number"
            min="15"
            max="1440"
            aria-invalid={Boolean(fieldErrors.reportInterval)}
            aria-describedby={fieldErrors.reportInterval ? 'org-report-err' : undefined}
            value={reportInterval}
            onChange={(event) => { setReportInterval(event.target.value); clearFieldError('reportInterval') }}
          />
          {fieldErrors.reportInterval && <span id="org-report-err" role="alert" className="cm-field-error">{fieldErrors.reportInterval}</span>}
        </div>
        <div className="field"><label htmlFor="org-assignment">Automatic assignment</label>
          <select id="org-assignment" value={assignmentMode} onChange={(event) => setAssignmentMode(event.target.value as OrganizationSettings['autoAssignmentMode'])}>
            <option value="manual">Manual</option><option value="automatic">Automatic (workload-aware)</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="org-attempts">Maximum call attempts</label>
          <input
            id="org-attempts"
            type="number"
            min="1"
            max="10"
            aria-invalid={Boolean(fieldErrors.maxAttempts)}
            aria-describedby={fieldErrors.maxAttempts ? 'org-attempts-err' : undefined}
            value={maxAttempts}
            onChange={(event) => { setMaxAttempts(event.target.value); clearFieldError('maxAttempts') }}
          />
          {fieldErrors.maxAttempts && <span id="org-attempts-err" role="alert" className="cm-field-error">{fieldErrors.maxAttempts}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-intervals">Retry intervals (minutes, comma-separated)</label>
          <input
            id="org-intervals"
            aria-invalid={Boolean(fieldErrors.intervals)}
            aria-describedby={fieldErrors.intervals ? 'org-intervals-err' : undefined}
            value={intervals}
            onChange={(event) => { setIntervals(event.target.value); clearFieldError('intervals') }}
          />
          {fieldErrors.intervals && <span id="org-intervals-err" role="alert" className="cm-field-error">{fieldErrors.intervals}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-window-start">Calling window start</label>
          <input
            id="org-window-start"
            type="time"
            aria-invalid={Boolean(fieldErrors.windowStart)}
            aria-describedby={fieldErrors.windowStart ? 'org-window-start-err' : undefined}
            value={windowStart}
            onChange={(event) => { setWindowStart(event.target.value); clearFieldError('windowStart'); clearFieldError('windowEnd') }}
          />
          {fieldErrors.windowStart && <span id="org-window-start-err" role="alert" className="cm-field-error">{fieldErrors.windowStart}</span>}
        </div>
        <div className="field">
          <label htmlFor="org-window-end">Calling window end</label>
          <input
            id="org-window-end"
            type="time"
            aria-invalid={Boolean(fieldErrors.windowEnd)}
            aria-describedby={fieldErrors.windowEnd ? 'org-window-end-err' : undefined}
            value={windowEnd}
            onChange={(event) => { setWindowEnd(event.target.value); clearFieldError('windowEnd') }}
          />
          {fieldErrors.windowEnd && <span id="org-window-end-err" role="alert" className="cm-field-error">{fieldErrors.windowEnd}</span>}
        </div>
        <div className="field"><label htmlFor="org-visibility">Leaderboard visibility</label>
          <select id="org-visibility" value={visibility} onChange={(event) => setVisibility(event.target.value as OrganizationSettings['leaderboardVisibility'])}>
            <option value="admins">Admins only</option><option value="all">All counsellors</option>
          </select>
        </div>
      </div>

      <div className="setting-card" style={{ marginTop: 12 }}>
        <h3>Working days</h3>
        <div className="toolbar-group">
          {DAYS.map((day) => (
            <label key={day.value} className="check-field">
              <input type="checkbox" checked={days.includes(day.value)} onChange={() => toggleDay(day.value)} />{day.label}
            </label>
          ))}
        </div>
        {fieldErrors.days && <span id="org-days-err" role="alert" className="cm-field-error" style={{ display: 'block', marginTop: 8 }}>{fieldErrors.days}</span>}
      </div>

      <div className="setting-card" style={{ marginTop: 12 }}>
        <h3>Leaderboard weights</h3>
        <div className="form-grid">
          {Object.entries(weights).map(([key, value]) => {
            const errKey = `weight_${key}`
            const errMsg = fieldErrors[errKey]
            return (
              <div className="field" key={key}>
                <label htmlFor={`weight-${key}`}>{key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase())}</label>
                <input
                  id={`weight-${key}`}
                  type="number"
                  min="0"
                  step="1"
                  aria-invalid={Boolean(errMsg)}
                  aria-describedby={errMsg ? `weight-${key}-err` : undefined}
                  value={value}
                  onChange={(event) => {
                    setWeights((current) => ({ ...current, [key]: event.target.value }))
                    clearFieldError(errKey)
                  }}
                />
                {errMsg && <span id={`weight-${key}-err`} role="alert" className="cm-field-error">{errMsg}</span>}
              </div>
            )
          })}
        </div>
      </div>

      <div className="setting-card" style={{ marginTop: 12 }} data-testid="automation-settings">
        <h3>Lead automation &amp; reporting</h3>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="org-reassignment-mode">Auto-reassignment mode</label>
            <select
              id="org-reassignment-mode"
              value={autoReassignmentMode}
              onChange={(event) => setAutoReassignmentMode(event.target.value as OrganizationSettings['autoReassignmentMode'])}
            >
              <option value="off">Off</option>
              <option value="approval_required">Approval required (queue for admin)</option>
              <option value="automatic">Automatic (assign immediately)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="org-reassignment-after">Reassign after completed follow-ups</label>
            <input
              id="org-reassignment-after"
              type="number"
              min="1"
              max="10"
              value={autoReassignmentAfter}
              onChange={(event) => setAutoReassignmentAfter(event.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="org-wa-interested-template">Interested-student WhatsApp template</label>
            {apiMode ? (
              <select
                id="org-wa-interested-template"
                value={interestedWhatsappTemplateId}
                onChange={(event) => setInterestedWhatsappTemplateId(event.target.value)}
              >
                <option value="">No template</option>
                {settings.interestedWhatsappTemplateId && !templates.some((template) => template.id === settings.interestedWhatsappTemplateId) && (
                  <option value={settings.interestedWhatsappTemplateId}>
                    {settings.interestedWhatsappTemplateName ?? 'Current template'}
                  </option>
                )}
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} ({template.language}, {template.status})
                  </option>
                ))}
              </select>
            ) : (
              <input
                id="org-wa-interested-template"
                value={interestedWhatsappTemplateId}
                onChange={(event) => setInterestedWhatsappTemplateId(event.target.value)}
                placeholder="Template id (API mode only)"
              />
            )}
          </div>
          <div className="field">
            <label htmlFor="org-wa-interested-enabled" className="check-field" style={{ marginTop: 26 }}>
              <input
                id="org-wa-interested-enabled"
                type="checkbox"
                checked={interestedWhatsappEnabled}
                onChange={(event) => setInterestedWhatsappEnabled(event.target.checked)}
              />
              Send automatic WhatsApp when a lead becomes interested
            </label>
          </div>
          <div className="field">
            <label htmlFor="org-daily-report" className="check-field" style={{ marginTop: 26 }}>
              <input
                id="org-daily-report"
                type="checkbox"
                checked={dailyReportEnabled}
                onChange={(event) => setDailyReportEnabled(event.target.checked)}
              />
              Generate daily performance reports
            </label>
          </div>
        </div>
        {templatesError && <p className="cm-field-error" role="alert">Could not load WhatsApp templates: {templatesError}</p>}
        <p className="field-hint">
          Auto-reassignment watches completed follow-ups per lead. Approval mode queues a request for admins on the
          Performance page; automatic mode reassigns immediately to the least-loaded active counsellor. Interested-student
          WhatsApp only sends using an approved template and live WhatsApp credentials.
        </p>
        {formError && <p className="cm-field-error" role="alert" data-testid="automation-settings-error">{formError}</p>}
      </div>

      <div className="modal-actions">
        <button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save organization settings'}</button>
      </div>
    </>
  )
}

function ScheduleForm({
  apiMode,
  mode,
  member,
  eligibleCounsellors = [],
  allTeam,
  onClose,
  onSaved,
  onError,
}: {
  apiMode: boolean
  mode: 'add' | 'edit'
  member?: TeamSchedule
  eligibleCounsellors?: TeamSchedule[]
  allTeam: TeamSchedule[]
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [selectedUserId, setSelectedUserId] = useState(
    mode === 'edit' ? (member?.userId ?? '') : (eligibleCounsellors[0]?.userId ?? ''),
  )
  const [timezone, setTimezone] = useState(member?.timezone ?? 'Asia/Kolkata')
  const [days, setDays] = useState<number[]>(member?.workingDays ?? [1, 2, 3, 4, 5, 6])
  const [startTime, setStartTime] = useState(hhmm(member?.startTime) || '09:00')
  const [endTime, setEndTime] = useState(hhmm(member?.endTime) || '17:00')
  const [breakStart, setBreakStart] = useState(hhmm(member?.breakStart))
  const [breakEnd, setBreakEnd] = useState(hhmm(member?.breakEnd))
  const [effectiveFrom, setEffectiveFrom] = useState((member?.effectiveFrom ?? '').slice(0, 10) || isoDateToday())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  function clearFieldError(key: string) {
    setFieldErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  function toggleDay(value: number) {
    clearFieldError('days')
    setDays((current) => current.includes(value) ? current.filter((day) => day !== value) : [...current, value].sort())
  }

  async function submit() {
    if (saving) return
    const errors = validateTeamScheduleForm({
      timezone,
      days,
      startTime,
      endTime,
      breakStart,
      breakEnd,
    })
    if (mode === 'add') {
      if (!selectedUserId) {
        errors.counsellor = 'Select an eligible counsellor.'
      } else {
        const existing = allTeam.find((item) => item.userId === selectedUserId)
        if (existing && hasCustomSchedule(existing)) {
          errors.counsellor = `${existing.fullName} already has a team schedule.`
        }
      }
    }
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    const targetUserId = mode === 'edit' ? (member?.userId ?? '') : selectedUserId
    if (!targetUserId) return

    setFieldErrors({})
    setSaving(true)
    setError(null)
    try {
      const payload = {
        timezone: timezone.trim(),
        workingDays: days,
        startTime,
        endTime,
        breakStart: breakStart || null,
        breakEnd: breakEnd || null,
        effectiveFrom,
      }
      if (!apiMode) {
        localSaveTeamSchedule(targetUserId, payload)
        onSaved()
        return
      }
      await apiRequest(`/v1/team/${targetUserId}/schedule`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      })
      onSaved()
    } catch (saveError) {
      const value = errorMessage(saveError)
      setError(value)
      onError(value)
    } finally {
      setSaving(false)
    }
  }

  const dialogTitle = mode === 'add' ? 'Add team schedule' : `Schedule · ${member?.fullName ?? ''}`
  const noEligibleForAdd = mode === 'add' && eligibleCounsellors.length === 0

  return (
    <DialogShell title={dialogTitle} onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      {noEligibleForAdd ? (
        <>
          <Notice kind="info">
            All active counsellors already have a team schedule override. Edit an existing schedule or revert one to organization default before adding another.
          </Notice>
          <div className="modal-actions">
            <button type="button" className="button button-primary" onClick={onClose}>Close</button>
          </div>
        </>
      ) : (
        <>
          <div className="form-grid">
            {mode === 'add' && (
              <div className="field full">
                <label htmlFor="member-counsellor">Counsellor</label>
                <select
                  id="member-counsellor"
                  aria-invalid={Boolean(fieldErrors.counsellor)}
                  aria-describedby={fieldErrors.counsellor ? 'member-counsellor-err' : undefined}
                  value={selectedUserId}
                  onChange={(event) => { setSelectedUserId(event.target.value); clearFieldError('counsellor') }}
                >
                  <option value="">Select counsellor</option>
                  {eligibleCounsellors.map((item) => (
                    <option key={item.userId} value={item.userId}>
                      {item.fullName} ({item.email})
                    </option>
                  ))}
                </select>
                {fieldErrors.counsellor && <span id="member-counsellor-err" role="alert" className="cm-field-error">{fieldErrors.counsellor}</span>}
              </div>
            )}
            <div className="field full">
              <label htmlFor="member-timezone">Timezone</label>
              <input
                id="member-timezone"
                aria-invalid={Boolean(fieldErrors.timezone)}
                aria-describedby={fieldErrors.timezone ? 'member-timezone-err' : undefined}
                value={timezone}
                onChange={(event) => { setTimezone(event.target.value); clearFieldError('timezone') }}
              />
              {fieldErrors.timezone && <span id="member-timezone-err" role="alert" className="cm-field-error">{fieldErrors.timezone}</span>}
            </div>
            <div className="field">
              <label htmlFor="member-start">Start</label>
              <input
                id="member-start"
                type="time"
                aria-invalid={Boolean(fieldErrors.startTime)}
                aria-describedby={fieldErrors.startTime ? 'member-start-err' : undefined}
                value={startTime}
                onChange={(event) => { setStartTime(event.target.value); clearFieldError('startTime'); clearFieldError('endTime'); clearFieldError('breakStart'); clearFieldError('breakEnd') }}
              />
              {fieldErrors.startTime && <span id="member-start-err" role="alert" className="cm-field-error">{fieldErrors.startTime}</span>}
            </div>
            <div className="field">
              <label htmlFor="member-end">End</label>
              <input
                id="member-end"
                type="time"
                aria-invalid={Boolean(fieldErrors.endTime)}
                aria-describedby={fieldErrors.endTime ? 'member-end-err' : undefined}
                value={endTime}
                onChange={(event) => { setEndTime(event.target.value); clearFieldError('endTime'); clearFieldError('breakStart'); clearFieldError('breakEnd') }}
              />
              {fieldErrors.endTime && <span id="member-end-err" role="alert" className="cm-field-error">{fieldErrors.endTime}</span>}
            </div>
            <div className="field">
              <label htmlFor="member-break-start">Break start</label>
              <input
                id="member-break-start"
                type="time"
                aria-invalid={Boolean(fieldErrors.breakStart)}
                aria-describedby={fieldErrors.breakStart ? 'member-break-start-err' : undefined}
                value={breakStart}
                onChange={(event) => { setBreakStart(event.target.value); clearFieldError('breakStart'); clearFieldError('breakEnd') }}
              />
              {fieldErrors.breakStart && <span id="member-break-start-err" role="alert" className="cm-field-error">{fieldErrors.breakStart}</span>}
            </div>
            <div className="field">
              <label htmlFor="member-break-end">Break end</label>
              <input
                id="member-break-end"
                type="time"
                aria-invalid={Boolean(fieldErrors.breakEnd)}
                aria-describedby={fieldErrors.breakEnd ? 'member-break-end-err' : undefined}
                value={breakEnd}
                onChange={(event) => { setBreakEnd(event.target.value); clearFieldError('breakEnd'); clearFieldError('breakStart') }}
              />
              {fieldErrors.breakEnd && <span id="member-break-end-err" role="alert" className="cm-field-error">{fieldErrors.breakEnd}</span>}
            </div>
            <div className="field"><label htmlFor="member-effective">Effective from</label><input id="member-effective" type="date" value={effectiveFrom} onChange={(event) => setEffectiveFrom(event.target.value)} /></div>
          </div>
          <div className="setting-card" style={{ marginTop: 12 }}>
            <h3>Working days</h3>
            <div className="toolbar-group">
              {DAYS.map((day) => (
                <label key={day.value} className="check-field">
                  <input type="checkbox" checked={days.includes(day.value)} onChange={() => toggleDay(day.value)} />{day.label}
                </label>
              ))}
            </div>
            {fieldErrors.days && <span id="member-days-err" role="alert" className="cm-field-error" style={{ display: 'block', marginTop: 8 }}>{fieldErrors.days}</span>}
          </div>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save schedule'}</button>
          </div>
        </>
      )}
    </DialogShell>
  )
}

function ExceptionsPanel({ apiMode, member, onClose, onError }: {
  apiMode: boolean
  member: TeamSchedule
  onClose: () => void
  onError: (message: string) => void
}) {
  const [exceptions, setExceptions] = useState<ScheduleException[]>([])
  const [date, setDate] = useState(isoDateToday())
  const [kind, setKind] = useState('holiday')
  const [startTime, setStartTime] = useState('')
  const [endTime, setEndTime] = useState('')
  const [note, setNote] = useState('')
  const [loading, setLoading] = useState(false)
  const [saving, setSaving] = useState(false)
  const [localError, setLocalError] = useState<string | null>(null)
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({})

  function clearFieldError(key: string) {
    setFieldErrors((current) => {
      if (!current[key]) return current
      const next = { ...current }
      delete next[key]
      return next
    })
  }

  const load = useCallback(async () => {
    setLoading(true)
    try {
      if (!apiMode) {
        setExceptions(localListScheduleExceptions(member.userId))
        return
      }
      const result = await apiRequest<{ exceptions: ScheduleException[] }>(`/v1/team/${member.userId}/schedule-exceptions`)
      setExceptions(result.exceptions)
    } catch (loadError) {
      onError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, member.userId, onError])

  useEffect(() => { void load() }, [load])

  async function add() {
    if (saving) return
    const errors = validateExceptionForm({ date, kind, startTime, endTime })
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      return
    }
    setFieldErrors({})
    setLocalError(null)
    setSaving(true)
    try {
      const payload = {
        exceptionDate: date, kind,
        startTime: kind === 'custom_hours' ? startTime : undefined,
        endTime: kind === 'custom_hours' ? endTime : undefined,
        note: note || undefined,
      }
      if (!apiMode) {
        localAddScheduleException(member.userId, payload)
        await load()
        return
      }
      await apiRequest(`/v1/team/${member.userId}/schedule-exceptions`, {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      await load()
    } catch (saveError) {
      const value = errorMessage(saveError)
      setLocalError(value)
      onError(value)
    } finally {
      setSaving(false)
    }
  }

  return (
    <DialogShell title={`Exceptions · ${member.fullName}`} onClose={onClose}>
      {loading && <Loading label="Loading exceptions…" />}
      {localError && <ErrorNotice message={localError} />}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="exception-date">Date</label>
          <input
            id="exception-date"
            type="date"
            aria-invalid={Boolean(fieldErrors.date)}
            aria-describedby={fieldErrors.date ? 'exception-date-err' : undefined}
            value={date}
            onChange={(event) => { setDate(event.target.value); clearFieldError('date') }}
          />
          {fieldErrors.date && <span id="exception-date-err" role="alert" className="cm-field-error">{fieldErrors.date}</span>}
        </div>
        <div className="field"><label htmlFor="exception-kind">Kind</label>
          <select
            id="exception-kind"
            value={kind}
            onChange={(event) => {
              setKind(event.target.value)
              clearFieldError('startTime')
              clearFieldError('endTime')
            }}
          >
            <option value="holiday">Holiday</option><option value="leave">Leave</option><option value="custom_hours">Custom hours</option>
          </select>
        </div>
        {kind === 'custom_hours' && <>
          <div className="field">
            <label htmlFor="exception-start">Start</label>
            <input
              id="exception-start"
              type="time"
              aria-invalid={Boolean(fieldErrors.startTime)}
              aria-describedby={fieldErrors.startTime ? 'exception-start-err' : undefined}
              value={startTime}
              onChange={(event) => { setStartTime(event.target.value); clearFieldError('startTime'); clearFieldError('endTime') }}
            />
            {fieldErrors.startTime && <span id="exception-start-err" role="alert" className="cm-field-error">{fieldErrors.startTime}</span>}
          </div>
          <div className="field">
            <label htmlFor="exception-end">End</label>
            <input
              id="exception-end"
              type="time"
              aria-invalid={Boolean(fieldErrors.endTime)}
              aria-describedby={fieldErrors.endTime ? 'exception-end-err' : undefined}
              value={endTime}
              onChange={(event) => { setEndTime(event.target.value); clearFieldError('endTime') }}
            />
            {fieldErrors.endTime && <span id="exception-end-err" role="alert" className="cm-field-error">{fieldErrors.endTime}</span>}
          </div>
        </>}
        <div className="field full"><label htmlFor="exception-note">Note</label><input id="exception-note" value={note} onChange={(event) => setNote(event.target.value)} /></div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" disabled={loading || saving} onClick={() => void add()}>{saving ? 'Adding…' : 'Add exception'}</button>
        <button type="button" className="button button-primary" onClick={onClose}>Close</button>
      </div>
      {exceptions.map((exception) => (
        <div key={exception.id} className="preference-row">
          <div><strong>{exception.exceptionDate} · {exception.kind.replaceAll('_', ' ')}</strong><span className="muted">{exception.note ?? ''}</span></div>
          <span className="muted">{exception.startTime ? `${hhmm(exception.startTime)}–${hhmm(exception.endTime)}` : ''}</span>
        </div>
      ))}
      {exceptions.length === 0 && !loading && (
        <EmptyPanel
          title="No exceptions recorded"
          detail="Add a holiday, leave date, or custom working hours exception for this counsellor above."
        />
      )}
    </DialogShell>
  )
}

function DialogShell({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  // Local copy to keep this module independent of the student-page helpers.
  return (
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal modal-wide" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-head">
          <div><h2>{title}</h2></div>
          <button className="icon-button" type="button" aria-label="Close dialog" onClick={onClose}>×</button>
        </div>
        <div className="modal-body">{children}</div>
      </section>
    </div>
  )
}

import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { CalendarClock, RefreshCw } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  Badge, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDate, isoDateToday,
} from './common'
import {
  localAddScheduleException,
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
  interestedWhatsappEnabled: boolean
  interestedWhatsappTemplateId: string | null
  interestedWhatsappTemplateName?: string | null
  autoReassignmentMode: 'off' | 'approval_required' | 'automatic'
  autoReassignmentAfterFollowups: number
  dailyReportEnabled: boolean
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

export function SchedulePage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [settings, setSettings] = useState<OrganizationSettings | null>(null)
  const [team, setTeam] = useState<TeamSchedule[]>([])
  const [access, setAccess] = useState<AccessState | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState<TeamSchedule | null>(null)
  const [exceptionsFor, setExceptionsFor] = useState<TeamSchedule | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!apiMode) {
        setSettings(localGetScheduleSettings())
        setTeam(canManage ? localListTeamSchedules() : [])
        setAccess(localGetAccessState())
        return
      }
      const [settingsResult, teamResult, accessResult] = await Promise.all([
        apiRequest<{ settings: OrganizationSettings | null }>('/v1/settings'),
        canManage ? apiRequest<{ schedules: TeamSchedule[] }>('/v1/team/schedules') : Promise.resolve({ schedules: [] }),
        apiRequest<AccessState>('/v1/me/access').catch(() => null),
      ])
      setSettings(settingsResult.settings)
      setTeam(teamResult.schedules)
      setAccess(accessResult)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, canManage])

  useEffect(() => { void load() }, [load])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => setMessage(null), 6000)
  }, [])

  async function saveSettings(next: Partial<OrganizationSettings>) {
    try {
      if (!apiMode) {
        localSaveScheduleSettings(next)
        await load()
        toast('Organization settings saved to local demo storage.')
        return
      }
      await apiRequest('/v1/settings', { method: 'PATCH', body: JSON.stringify(next) })
      await load()
      toast('Organization settings saved. Changes apply to API checks immediately.')
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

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
          Your current access: {access.allowed ? 'allowed' : `blocked (${access.reason.replaceAll('_', ' ')})`}
          {access.localTime ? ` · local time ${access.localTime}` : ''} · policy {access.policy.replaceAll('_', ' ')}
          {access.schedule?.startTime ? ` · ${hhmm(access.schedule.startTime)}–${hhmm(access.schedule.endTime)}` : ''}
        </Notice>
      )}

      {settings && canManage && (
        <section className="panel">
          <div className="section-head"><h2><CalendarClock size={18} /> Organization defaults</h2></div>
          <SettingsForm apiMode={apiMode} settings={settings} onSave={saveSettings} />
        </section>
      )}

      {canManage && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="section-head"><h2>Team schedules</h2><span className="muted">{team.length} counsellors</span></div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Counsellor</th><th>Schedule</th><th>Days</th><th>Effective from</th><th>Status</th><th></th></tr></thead>
              <tbody>
                {team.map((member) => (
                  <tr key={member.userId}>
                    <td><strong>{member.fullName}</strong><span className="lead-phone">{member.email}</span></td>
                    <td>{member.startTime ? `${hhmm(member.startTime)}–${hhmm(member.endTime)}` : 'Organization default'}</td>
                    <td>{member.workingDays?.join(', ') ?? 'Default'}</td>
                    <td>{member.effectiveFrom ? formatDate(member.effectiveFrom) : '—'}</td>
                    <td><Badge value={member.active ? 'active' : 'archived'} /></td>
                    <td>
                      <div className="toolbar-group">
                        <button type="button" className="button button-secondary button-small" onClick={() => setEditing(member)}>Edit</button>
                        <button type="button" className="button button-secondary button-small" onClick={() => setExceptionsFor(member)}>Exceptions</button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {team.length === 0 && <p className="muted" style={{ padding: 16 }}>No counsellor accounts in this organization yet.</p>}
          </div>
        </section>
      )}

      {editing && <ScheduleForm apiMode={apiMode} member={editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); toast('Counsellor schedule saved.') }} onError={setError} />}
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

  function toggleDay(value: number) {
    setDays((current) => current.includes(value) ? current.filter((day) => day !== value) : [...current, value].sort())
  }

  async function submit() {
    setFormError(null)
    const selectedTemplate = templates.find((template) => template.id === interestedWhatsappTemplateId)
    if (interestedWhatsappEnabled) {
      if (!interestedWhatsappTemplateId) {
        setFormError('Choose an approved WhatsApp template before enabling interested-student WhatsApp.')
        return
      }
      if (selectedTemplate && selectedTemplate.status !== 'approved') {
        setFormError('Only an owner-confirmed approved WhatsApp template can be used for automatic interested-student messages.')
        return
      }
    }
    const afterFollowups = Number(autoReassignmentAfter)
    if (!Number.isInteger(afterFollowups) || afterFollowups < 1 || afterFollowups > 10) {
      setFormError('Auto-reassignment follow-up threshold must be a whole number between 1 and 10.')
      return
    }
    setSaving(true)
    try {
      await onSave({
        timezone,
        workingDays: days,
        workdayStart,
        workdayEnd,
        breakStart: breakStart || null,
        breakEnd: breakEnd || null,
        outsideHoursPolicy: policy,
        reportIntervalMinutes: Number(reportInterval),
        autoAssignmentMode: assignmentMode,
        maxCallAttempts: Number(maxAttempts),
        retryIntervalsMinutes: intervals.split(',').map((value) => Number(value.trim())).filter((value) => Number.isFinite(value) && value > 0),
        callingWindowStart: windowStart,
        callingWindowEnd: windowEnd,
        leaderboardVisibility: visibility,
        scoringWeights: Object.fromEntries(Object.entries(weights).map(([key, value]) => [key, Number(value)])),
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
        <div className="field"><label htmlFor="org-timezone">Timezone</label><input id="org-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-policy">Outside-hours policy</label>
          <select id="org-policy" value={policy} onChange={(event) => setPolicy(event.target.value as OrganizationSettings['outsideHoursPolicy'])}>
            <option value="restricted">Restricted (block all)</option>
            <option value="read_only">Read-only (block writes)</option>
            <option value="full_access">Full access</option>
          </select>
        </div>
        <div className="field"><label htmlFor="org-start">Workday start</label><input id="org-start" type="time" value={workdayStart} onChange={(event) => setWorkdayStart(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-end">Workday end</label><input id="org-end" type="time" value={workdayEnd} onChange={(event) => setWorkdayEnd(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-break-start">Break start</label><input id="org-break-start" type="time" value={breakStart} onChange={(event) => setBreakStart(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-break-end">Break end</label><input id="org-break-end" type="time" value={breakEnd} onChange={(event) => setBreakEnd(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-report">Report interval (minutes)</label><input id="org-report" type="number" min="15" max="1440" value={reportInterval} onChange={(event) => setReportInterval(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-assignment">Automatic assignment</label>
          <select id="org-assignment" value={assignmentMode} onChange={(event) => setAssignmentMode(event.target.value as OrganizationSettings['autoAssignmentMode'])}>
            <option value="manual">Manual</option><option value="automatic">Automatic (workload-aware)</option>
          </select>
        </div>
        <div className="field"><label htmlFor="org-attempts">Maximum call attempts</label><input id="org-attempts" type="number" min="1" max="10" value={maxAttempts} onChange={(event) => setMaxAttempts(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-intervals">Retry intervals (minutes, comma-separated)</label><input id="org-intervals" value={intervals} onChange={(event) => setIntervals(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-window-start">Calling window start</label><input id="org-window-start" type="time" value={windowStart} onChange={(event) => setWindowStart(event.target.value)} /></div>
        <div className="field"><label htmlFor="org-window-end">Calling window end</label><input id="org-window-end" type="time" value={windowEnd} onChange={(event) => setWindowEnd(event.target.value)} /></div>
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
      </div>

      <div className="setting-card" style={{ marginTop: 12 }}>
        <h3>Leaderboard weights</h3>
        <div className="form-grid">
          {Object.entries(weights).map(([key, value]) => (
            <div className="field" key={key}>
              <label htmlFor={`weight-${key}`}>{key.replace(/([A-Z])/g, ' $1').replace(/^./, (char) => char.toUpperCase())}</label>
              <input id={`weight-${key}`} type="number" min="0" step="1" value={value} onChange={(event) => setWeights((current) => ({ ...current, [key]: event.target.value }))} />
            </div>
          ))}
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

function ScheduleForm({ apiMode, member, onClose, onSaved, onError }: {
  apiMode: boolean
  member: TeamSchedule
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [timezone, setTimezone] = useState(member.timezone ?? 'Asia/Kolkata')
  const [days, setDays] = useState<number[]>(member.workingDays ?? [1, 2, 3, 4, 5, 6])
  const [startTime, setStartTime] = useState(hhmm(member.startTime) || '09:00')
  const [endTime, setEndTime] = useState(hhmm(member.endTime) || '17:00')
  const [breakStart, setBreakStart] = useState(hhmm(member.breakStart))
  const [breakEnd, setBreakEnd] = useState(hhmm(member.breakEnd))
  const [effectiveFrom, setEffectiveFrom] = useState(isoDateToday())
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  function toggleDay(value: number) {
    setDays((current) => current.includes(value) ? current.filter((day) => day !== value) : [...current, value].sort())
  }

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      const payload = {
        timezone, workingDays: days, startTime, endTime,
        breakStart: breakStart || null, breakEnd: breakEnd || null,
        effectiveFrom,
      }
      if (!apiMode) {
        localSaveTeamSchedule(member.userId, payload)
        onSaved()
        return
      }
      await apiRequest(`/v1/team/${member.userId}/schedule`, {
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

  return (
    <DialogShell title={`Schedule · ${member.fullName}`} onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      <div className="form-grid">
        <div className="field full"><label htmlFor="member-timezone">Timezone</label><input id="member-timezone" value={timezone} onChange={(event) => setTimezone(event.target.value)} /></div>
        <div className="field"><label htmlFor="member-start">Start</label><input id="member-start" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} /></div>
        <div className="field"><label htmlFor="member-end">End</label><input id="member-end" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></div>
        <div className="field"><label htmlFor="member-break-start">Break start</label><input id="member-break-start" type="time" value={breakStart} onChange={(event) => setBreakStart(event.target.value)} /></div>
        <div className="field"><label htmlFor="member-break-end">Break end</label><input id="member-break-end" type="time" value={breakEnd} onChange={(event) => setBreakEnd(event.target.value)} /></div>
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
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving || days.length === 0} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save schedule'}</button>
      </div>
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
      onError(errorMessage(saveError))
    }
  }

  return (
    <DialogShell title={`Exceptions · ${member.fullName}`} onClose={onClose}>
      {loading && <Loading label="Loading exceptions…" />}
      <div className="form-grid">
        <div className="field"><label htmlFor="exception-date">Date</label><input id="exception-date" type="date" value={date} onChange={(event) => setDate(event.target.value)} /></div>
        <div className="field"><label htmlFor="exception-kind">Kind</label>
          <select id="exception-kind" value={kind} onChange={(event) => setKind(event.target.value)}>
            <option value="holiday">Holiday</option><option value="leave">Leave</option><option value="custom_hours">Custom hours</option>
          </select>
        </div>
        {kind === 'custom_hours' && <>
          <div className="field"><label htmlFor="exception-start">Start</label><input id="exception-start" type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} /></div>
          <div className="field"><label htmlFor="exception-end">End</label><input id="exception-end" type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} /></div>
        </>}
        <div className="field full"><label htmlFor="exception-note">Note</label><input id="exception-note" value={note} onChange={(event) => setNote(event.target.value)} /></div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" disabled={loading || !date} onClick={() => void add()}>Add exception</button>
        <button type="button" className="button button-primary" onClick={onClose}>Close</button>
      </div>
      {exceptions.map((exception) => (
        <div key={exception.id} className="preference-row">
          <div><strong>{exception.exceptionDate} · {exception.kind.replaceAll('_', ' ')}</strong><span className="muted">{exception.note ?? ''}</span></div>
          <span className="muted">{exception.startTime ? `${hhmm(exception.startTime)}–${hhmm(exception.endTime)}` : ''}</span>
        </div>
      ))}
      {exceptions.length === 0 && !loading && <p className="muted">No exceptions recorded.</p>}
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

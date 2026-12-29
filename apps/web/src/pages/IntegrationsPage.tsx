import { useCallback, useEffect, useMemo, useState } from 'react'
import { Activity, CheckCircle2, History, Plug, RefreshCw, RotateCcw, Search, Send, Webhook } from 'lucide-react'
import { apiRequest } from '../apiClient'
import { IntegrationsExtendedPanels } from './featureCompletion/IntegrationsExtendedPanels'
import {
  Badge, EmptyPanel, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDateTime,
} from './common'
import {
  localCheckIntegrationHealth,
  localCreateIntegration,
  localEvaluateWorkingHoursAssignment,
  localGetAdapterStatus,
  localListIntegrationActivities,
  localListIntegrations,
  localListPendingAssignments,
  localListWebhookEvents,
  localRetryAllPendingAssignments,
  localRetryPendingAssignment,
  localRetryWebhookEvent,
  localSimulateMetaLead,
  localUpdateIntegrationStatus,
  type CounsellorAvailabilityEvaluation,
  type LocalIntegrationActivity,
  type LocalWebhookEvent,
  type PendingAssignmentRecord,
} from './integrationsLocalStore'

interface AdapterStatus {
  provider: string
  configured: boolean
  live: boolean
  detail: string
}

interface Integration {
  id: string
  provider: string
  name: string
  status: string
  config: Record<string, unknown>
  lastSyncedAt: string | null
  lastCheckedAt?: string | null
  lastError: string | null
  createdAt: string
  updatedAt: string
}

const PROVIDERS = ['meta_ads', 'crm', 'whatsapp', 'telephony', 'speech_ai', 'object_storage']
const WEBHOOKS = [
  { label: 'Meta Lead Ads', path: 'POST /v1/webhooks/meta', verify: 'GET /v1/webhooks/meta (hub.challenge)' },
  { label: 'WhatsApp Cloud API', path: 'POST /v1/webhooks/whatsapp', verify: 'GET /v1/webhooks/whatsapp (hub.challenge)' },
  { label: 'Telephony', path: 'POST /v1/webhooks/telephony', verify: 'Header x-vilasat-webhook-secret' },
]

function integrationStatusTone(status: string): string {
  const lower = status.toLowerCase()
  if (lower === 'connected') return 'sm-pill-green'
  if (lower === 'error') return 'sm-pill-red'
  if (lower === 'archived') return 'sm-pill-gray'
  return 'sm-pill-amber'
}

function webhookStatusTone(status: LocalWebhookEvent['status']): string {
  if (status === 'Processed') return 'sm-pill-green'
  if (status === 'Failed') return 'sm-pill-red'
  return 'sm-pill-blue'
}

function activityTone(type: LocalIntegrationActivity['type']): string {
  if (type === 'lead_created' || type === 'counsellor_assigned' || type === 'event_processed') return 'sm-pill-green'
  if (type === 'webhook_received' || type === 'message_queued') return 'sm-pill-blue'
  return 'sm-pill-amber'
}

function availabilityTone(reasonCode: CounsellorAvailabilityEvaluation['reasonCode']): string {
  if (reasonCode === 'available') return 'sm-pill-green'
  if (reasonCode === 'on_break' || reasonCode === 'outside_working_hours' || reasonCode === 'non_working_day') return 'sm-pill-amber'
  return 'sm-pill-red'
}

export function IntegrationsPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [adapters, setAdapters] = useState<Record<string, AdapterStatus>>({})
  const [providerErrors, setProviderErrors] = useState<Record<string, string | null>>({})
  const [integrations, setIntegrations] = useState<Integration[]>([])
  const [webhookEvents, setWebhookEvents] = useState<LocalWebhookEvent[]>([])
  const [activities, setActivities] = useState<LocalIntegrationActivity[]>([])
  const [pendingQueue, setPendingQueue] = useState<PendingAssignmentRecord[]>([])
  const [availabilityInfo, setAvailabilityInfo] = useState<{
    autoAssignmentEnabled: boolean
    summaryReason: string
    evaluations: CounsellorAvailabilityEvaluation[]
  } | null>(null)
  const [queueNotice, setQueueNotice] = useState<{ kind: 'success' | 'warning'; text: string } | null>(null)
  const [eventQuery, setEventQuery] = useState('')
  const [eventStatusFilter, setEventStatusFilter] = useState<'All' | LocalWebhookEvent['status']>('All')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [updatingId, setUpdatingId] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!apiMode) {
        const statusResult = localGetAdapterStatus()
        const evalResult = localEvaluateWorkingHoursAssignment()
        setAdapters(statusResult.adapters)
        setProviderErrors(statusResult.providers)
        setIntegrations(canManage ? localListIntegrations() : [])
        setWebhookEvents(localListWebhookEvents())
        setActivities(localListIntegrationActivities())
        setPendingQueue(localListPendingAssignments())
        setAvailabilityInfo({
          autoAssignmentEnabled: evalResult.autoAssignmentEnabled,
          summaryReason: evalResult.summaryReason,
          evaluations: evalResult.evaluations,
        })
        return
      }
      const [statusResult, integrationResult] = await Promise.all([
        apiRequest<{ adapters: Record<string, AdapterStatus>; providers: Record<string, string | null> }>('/v1/integrations/status'),
        canManage ? apiRequest<{ integrations: Integration[] }>('/v1/integrations') : Promise.resolve({ integrations: [] }),
      ])
      setAdapters(statusResult.adapters)
      setProviderErrors(statusResult.providers)
      setIntegrations(integrationResult.integrations)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, canManage])

  useEffect(() => { void load() }, [load])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => setMessage((current) => (current === value ? null : current)), 7000)
  }, [])

  async function updateStatus(integration: Integration, status: string) {
    if (updatingId === integration.id) return
    setUpdatingId(integration.id)
    try {
      if (!apiMode) {
        localUpdateIntegrationStatus(integration.id, status)
        await load()
        toast(`${integration.name} marked ${status} in local demo storage (no external provider connected).`)
        return
      }
      await apiRequest(`/v1/integrations/${integration.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      await load()
      toast(`${integration.name} marked ${status}. Credential checks still run server-side before any live traffic.`)
    } catch (saveError) {
      setError(errorMessage(saveError))
    } finally {
      setUpdatingId(null)
    }
  }

  function runHealthCheck(integrationId?: string) {
    if (apiMode) {
      void load()
      return
    }
    try {
      const result = localCheckIntegrationHealth(integrationId)
      setIntegrations(result.integrations)
      setActivities(localListIntegrationActivities())
      toast(result.summary)
    } catch (checkError) {
      setError(errorMessage(checkError))
    }
  }

  function retryFailedEvent(eventId: string) {
    if (apiMode) return
    setError(null)
    try {
      const result = localRetryWebhookEvent(eventId)
      setWebhookEvents(result.events)
      setActivities(localListIntegrationActivities())
      toast(`Simulated retry succeeded for ${result.event.eventName} (${result.event.source}).`)
    } catch (retryError) {
      setError(errorMessage(retryError))
    }
  }

  function retryPendingLead(queueId: string) {
    if (apiMode) return
    setError(null)
    try {
      const result = localRetryPendingAssignment(queueId)
      const evalResult = localEvaluateWorkingHoursAssignment()
      setPendingQueue(localListPendingAssignments())
      setWebhookEvents(localListWebhookEvents())
      setActivities(localListIntegrationActivities())
      setAvailabilityInfo({
        autoAssignmentEnabled: evalResult.autoAssignmentEnabled,
        summaryReason: evalResult.summaryReason,
        evaluations: evalResult.evaluations,
      })
      if (result.assigned) {
        setQueueNotice({ kind: 'success', text: result.message })
        toast(result.message)
      } else {
        setQueueNotice({ kind: 'warning', text: result.message })
      }
    } catch (retryError) {
      setError(errorMessage(retryError))
    }
  }

  function retryAllPending() {
    if (apiMode) return
    setError(null)
    try {
      const result = localRetryAllPendingAssignments()
      const evalResult = localEvaluateWorkingHoursAssignment()
      setPendingQueue(result.queue)
      setWebhookEvents(localListWebhookEvents())
      setActivities(localListIntegrationActivities())
      setAvailabilityInfo({
        autoAssignmentEnabled: evalResult.autoAssignmentEnabled,
        summaryReason: evalResult.summaryReason,
        evaluations: evalResult.evaluations,
      })
      const msg = result.assignedCount > 0
        ? `Assigned ${result.assignedCount} pending lead(s) after Working Hours recheck${result.deferredCount > 0 ? ` (${result.deferredCount} still queued)` : ''}.`
        : result.skippedCount > 0
          ? `Prevented duplicate assignment on ${result.skippedCount} already-assigned lead(s).`
          : `No eligible counsellor currently available (${result.deferredCount} lead(s) remain queued).`
      setQueueNotice({ kind: result.assignedCount > 0 ? 'success' : 'warning', text: msg })
      if (result.assignedCount > 0) toast(msg)
    } catch (retryError) {
      setError(errorMessage(retryError))
    }
  }

  const pendingLeadCount = useMemo(
    () => pendingQueue.filter((item) => item.status === 'Pending').length,
    [pendingQueue],
  )

  const filteredEvents = useMemo(() => {
    const needle = eventQuery.trim().toLowerCase()
    return webhookEvents.filter((evt) => {
      const matchesQuery = !needle
        || evt.eventName.toLowerCase().includes(needle)
        || evt.source.toLowerCase().includes(needle)
        || evt.detail.toLowerCase().includes(needle)
      const matchesStatus = eventStatusFilter === 'All' || evt.status === eventStatusFilter
      return matchesQuery && matchesStatus
    })
  }, [webhookEvents, eventQuery, eventStatusFilter])

  return (
    <>
      <PageHeader
        eyebrow="Provider activation"
        title="Integrations"
        description="Adapter status is honest: nothing is marked live until real credentials are configured. The development mocks never deliver messages or place calls."
        actions={<button type="button" className="button button-secondary" onClick={() => void load()}><RefreshCw size={15} />Refresh</button>}
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}
      {loading && <Loading label="Checking providers…" />}

      <div className="campaign-grid">
        {Object.entries(adapters).map(([key, status]) => (
          <div key={key} className="campaign-card">
            <div className="campaign-top">
              <div><h3>{key.replaceAll('_', ' ')}</h3><p>{status.provider}</p></div>
              <Badge value={status.live ? 'active' : status.configured ? 'pending' : 'archived'} />
            </div>
            <p className="muted">{status.detail}</p>
            {providerErrors[key] && <p className="field-hint">{providerErrors[key]}</p>}
          </div>
        ))}
        {Object.keys(adapters).length === 0 && !loading && (
          <div style={{ gridColumn: '1 / -1' }}>
            <EmptyPanel
              title="No adapter status was returned."
              detail="Integration provider checks did not return any configured adapters."
              action={<button type="button" className="button button-secondary button-small" onClick={() => void load()}>Retry check</button>}
            />
          </div>
        )}
      </div>

      <Notice kind="warning">
        Live activation is pending customer credentials and account verification for WhatsApp, telephony, speech AI and
        object storage. Sending through a mock adapter records the attempt but never contacts the student.
      </Notice>

      {canManage && (
        <section className="panel" style={{ marginTop: 16 }} data-testid="integration-health-monitor">
          <div className="section-head">
            <h2><Plug size={18} /> Integration Health Monitor</h2>
            <div className="in-head-actions">
              {!apiMode && (
                <button type="button" className="button button-secondary button-small" onClick={() => runHealthCheck()}>
                  <CheckCircle2 size={14} /> Check All Status
                </button>
              )}
              <button type="button" className="button button-primary button-small" onClick={() => setShowCreate(true)}>Add integration</button>
            </div>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Provider</th>
                  <th>Status</th>
                  <th>Last checked</th>
                  <th>Last sync</th>
                  <th>Last error</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {integrations.map((integration) => (
                  <tr key={integration.id}>
                    <td>
                      <strong>{integration.name}</strong>
                      <span className="lead-phone">{Object.keys(integration.config ?? {}).join(', ') || 'No configuration keys'}</span>
                    </td>
                    <td>{integration.provider}</td>
                    <td>
                      <span className={`sm-pill ${integrationStatusTone(integration.status)}`}>
                        <span className="in-status-dot" />
                        {integration.status}
                      </span>
                    </td>
                    <td>{formatDateTime(integration.lastCheckedAt ?? integration.updatedAt)}</td>
                    <td>{formatDateTime(integration.lastSyncedAt)}</td>
                    <td>{integration.lastError ?? '—'}</td>
                    <td>
                      <div className="in-row-actions">
                        <select
                          className="filter-select"
                          aria-label={`Status for ${integration.name}`}
                          value={integration.status}
                          disabled={updatingId === integration.id}
                          onChange={(event) => void updateStatus(integration, event.target.value)}
                        >
                          <option value="connected">Connected</option>
                          <option value="disconnected">Disconnected</option>
                          <option value="archived">Archived</option>
                          <option value="error">Error</option>
                        </select>
                        {!apiMode && (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => runHealthCheck(integration.id)}
                          >
                            Check Status
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {integrations.length === 0 && !loading && (
              <div style={{ padding: 16 }}>
                <EmptyPanel
                  title="No integrations configured for this organization."
                  detail="Add an integration provider such as WhatsApp, telephony, or Meta Lead Ads to track configuration and health status."
                  action={<button type="button" className="button button-primary button-small" onClick={() => setShowCreate(true)}>Add integration</button>}
                />
              </div>
            )}
          </div>
        </section>
      )}

      {!apiMode && (
        <div className="in-split-grid" style={{ marginTop: 16 }}>
          {/* Webhook Event Logs & Failed Event Retry */}
          <section className="panel" data-testid="webhook-event-logs">
            <div className="section-head">
              <h2><Webhook size={18} /> Webhook Event Logs</h2>
              <span className="muted">{filteredEvents.length} of {webhookEvents.length} events</span>
            </div>

            <div className="in-filter-row">
              <div className="in-search-wrap">
                <Search size={14} className="in-search-icon" aria-hidden="true" />
                <input
                  aria-label="Search webhook events"
                  className="in-search-input"
                  value={eventQuery}
                  onChange={(e) => setEventQuery(e.target.value)}
                  placeholder="Search event, source, or detail..."
                />
              </div>
              <select
                aria-label="Filter webhook events by status"
                className="filter-select"
                value={eventStatusFilter}
                onChange={(e) => setEventStatusFilter(e.target.value as 'All' | LocalWebhookEvent['status'])}
              >
                <option value="All">All Statuses</option>
                <option value="Received">Received</option>
                <option value="Processed">Processed</option>
                <option value="Failed">Failed</option>
              </select>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Event</th>
                    <th>Source</th>
                    <th>Date &amp; Time</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredEvents.map((evt) => (
                    <tr key={evt.id}>
                      <td>
                        <strong>{evt.eventName}</strong>
                        <span className="lead-phone">{evt.detail}</span>
                      </td>
                      <td>{evt.source}</td>
                      <td>{formatDateTime(evt.retriedAt || evt.receivedAt)}</td>
                      <td>
                        <span className={`sm-pill ${webhookStatusTone(evt.status)}`}>{evt.status}</span>
                      </td>
                      <td>
                        {evt.status === 'Failed' ? (
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => retryFailedEvent(evt.id)}
                          >
                            <RotateCcw size={13} /> Retry
                          </button>
                        ) : (
                          <span className="muted">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {filteredEvents.length === 0 && (
                <div style={{ padding: 16 }}>
                  <EmptyPanel
                    title={eventQuery.trim() || eventStatusFilter !== 'All' ? 'No matching webhook events' : 'No webhook events recorded yet'}
                    detail={
                      eventQuery.trim() || eventStatusFilter !== 'All'
                        ? 'No webhook events match your current filters.'
                        : 'Incoming Meta, WhatsApp, and telephony webhook deliveries will appear here.'
                    }
                    action={
                      (eventQuery.trim() || eventStatusFilter !== 'All') ? (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => {
                            setEventQuery('')
                            setEventStatusFilter('All')
                          }}
                        >
                          Clear filters
                        </button>
                      ) : undefined
                    }
                  />
                </div>
              )}
            </div>
          </section>

          {/* Integration Activity Timeline */}
          <section className="panel" data-testid="integration-activity-timeline">
            <div className="section-head">
              <h2><History size={18} /> Integration Activity Timeline</h2>
              <span className="muted">{activities.length} recent</span>
            </div>

            {activities.length === 0 ? (
              <EmptyPanel
                title="No activity recorded yet"
                detail="No demo integration activities recorded yet. Run a health check, retry an event, or simulate a Meta lead to see timeline events."
              />
            ) : (
              <div className="sm-timeline">
                {activities.slice(0, 12).map((act) => (
                  <div key={act.id} className="sm-timeline-item">
                    <div className="sm-timeline-dot" />
                    <div className="sm-timeline-body">
                      <div className="sm-timeline-head">
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <strong>{act.title}</strong>
                          <span className={`sm-pill ${activityTone(act.type)}`}>
                            <Activity size={10} style={{ marginRight: 3 }} aria-hidden="true" />
                            {act.source}
                          </span>
                        </div>
                        <span className="muted">{formatDateTime(act.occurredAt)}</span>
                      </div>
                      <p className="sm-note-text">{act.description}</p>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}

      {!apiMode && (
        <section className="panel" style={{ marginTop: 16 }} data-testid="pending-assignment-queue">
          <div className="section-head">
            <h2><Plug size={18} /> Pending / Unassigned Lead Queue &amp; Working Hours</h2>
            <div className="in-head-actions">
              <span className="muted">
                {pendingLeadCount} pending · {availabilityInfo?.autoAssignmentEnabled ? 'Auto-assignment ON' : 'Manual mode'}
              </span>
              {pendingLeadCount > 0 && (
                <button
                  type="button"
                  className="button button-secondary button-small"
                  onClick={() => retryAllPending()}
                >
                  <RotateCcw size={13} /> Retry All Pending
                </button>
              )}
            </div>
          </div>

          {availabilityInfo && (
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              {availabilityInfo.evaluations.map((ev) => (
                <span key={ev.counsellorId} className={`sm-pill ${availabilityTone(ev.reasonCode)}`} title={ev.reason}>
                  {ev.counsellorName}: {ev.eligible ? `Eligible (${ev.activeLeads} leads)` : ev.reason}
                </span>
              ))}
            </div>
          )}

          {queueNotice && <Notice kind={queueNotice.kind}>{queueNotice.text}</Notice>}

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Lead</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Availability Outcome / Reason</th>
                  <th>Last Checked</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pendingQueue.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.studentName}</strong>
                      <span className="lead-phone">{item.studentCode} · {item.source}</span>
                    </td>
                    <td>{item.phone}</td>
                    <td>
                      <span className={`sm-pill ${item.status === 'Assigned' ? 'sm-pill-green' : 'sm-pill-amber'}`}>
                        {item.status}
                      </span>
                    </td>
                    <td>
                      <span>{item.reason}</span>
                      <span className="lead-phone">
                        Attempts: {item.attempts}
                        {item.assignedCounsellorName ? ` · Assigned to ${item.assignedCounsellorName}` : ''}
                      </span>
                    </td>
                    <td>{formatDateTime(item.lastCheckedAt)}</td>
                    <td>
                      {item.status === 'Pending' ? (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          onClick={() => retryPendingLead(item.id)}
                        >
                          <RotateCcw size={13} /> Retry Assignment
                        </button>
                      ) : (
                        <span className="muted">{item.assignedCounsellorName ?? 'Assigned'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {pendingQueue.length === 0 && (
              <div style={{ padding: 16 }}>
                <EmptyPanel
                  title="No pending leads in queue"
                  detail="No pending or unassigned Meta leads in queue. Leads simulated when all counsellors are offline, on leave, on break, or in manual mode appear here."
                />
              </div>
            )}
          </div>
        </section>
      )}

      <section className="panel" style={{ marginTop: 16 }}>
        <div className="section-head"><h2>Webhook endpoints</h2></div>
        {WEBHOOKS.map((webhook) => (
          <div key={webhook.path} className="preference-row">
            <div><strong>{webhook.label}</strong><span className="muted">{webhook.verify}</span></div>
            <code>{webhook.path}</code>
          </div>
        ))}
        <p className="field-hint">
          Meta and WhatsApp payloads are verified with HMAC-SHA256 using <code>META_APP_SECRET</code>. The telephony
          endpoint requires <code>TELEPHONY_WEBHOOK_SECRET</code>. Unsigned requests are rejected with 401/503 rather than
          trusted.
        </p>
      </section>

      {canManage && <SimulatorPanel apiMode={apiMode} onSuccess={(text) => { toast(text); void load() }} onError={setError} />}

      <IntegrationsExtendedPanels apiMode={apiMode} canManage={canManage} />

      {showCreate && <IntegrationForm apiMode={apiMode} onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); void load(); toast(apiMode ? 'Integration saved. Connect it after supplying credentials.' : 'Integration saved in local demo storage.') }} onError={setError} />}
    </>
  )
}

function IntegrationForm({ apiMode, onClose, onSaved, onError }: {
  apiMode: boolean
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [provider, setProvider] = useState(PROVIDERS[0])
  const [name, setName] = useState('')
  const [config, setConfig] = useState('{\n  "pageId": ""\n}')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (saving) return
    setSaving(true)
    setError(null)
    let parsed: Record<string, unknown>
    try {
      parsed = JSON.parse(config) as Record<string, unknown>
    } catch {
      setError('Configuration must be valid JSON.')
      setSaving(false)
      return
    }
    try {
      if (!apiMode) {
        localCreateIntegration({ provider, name, config: parsed })
        onSaved()
        return
      }
      await apiRequest('/v1/integrations', {
        method: 'POST',
        body: JSON.stringify({ provider, name, config: parsed, status: 'disconnected' }),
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
    <div className="modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="modal" role="dialog" aria-modal="true" aria-label="Add integration">
        <div className="modal-head"><div><h2>Add integration</h2><p>Secrets belong in server environment variables, not in this form.</p></div><button className="icon-button" type="button" onClick={onClose}>×</button></div>
        <div className="modal-body">
          {error && <ErrorNotice message={error} />}
          <div className="field"><label htmlFor="integration-provider">Provider</label>
            <select id="integration-provider" value={provider} onChange={(event) => setProvider(event.target.value)}>
              {PROVIDERS.map((value) => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>
          <div className="field"><label htmlFor="integration-name">Name</label><input id="integration-name" value={name} onChange={(event) => setName(event.target.value)} /></div>
          <div className="field"><label htmlFor="integration-config">Non-secret configuration (JSON)</label>
            <textarea id="integration-config" rows={6} value={config} onChange={(event) => setConfig(event.target.value)} />
          </div>
          <div className="modal-actions">
            <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
            <button type="button" className="button button-primary" disabled={saving || name.trim().length < 2} onClick={() => void submit()}>{saving ? 'Saving…' : 'Save integration'}</button>
          </div>
        </div>
      </section>
    </div>
  )
}

function SimulatorPanel({ apiMode, onSuccess, onError }: { apiMode: boolean; onSuccess: (message: string) => void; onError: (message: string) => void }) {
  const [externalId, setExternalId] = useState(() => `sim-${Date.now()}`)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [city, setCity] = useState('')
  const [sending, setSending] = useState(false)
  const [localResult, setLocalResult] = useState<{ kind: 'success' | 'warning'; text: string } | null>(null)
  const [localError, setLocalError] = useState<string | null>(null)

  async function submit() {
    if (sending) return
    setSending(true)
    setLocalResult(null)
    setLocalError(null)
    try {
      if (apiMode) {
        const result = await apiRequest<{ studentId: string | null; duplicate: boolean }>('/v1/integrations/meta/simulate', {
          method: 'POST',
          body: JSON.stringify({ externalId, fullName, phone, city: city || undefined }),
        })
        onSuccess(result.duplicate
          ? 'Simulated Meta lead matched an existing student (deduplicated).'
          : 'Simulated Meta lead imported through the same path as the real webhook.')
      } else {
        const result = localSimulateMetaLead({ externalId, fullName, phone, city: city || undefined })
        if (result.duplicate) {
          const msg = result.assignedCounsellorName
            ? `Simulated Meta lead matched an existing student (deduplicated). Assigned counsellor: ${result.assignedCounsellorName}.`
            : result.queuedPending
              ? 'Simulated Meta lead matched an existing student already queued in Pending Assignment Queue (deduplicated).'
              : 'Simulated Meta lead matched an existing student (deduplicated).'
          setLocalResult({ kind: 'success', text: msg })
          onSuccess(msg)
        } else if (result.noCounsellorAvailable || !result.assignedCounsellorName) {
          const msg = `Lead created and saved to Pending Assignment Queue: ${result.assignmentReason}`
          setLocalResult({ kind: 'warning', text: msg })
          onSuccess(msg)
        } else {
          const msg = `Simulated Meta lead imported and auto-assigned to ${result.assignedCounsellorName} (Working Hours verified + workload-based assignment).`
          setLocalResult({ kind: 'success', text: msg })
          onSuccess(msg)
        }
      }
      setExternalId(`sim-${Date.now()}`)
      setFullName('')
      setPhone('')
      setCity('')
    } catch (simulateError) {
      const msg = errorMessage(simulateError)
      setLocalError(msg)
      onError(msg)
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="panel" style={{ marginTop: 16 }} data-testid="meta-lead-simulator">
      <div className="section-head"><h2><Send size={18} /> Meta lead simulator (development only)</h2></div>
      <p className="field-hint">Exercises deduplication, consent defaults, and workload-based automatic counsellor assignment in local demo mode.</p>
      {localError && <ErrorNotice message={localError} />}
      {localResult && <Notice kind={localResult.kind}>{localResult.text}</Notice>}
      <div className="form-grid">
        <div className="field"><label htmlFor="sim-external">External lead id</label><input id="sim-external" value={externalId} onChange={(event) => setExternalId(event.target.value)} /></div>
        <div className="field"><label htmlFor="sim-name">Full name</label><input id="sim-name" value={fullName} onChange={(event) => setFullName(event.target.value)} /></div>
        <div className="field"><label htmlFor="sim-phone">Phone</label><input id="sim-phone" value={phone} onChange={(event) => setPhone(event.target.value)} /></div>
        <div className="field"><label htmlFor="sim-city">City</label><input id="sim-city" value={city} onChange={(event) => setCity(event.target.value)} /></div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-primary" disabled={sending || fullName.trim().length < 2 || phone.trim().length < 6} onClick={() => void submit()}>{sending ? 'Importing…' : 'Simulate lead'}</button>
      </div>
    </section>
  )
}

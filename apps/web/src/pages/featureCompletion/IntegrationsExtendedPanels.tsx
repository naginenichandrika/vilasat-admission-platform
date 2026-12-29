import { useCallback, useEffect, useState } from 'react'
import { Check, CloudUpload, MessageSquareText, Plus, RefreshCw, RotateCcw, Save, Send, X } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { Badge, EmptyPanel, ErrorNotice, Loading, Notice, errorMessage, formatDateTime } from '../common'
import type { CrmSyncJob, CrmSyncResponse, WhatsAppTemplateRow } from './featureCompletionModel'

interface StudentOption {
  id: string
  fullName: string
  phone: string
  status: string
}

const JOB_STATUSES = ['all', 'pending', 'processing', 'success', 'failed'] as const
const TEMPLATE_STATUSES = ['all', 'draft', 'approved', 'rejected'] as const

function TemplateForm({
  editing,
  onClose,
  onSaved,
}: {
  editing: WhatsAppTemplateRow | null
  onClose: () => void
  onSaved: (message: string) => void | Promise<void>
}) {
  const [name, setName] = useState(editing?.name ?? '')
  const [language, setLanguage] = useState(editing?.language ?? 'en')
  const [category, setCategory] = useState<WhatsAppTemplateRow['category']>(editing?.category ?? 'utility')
  const [providerTemplateName, setProviderTemplateName] = useState(editing?.providerTemplateName ?? '')
  const [body, setBody] = useState(editing?.body ?? '')
  const [mediaUrl, setMediaUrl] = useState(editing?.mediaUrl ?? '')
  const [variables, setVariables] = useState((editing?.variables ?? []).join(', '))
  const [status, setStatus] = useState<WhatsAppTemplateRow['status']>(editing?.status ?? 'draft')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (name.trim().length < 2) {
      setError('Template name is required (at least 2 characters).')
      return
    }
    if (body.trim().length < 2) {
      setError('Template body is required (at least 2 characters).')
      return
    }
    if (mediaUrl.trim()) {
      try {
        const parsed = new URL(mediaUrl.trim())
        if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error('bad protocol')
      } catch {
        setError('Media URL must be a valid http(s) link or left blank.')
        return
      }
    }
    setSaving(true)
    setError(null)
    try {
      const payload = {
        name: name.trim(),
        language: language.trim() || 'en',
        category,
        providerTemplateName: providerTemplateName.trim() || undefined,
        body: body.trim(),
        mediaUrl: mediaUrl.trim(),
        variables: variables.split(/[,\n]/).map((item) => item.trim()).filter(Boolean),
        status,
      }
      if (editing) {
        await apiRequest(`/v1/whatsapp/templates/${editing.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        })
      } else {
        await apiRequest('/v1/whatsapp/templates', {
          method: 'POST',
          body: JSON.stringify(payload),
        })
      }
      await onSaved(editing ? 'WhatsApp template updated.' : 'WhatsApp template saved.')
      onClose()
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="setting-card" style={{ marginTop: 12 }} data-testid="whatsapp-template-form">
      <div className="section-head">
        <h3>{editing ? `Edit template — ${editing.name}` : 'New WhatsApp message template'}</h3>
        <button type="button" className="button button-secondary button-small" onClick={onClose} disabled={saving}>
          <X size={13} /> Close
        </button>
      </div>
      {error && <ErrorNotice message={error} />}
      <div className="form-grid">
        <div className="field">
          <label htmlFor="wa-template-name">Name *</label>
          <input id="wa-template-name" value={name} onChange={(event) => setName(event.target.value)} placeholder="e.g. Interested follow-up" />
        </div>
        <div className="field">
          <label htmlFor="wa-template-language">Language code</label>
          <input id="wa-template-language" value={language} onChange={(event) => setLanguage(event.target.value)} placeholder="en" />
        </div>
        <div className="field">
          <label htmlFor="wa-template-category">Category</label>
          <select id="wa-template-category" value={category} onChange={(event) => setCategory(event.target.value as WhatsAppTemplateRow['category'])}>
            <option value="utility">Utility</option>
            <option value="marketing">Marketing</option>
            <option value="authentication">Authentication</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="wa-template-provider-name">Provider template name</label>
          <input id="wa-template-provider-name" value={providerTemplateName} onChange={(event) => setProviderTemplateName(event.target.value)} placeholder="Meta-approved template identifier" />
        </div>
        <div className="field">
          <label htmlFor="wa-template-status">Approval status (owner-confirmed)</label>
          <select id="wa-template-status" value={status} onChange={(event) => setStatus(event.target.value as WhatsAppTemplateRow['status'])}>
            <option value="draft">Draft (not usable for automatic sends)</option>
            <option value="approved">Approved by provider (confirmed)</option>
            <option value="rejected">Rejected</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="wa-template-media">Media URL (optional)</label>
          <input id="wa-template-media" value={mediaUrl} onChange={(event) => setMediaUrl(event.target.value)} placeholder="https://…" />
        </div>
        <div className="field full">
          <label htmlFor="wa-template-body">Body *</label>
          <textarea id="wa-template-body" rows={3} value={body} onChange={(event) => setBody(event.target.value)} placeholder="Hi {{1}}, thanks for your interest in {{2}}…" />
        </div>
        <div className="field full">
          <label htmlFor="wa-template-variables">Variables (comma-separated, e.g. 1, 2 or studentName, course)</label>
          <input id="wa-template-variables" value={variables} onChange={(event) => setVariables(event.target.value)} />
        </div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose} disabled={saving}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving} onClick={() => void submit()} data-testid="save-whatsapp-template">
          <Save size={14} /> {saving ? 'Saving…' : editing ? 'Save template' : 'Create template'}
        </button>
      </div>
    </div>
  )
}

/**
 * API-mode integration extensions: CRM lead sync with job history/retries and
 * org-scoped WhatsApp template management. Only mounted for managers/admins
 * (server re-checks CONFIG_ROLES on every mutation/read that needs it).
 */
export function IntegrationsExtendedPanels({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const active = apiMode && canManage

  // CRM sync
  const [jobs, setJobs] = useState<CrmSyncJob[]>([])
  const [jobsFilter, setJobsFilter] = useState<(typeof JOB_STATUSES)[number]>('all')
  const [jobsLoading, setJobsLoading] = useState(false)
  const [jobsError, setJobsError] = useState<string | null>(null)
  const [syncMessage, setSyncMessage] = useState<string | null>(null)
  const [syncingAll, setSyncingAll] = useState(false)
  const [syncingSelected, setSyncingSelected] = useState(false)
  const [students, setStudents] = useState<StudentOption[]>([])
  const [studentsLoading, setStudentsLoading] = useState(false)
  const [studentsError, setStudentsError] = useState<string | null>(null)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [retryingId, setRetryingId] = useState<string | null>(null)

  // WhatsApp templates
  const [templates, setTemplates] = useState<WhatsAppTemplateRow[]>([])
  const [templateFilter, setTemplateFilter] = useState<(typeof TEMPLATE_STATUSES)[number]>('all')
  const [templatesLoading, setTemplatesLoading] = useState(false)
  const [templatesError, setTemplatesError] = useState<string | null>(null)
  const [templateMessage, setTemplateMessage] = useState<string | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [editingTemplate, setEditingTemplate] = useState<WhatsAppTemplateRow | null>(null)
  const [templateBusyId, setTemplateBusyId] = useState<string | null>(null)

  const loadJobs = useCallback(async () => {
    if (!active) return
    setJobsLoading(true)
    setJobsError(null)
    try {
      const params = new URLSearchParams({ limit: '25', status: jobsFilter })
      const result = await apiRequest<{ jobs: CrmSyncJob[] }>(`/v1/integrations/crm/jobs?${params.toString()}`)
      setJobs(result.jobs ?? [])
    } catch (loadError) {
      setJobsError(errorMessage(loadError))
    } finally {
      setJobsLoading(false)
    }
  }, [active, jobsFilter])

  const loadStudents = useCallback(async () => {
    if (!active) return
    setStudentsLoading(true)
    setStudentsError(null)
    try {
      const result = await apiRequest<{ students: StudentOption[] }>('/v1/students?limit=100&status=all')
      setStudents(result.students ?? [])
    } catch (loadError) {
      setStudentsError(errorMessage(loadError))
    } finally {
      setStudentsLoading(false)
    }
  }, [active])

  const loadTemplates = useCallback(async () => {
    if (!active) return
    setTemplatesLoading(true)
    setTemplatesError(null)
    try {
      const params = new URLSearchParams({ limit: '50' })
      if (templateFilter !== 'all') params.set('status', templateFilter)
      const result = await apiRequest<{ templates: WhatsAppTemplateRow[] }>(`/v1/whatsapp/templates?${params.toString()}`)
      setTemplates(result.templates ?? [])
    } catch (loadError) {
      setTemplatesError(errorMessage(loadError))
    } finally {
      setTemplatesLoading(false)
    }
  }, [active, templateFilter])

  useEffect(() => { void loadJobs() }, [loadJobs])
  useEffect(() => { void loadStudents() }, [loadStudents])
  useEffect(() => { void loadTemplates() }, [loadTemplates])

  if (!active) return null

  async function runSync(payload: { all: true } | { studentIds: string[] }) {
    setJobsError(null)
    setSyncMessage(null)
    try {
      const result = await apiRequest<CrmSyncResponse>('/v1/integrations/crm/sync', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setSyncMessage(`${result.queued} job${result.queued === 1 ? '' : 's'} queued via ${result.adapter} (live: ${String(result.live)}). ${result.note}`)
      if ('studentIds' in payload) setSelectedIds([])
      await loadJobs()
    } catch (syncError) {
      setJobsError(errorMessage(syncError))
    }
  }

  async function syncAll() {
    setSyncingAll(true)
    try {
      await runSync({ all: true })
    } finally {
      setSyncingAll(false)
    }
  }

  async function syncSelected() {
    if (selectedIds.length === 0) {
      setJobsError('Select at least one student to sync.')
      return
    }
    setSyncingSelected(true)
    try {
      await runSync({ studentIds: selectedIds })
    } finally {
      setSyncingSelected(false)
    }
  }

  async function retryJob(jobId: string) {
    setRetryingId(jobId)
    setJobsError(null)
    try {
      await apiRequest(`/v1/integrations/crm/jobs/${jobId}/retry`, { method: 'POST', body: JSON.stringify({}) })
      setSyncMessage('CRM sync job reset to pending for retry.')
      await loadJobs()
    } catch (retryError) {
      setJobsError(errorMessage(retryError))
    } finally {
      setRetryingId(null)
    }
  }

  async function setTemplateStatus(template: WhatsAppTemplateRow, status: WhatsAppTemplateRow['status']) {
    setTemplateBusyId(template.id)
    setTemplatesError(null)
    setTemplateMessage(null)
    try {
      await apiRequest(`/v1/whatsapp/templates/${template.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      setTemplateMessage(
        status === 'approved'
          ? `"${template.name}" marked approved (owner-confirmed). Automatic sends still require live WhatsApp credentials.`
          : `"${template.name}" status changed to ${status}.`,
      )
      await loadTemplates()
    } catch (statusError) {
      setTemplatesError(errorMessage(statusError))
    } finally {
      setTemplateBusyId(null)
    }
  }

  function toggleStudent(id: string) {
    setSelectedIds((current) => (current.includes(id) ? current.filter((item) => item !== id) : [...current, id]))
  }

  return (
    <div data-testid="integrations-extended-panels">
      <section className="panel" style={{ marginTop: 16 }} data-testid="crm-sync-panel">
        <div className="section-head">
          <h2><CloudUpload size={18} /> CRM lead sync</h2>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadJobs()} disabled={jobsLoading}>
            <RefreshCw size={14} /> Refresh jobs
          </button>
        </div>
        <p className="field-hint">
          Sync pushes student leads through the configured CRM adapter. New leads are queued automatically only when a
          CRM integration is already connected. Mock mode completes jobs locally and sends nothing externally; live
          mode requires <code>CRM_PROVIDER=webhook</code> plus <code>CRM_WEBHOOK_URL</code> and server credentials.
        </p>
        <div className="in-row-actions" style={{ flexWrap: 'wrap', gap: 8 }}>
          <button type="button" className="button button-primary" disabled={syncingAll} onClick={() => void syncAll()} data-testid="crm-sync-all">
            <Send size={14} /> {syncingAll ? 'Queueing…' : 'Sync all students'}
          </button>
          <button
            type="button"
            className="button button-secondary"
            disabled={syncingSelected || selectedIds.length === 0}
            onClick={() => void syncSelected()}
            data-testid="crm-sync-selected"
          >
            <Send size={14} /> {syncingSelected ? 'Queueing…' : `Sync selected (${selectedIds.length})`}
          </button>
        </div>
        {syncMessage && <Notice kind="info">{syncMessage}</Notice>}
        {jobsError && <ErrorNotice message={jobsError} onRetry={() => void loadJobs()} />}

        <div className="section-head" style={{ marginTop: 12 }}>
          <h3 style={{ margin: 0 }}>Select students to sync</h3>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadStudents()} disabled={studentsLoading}>
            <RefreshCw size={14} /> Reload students
          </button>
        </div>
        {studentsError && <ErrorNotice message={studentsError} onRetry={() => void loadStudents()} />}
        {studentsLoading && <Loading label="Loading students…" />}
        {!studentsLoading && students.length === 0 && !studentsError && (
          <p className="muted" style={{ fontSize: 13 }}>No active students available to sync.</p>
        )}
        {students.length > 0 && (
          <div style={{ maxHeight: 210, overflowY: 'auto', border: '1px solid var(--border, #e2e8f0)', borderRadius: 8, padding: 8 }}>
            {students.map((student) => (
              <label key={student.id} style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '4px 6px', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={selectedIds.includes(student.id)}
                  onChange={() => toggleStudent(student.id)}
                />
                <span><strong>{student.fullName}</strong> <span className="muted">{student.phone} · {student.status}</span></span>
              </label>
            ))}
          </div>
        )}

        <div className="section-head" style={{ marginTop: 16 }}>
          <h3 style={{ margin: 0 }}>CRM sync jobs</h3>
          <select
            aria-label="Filter CRM sync jobs by status"
            className="filter-select"
            value={jobsFilter}
            onChange={(event) => setJobsFilter(event.target.value as (typeof JOB_STATUSES)[number])}
          >
            {JOB_STATUSES.map((status) => <option key={status} value={status}>{status === 'all' ? 'All statuses' : status}</option>)}
          </select>
        </div>
        {jobsLoading && <Loading label="Loading CRM sync jobs…" />}
        {!jobsLoading && jobs.length === 0 && !jobsError && (
          <EmptyPanel title="No CRM sync jobs" detail="Queue a sync to see job status, attempts and errors here." />
        )}
        {jobs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Student</th><th>Status</th><th>Attempts</th><th>Next attempt</th><th>Last error</th><th>External ID</th><th>Updated</th><th>Action</th>
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td><strong>{job.studentName ?? job.studentId}</strong></td>
                    <td><Badge value={job.status} /></td>
                    <td>{job.attempts}</td>
                    <td>{formatDateTime(job.nextAttemptAt)}</td>
                    <td>{job.lastError ?? '—'}</td>
                    <td>{job.externalRecordId ?? '—'}</td>
                    <td>{formatDateTime(job.updatedAt)}</td>
                    <td>
                      {(job.status === 'failed' || job.status === 'success') && (
                        <button
                          type="button"
                          className="button button-secondary button-small"
                          disabled={retryingId === job.id}
                          onClick={() => void retryJob(job.id)}
                        >
                          <RotateCcw size={13} /> {retryingId === job.id ? 'Retrying…' : 'Retry'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="panel" style={{ marginTop: 16 }} data-testid="whatsapp-templates-panel">
        <div className="section-head">
          <h2><MessageSquareText size={18} /> WhatsApp message templates</h2>
          <div className="in-head-actions">
            <select
              aria-label="Filter WhatsApp templates by status"
              className="filter-select"
              value={templateFilter}
              onChange={(event) => setTemplateFilter(event.target.value as (typeof TEMPLATE_STATUSES)[number])}
            >
              {TEMPLATE_STATUSES.map((status) => <option key={status} value={status}>{status === 'all' ? 'All statuses' : status}</option>)}
            </select>
            <button type="button" className="button button-secondary button-small" onClick={() => void loadTemplates()} disabled={templatesLoading}>
              <RefreshCw size={14} /> Refresh
            </button>
            <button
              type="button"
              className="button button-primary button-small"
              onClick={() => { setEditingTemplate(null); setFormOpen(true) }}
              data-testid="new-whatsapp-template"
            >
              <Plus size={14} /> New template
            </button>
          </div>
        </div>
        <p className="field-hint">
          Templates are scoped to your organization. <strong>Approved</strong> means the owner confirmed provider
          approval; draft or rejected templates are blocked from automatic sends. Live delivery also requires WhatsApp
          Cloud API credentials on the server.
        </p>
        {templateMessage && <Notice kind="success">{templateMessage}</Notice>}
        {templatesError && <ErrorNotice message={templatesError} onRetry={() => void loadTemplates()} />}

        {formOpen && (
          <TemplateForm
            editing={editingTemplate}
            onClose={() => { setFormOpen(false); setEditingTemplate(null) }}
            onSaved={async (message) => {
              setTemplatesError(null)
              setTemplateMessage(message)
              await loadTemplates()
            }}
          />
        )}

        {templatesLoading && <Loading label="Loading WhatsApp templates…" />}
        {!templatesLoading && templates.length === 0 && !templatesError && (
          <EmptyPanel title="No WhatsApp templates" detail="Create a template and mark it approved once Meta approves it." />
        )}
        {templates.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Template</th><th>Category</th><th>Provider name</th><th>Body</th><th>Status</th><th>Updated</th><th>Actions</th></tr>
              </thead>
              <tbody>
                {templates.map((template) => {
                  const busy = templateBusyId === template.id
                  return (
                    <tr key={template.id}>
                      <td>
                        <strong>{template.name}</strong>
                        <span className="lead-phone">{template.language}{template.variables.length > 0 ? ` · vars: ${template.variables.join(', ')}` : ''}</span>
                      </td>
                      <td>{template.category}</td>
                      <td>{template.providerTemplateName ?? '—'}</td>
                      <td style={{ maxWidth: 280 }}>{template.body}</td>
                      <td><Badge value={template.status} /></td>
                      <td>{formatDateTime(template.updatedAt)}</td>
                      <td>
                        <div className="in-row-actions" style={{ flexWrap: 'wrap', gap: 6 }}>
                          <button
                            type="button"
                            className="button button-secondary button-small"
                            onClick={() => { setEditingTemplate(template); setFormOpen(true) }}
                          >
                            Edit
                          </button>
                          {template.status !== 'approved' && (
                            <button
                              type="button"
                              className="button button-primary button-small"
                              disabled={busy}
                              onClick={() => void setTemplateStatus(template, 'approved')}
                            >
                              <Check size={13} /> Approve
                            </button>
                          )}
                          {template.status !== 'draft' && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={busy}
                              onClick={() => void setTemplateStatus(template, 'draft')}
                            >
                              Move to draft
                            </button>
                          )}
                          {template.status !== 'rejected' && (
                            <button
                              type="button"
                              className="button button-secondary button-small"
                              disabled={busy}
                              onClick={() => void setTemplateStatus(template, 'rejected')}
                            >
                              Reject
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}

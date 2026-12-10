import { useCallback, useEffect, useState } from 'react'
import { Plug, RefreshCw, Send } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  ApiRequired, Badge, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDateTime,
} from './common'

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

export function IntegrationsPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [adapters, setAdapters] = useState<Record<string, AdapterStatus>>({})
  const [providerErrors, setProviderErrors] = useState<Record<string, string | null>>({})
  const [integrations, setIntegrations] = useState<Integration[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [message, setMessage] = useState<string | null>(null)
  const [showCreate, setShowCreate] = useState(false)

  const load = useCallback(async () => {
    if (!apiMode) return
    setLoading(true)
    setError(null)
    try {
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
    window.setTimeout(() => setMessage(null), 7000)
  }, [])

  async function updateStatus(integration: Integration, status: string) {
    try {
      await apiRequest(`/v1/integrations/${integration.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      })
      await load()
      toast(`${integration.name} marked ${status}. Credential checks still run server-side before any live traffic.`)
    } catch (saveError) {
      setError(errorMessage(saveError))
    }
  }

  if (!apiMode) return <><PageHeader eyebrow="Provider activation" title="Integrations" description="Adapter status and webhook configuration." /><ApiRequired /></>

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
        {Object.keys(adapters).length === 0 && !loading && <p className="muted">No adapter status was returned.</p>}
      </div>

      <Notice kind="warning">
        Live activation is pending customer credentials and account verification for WhatsApp, telephony, speech AI and
        object storage. Sending through a mock adapter records the attempt but never contacts the student.
      </Notice>

      {canManage && (
        <section className="panel" style={{ marginTop: 16 }}>
          <div className="section-head">
            <h2><Plug size={18} /> Organization integrations</h2>
            <button type="button" className="button button-primary button-small" onClick={() => setShowCreate(true)}>Add integration</button>
          </div>
          <div className="table-wrap">
            <table>
              <thead><tr><th>Name</th><th>Provider</th><th>Status</th><th>Last sync</th><th>Last error</th><th></th></tr></thead>
              <tbody>
                {integrations.map((integration) => (
                  <tr key={integration.id}>
                    <td><strong>{integration.name}</strong><span className="lead-phone">{Object.keys(integration.config ?? {}).join(', ') || 'No configuration keys'}</span></td>
                    <td>{integration.provider}</td>
                    <td><Badge value={integration.status} /></td>
                    <td>{formatDateTime(integration.lastSyncedAt)}</td>
                    <td>{integration.lastError ?? '—'}</td>
                    <td>
                      <select className="filter-select" aria-label={`Status for ${integration.name}`} value={integration.status} onChange={(event) => void updateStatus(integration, event.target.value)}>
                        <option value="disconnected">disconnected</option>
                        <option value="connected">connected</option>
                        <option value="error">error</option>
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {integrations.length === 0 && !loading && <p className="muted" style={{ padding: 16 }}>No integrations configured for this organization.</p>}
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

      {canManage && <SimulatorPanel onSuccess={(text) => { toast(text); void load() }} onError={setError} />}

      {showCreate && <IntegrationForm onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); void load(); toast('Integration saved. Connect it after supplying credentials.') }} onError={setError} />}
    </>
  )
}

function IntegrationForm({ onClose, onSaved, onError }: {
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

function SimulatorPanel({ onSuccess, onError }: { onSuccess: (message: string) => void; onError: (message: string) => void }) {
  const [externalId, setExternalId] = useState(() => `sim-${Date.now()}`)
  const [fullName, setFullName] = useState('')
  const [phone, setPhone] = useState('')
  const [city, setCity] = useState('')
  const [sending, setSending] = useState(false)

  async function submit() {
    setSending(true)
    try {
      const result = await apiRequest<{ studentId: string | null; duplicate: boolean }>('/v1/integrations/meta/simulate', {
        method: 'POST',
        body: JSON.stringify({ externalId, fullName, phone, city: city || undefined }),
      })
      onSuccess(result.duplicate ? 'Simulated Meta lead matched an existing student (deduplicated).' : 'Simulated Meta lead imported through the same path as the real webhook.')
      setExternalId(`sim-${Date.now()}`)
      setFullName('')
      setPhone('')
    } catch (simulateError) {
      onError(errorMessage(simulateError))
    } finally {
      setSending(false)
    }
  }

  return (
    <section className="panel" style={{ marginTop: 16 }}>
      <div className="section-head"><h2><Send size={18} /> Meta lead simulator (development only)</h2></div>
      <p className="field-hint">Exercises deduplication, consent defaults and automatic assignment without a Meta app. Disabled in production.</p>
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

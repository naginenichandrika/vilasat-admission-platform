import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Bell, CheckCheck, RefreshCw } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { Dialog, EmptyPanel, ErrorNotice, Loading, errorMessage, formatDateTime } from '../common'
import { notificationTone, type NotificationRow } from './featureCompletionModel'

const POLL_INTERVAL_MS = 30_000
const toneClass = (tone: string) => (tone.startsWith('badge-') ? `badge ${tone}` : 'badge badge-gray')

/**
 * API-mode in-app notification bell. Polls unread notifications, shows a
 * badge count, opens a dialog to mark individual notifications read or all
 * read at once, and surfaces a toast when new notifications arrive. Hidden in
 * local demo mode.
 */
export function NotificationsBell({
  apiMode,
  onNotify,
}: {
  apiMode: boolean
  onNotify?: (message: string) => void
}) {
  const [unread, setUnread] = useState(0)
  const [items, setItems] = useState<NotificationRow[]>([])
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [markingAll, setMarkingAll] = useState(false)
  const notifyRef = useRef(onNotify)
  notifyRef.current = onNotify
  const knownIdsRef = useRef<Set<string> | null>(null)

  const fetchUnread = useCallback(async (background: boolean) => {
    if (!apiMode) return
    try {
      const result = await apiRequest<{ notifications: NotificationRow[]; unread: number }>(
        '/v1/notifications?unread=true&limit=20',
      )
      const next = result.notifications ?? []
      const known = knownIdsRef.current
      if (background && known) {
        const fresh = next.find((item) => !known.has(item.id))
        if (fresh) notifyRef.current?.(`New notification: ${fresh.title}`)
      }
      knownIdsRef.current = new Set(next.map((item) => item.id))
      setUnread(Number(result.unread ?? next.length))
    } catch {
      // Background polling is best-effort; the dialog shows errors on demand.
    }
  }, [apiMode])

  useEffect(() => {
    if (!apiMode) return
    void fetchUnread(false)
    const timer = window.setInterval(() => { void fetchUnread(true) }, POLL_INTERVAL_MS)
    return () => window.clearInterval(timer)
  }, [apiMode, fetchUnread])

  const loadList = useCallback(async () => {
    if (!apiMode) return
    setLoading(true)
    setError(null)
    try {
      const result = await apiRequest<{ notifications: NotificationRow[]; unread: number }>(
        '/v1/notifications?limit=30',
      )
      setItems(result.notifications ?? [])
      setUnread(Number(result.unread ?? 0))
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode])

  useEffect(() => {
    if (open && apiMode) void loadList()
  }, [open, apiMode, loadList])

  const unreadItems = useMemo(() => items.filter((item) => !item.readAt), [items])

  if (!apiMode) return null

  async function markRead(id: string) {
    setBusyId(id)
    setError(null)
    try {
      await apiRequest(`/v1/notifications/${id}/read`, { method: 'PATCH', body: JSON.stringify({ read: true }) })
      await loadList()
      void fetchUnread(false)
    } catch (markError) {
      setError(errorMessage(markError))
    } finally {
      setBusyId(null)
    }
  }

  async function markAllRead() {
    setMarkingAll(true)
    setError(null)
    try {
      await apiRequest('/v1/notifications/read-all', { method: 'POST', body: JSON.stringify({}) })
      await loadList()
      void fetchUnread(false)
    } catch (markError) {
      setError(errorMessage(markError))
    } finally {
      setMarkingAll(false)
    }
  }

  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'}
        title={unread > 0 ? `${unread} unread notification${unread === 1 ? '' : 's'}` : 'Notifications'}
        onClick={() => setOpen(true)}
        data-testid="notifications-bell"
        style={{ position: 'relative' }}
      >
        <Bell size={17} />
        {unread > 0 && (
          <span
            data-testid="notifications-badge"
            style={{
              position: 'absolute',
              top: -4,
              right: -4,
              minWidth: 16,
              height: 16,
              padding: '0 4px',
              borderRadius: 999,
              background: '#dc2626',
              color: '#fff',
              fontSize: 10,
              fontWeight: 700,
              lineHeight: '16px',
              textAlign: 'center',
            }}
          >
            {unread > 99 ? '99+' : unread}
          </span>
        )}
      </button>

      {open && (
        <Dialog
          title="Notifications"
          subtitle="Reassignment requests, report runs and integration alerts for your organization."
          onClose={() => setOpen(false)}
        >
          <div className="in-row-actions" style={{ justifyContent: 'space-between', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
            <span className="muted" style={{ fontSize: 13 }}>
              {unread} unread · {items.length} shown
            </span>
            <div className="in-row-actions">
              <button type="button" className="button button-secondary button-small" onClick={() => void loadList()} disabled={loading}>
                <RefreshCw size={14} /> Refresh
              </button>
              <button
                type="button"
                className="button button-primary button-small"
                onClick={() => void markAllRead()}
                disabled={markingAll || unreadItems.length === 0}
                data-testid="notifications-mark-all-read"
              >
                <CheckCheck size={14} /> {markingAll ? 'Marking…' : 'Mark all read'}
              </button>
            </div>
          </div>
          {error && <ErrorNotice message={error} onRetry={() => void loadList()} />}
          {loading && <Loading label="Loading notifications…" />}
          {!loading && items.length === 0 && !error && (
            <EmptyPanel title="No notifications" detail="You are all caught up. New alerts from reassignment or scheduled reports will appear here." />
          )}
          {items.length > 0 && (
            <div className="sm-list-rows">
              {items.map((item) => {
                const isUnread = !item.readAt
                const busy = busyId === item.id
                return (
                  <div
                    key={item.id}
                    className="sm-list-row"
                    data-testid={`notification-row-${item.id}`}
                    style={{ alignItems: 'flex-start', gap: 10, opacity: isUnread ? 1 : 0.72 }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                        {isUnread && <span aria-label="Unread" style={{ width: 8, height: 8, borderRadius: 999, background: '#2563eb', display: 'inline-block' }} />}
                        <span className={toneClass(notificationTone(item.type))}>{item.type.replaceAll('_', ' ')}</span>
                        <strong>{item.title}</strong>
                      </div>
                      <p className="sm-note-text" style={{ margin: '4px 0 0' }}>{item.body}</p>
                      <span className="muted" style={{ fontSize: 11 }}>{formatDateTime(item.createdAt)}</span>
                    </div>
                    {isUnread && (
                      <button
                        type="button"
                        className="button button-secondary button-small"
                        disabled={busy}
                        onClick={() => void markRead(item.id)}
                      >
                        {busy ? 'Marking…' : 'Mark read'}
                      </button>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </Dialog>
      )}
    </>
  )
}

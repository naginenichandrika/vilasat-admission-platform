import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  AlertTriangle,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  Edit3,
  Filter,
  Globe,
  GraduationCap,
  Info,
  Mail,
  Megaphone,
  MessageSquare,
  MoreHorizontal,
  PauseCircle,
  PhoneCall,
  Play,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react'
import { Dialog, EmptyPanel, ErrorNotice } from './common'
import { CampaignInterestPanel } from './featureCompletion/CampaignInterestPanel'
import {
  CAMPAIGN_SOURCES,
  CAMPAIGN_STATUSES,
  CAMPAIGN_TYPES,
  computeLeadConversionFunnel,
  deriveScheduleStatus,
  formatCampaignDate,
  formatCallingTime,
  localDeleteCampaignSchedule,
  localListCampaignSchedules,
  localSaveCampaignSchedule,
  validateCampaignDraft,
  validateCampaignSchedule,
  type Campaign,
  type CampaignDraftInput,
  type CampaignFormErrors,
  type CampaignSchedule,
  type CampaignScheduleErrors,
  type CampaignScheduleStatus,
  type CampaignStatus,
  type CampaignType,
} from './campaignsModel'

function makeCampaignId(): string {
  return `ca-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

function statusPillClass(status: CampaignStatus): string {
  if (status === 'Active') return 'cp-status-active'
  if (status === 'Completed') return 'cp-status-completed'
  if (status === 'Paused') return 'cp-status-paused'
  return 'cp-status-draft'
}

function CampaignRowIcon({ campaign }: { campaign: Campaign }) {
  const lower = campaign.name.toLowerCase()
  if (lower.includes('engineering')) {
    return (
      <span className="cp-row-icon cp-row-icon-blue" aria-hidden="true">
        <GraduationCap size={17} />
      </span>
    )
  }
  if (lower.includes('abroad') || lower.includes('global')) {
    return (
      <span className="cp-row-icon cp-row-icon-green" aria-hidden="true">
        <Globe size={17} />
      </span>
    )
  }
  if (campaign.campaignType === 'WhatsApp Campaign') {
    return (
      <span className="cp-row-icon cp-row-icon-green" aria-hidden="true">
        <MessageSquare size={17} />
      </span>
    )
  }
  if (campaign.campaignType === 'Email Campaign') {
    return (
      <span className="cp-row-icon cp-row-icon-blue" aria-hidden="true">
        <Mail size={17} />
      </span>
    )
  }
  return (
    <span className="cp-row-icon cp-row-icon-purple" aria-hidden="true">
      <PhoneCall size={17} />
    </span>
  )
}

function MiniSparkline({ stroke }: { stroke: string }) {
  return (
    <svg className="cp-sparkline" viewBox="0 0 80 28" aria-hidden="true">
      <path
        d="M2 22 C14 22, 18 10, 28 13 C38 16, 42 25, 52 16 C60 8, 68 4, 78 6"
        fill="none"
        stroke={stroke}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  )
}

export function CampaignsPage({
  campaigns,
  eligibleCount,
  onNew,
  onUpdate,
  onStatusChange,
  onDelete,
  onRun,
  onNotify,
  apiMode,
  canManage,
}: {
  campaigns: Campaign[]
  eligibleCount: number
  onNew: () => void
  onUpdate: (campaign: Campaign) => void
  onStatusChange: (id: string, status: CampaignStatus) => void
  onDelete: (id: string) => void
  onRun: (campaign: Campaign) => void
  onNotify: (message: string) => void
  apiMode?: boolean
  canManage?: boolean
}) {
  const [searchQuery, setSearchQuery] = useState('')
  const [statusFilter, setStatusFilter] = useState<'All' | CampaignStatus>('All')
  const [typeFilter, setTypeFilter] = useState<'All' | CampaignType>('All')
  const [viewingCampaign, setViewingCampaign] = useState<Campaign | null>(null)
  const [editingCampaign, setEditingCampaign] = useState<Campaign | null>(null)
  const [deletingCampaign, setDeletingCampaign] = useState<Campaign | null>(null)
  const [openMenuId, setOpenMenuId] = useState<string | null>(null)

  useEffect(() => {
    if (!openMenuId) return
    const closeMenu = () => setOpenMenuId(null)
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpenMenuId(null)
    }
    window.addEventListener('click', closeMenu)
    window.addEventListener('keydown', onKeyDown)
    return () => {
      window.removeEventListener('click', closeMenu)
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [openMenuId])

  const counts = useMemo(() => ({
    total: campaigns.length,
    active: campaigns.filter((c) => c.status === 'Active').length,
    completed: campaigns.filter((c) => c.status === 'Completed').length,
    paused: campaigns.filter((c) => c.status === 'Paused').length,
  }), [campaigns])

  const filteredCampaigns = useMemo(() => {
    const needle = searchQuery.trim().toLowerCase()
    return campaigns.filter((campaign) => {
      const matchesSearch = !needle
        || campaign.name.toLowerCase().includes(needle)
        || campaign.description.toLowerCase().includes(needle)
        || campaign.source.toLowerCase().includes(needle)
      const matchesStatus = statusFilter === 'All' || campaign.status === statusFilter
      const matchesType = typeFilter === 'All' || campaign.campaignType === typeFilter
      return matchesSearch && matchesStatus && matchesType
    })
  }, [campaigns, searchQuery, statusFilter, typeFilter])

  const hasActiveFilters = Boolean(
    searchQuery.trim() || statusFilter !== 'All' || typeFilter !== 'All',
  )

  const currentViewed = viewingCampaign
    ? campaigns.find((c) => c.id === viewingCampaign.id) ?? null
    : null

  const funnelData = useMemo(
    () => computeLeadConversionFunnel(filteredCampaigns),
    [filteredCampaigns],
  )

  const [schedules, setSchedules] = useState<CampaignSchedule[]>(() => localListCampaignSchedules(campaigns))
  const [editingScheduleId, setEditingScheduleId] = useState<string | null>(null)
  const [schedCampaignId, setSchedCampaignId] = useState(() => campaigns[0]?.id ?? '')
  const [schedStartDate, setSchedStartDate] = useState(() => new Date().toISOString().slice(0, 10))
  const [schedEndDate, setSchedEndDate] = useState(() => new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10))
  const [schedCallStart, setSchedCallStart] = useState('09:00')
  const [schedCallEnd, setSchedCallEnd] = useState('18:00')
  const [schedStatus, setSchedStatus] = useState<CampaignScheduleStatus>('Active')
  const [schedErrors, setSchedErrors] = useState<CampaignScheduleErrors>({})

  useEffect(() => {
    if (!schedCampaignId && campaigns.length > 0) {
      setSchedCampaignId(campaigns[0].id)
    }
  }, [campaigns, schedCampaignId])

  function resetSchedulerForm() {
    setEditingScheduleId(null)
    setSchedCampaignId(campaigns[0]?.id ?? '')
    const today = new Date().toISOString().slice(0, 10)
    const twoWeeks = new Date(Date.now() + 14 * 86_400_000).toISOString().slice(0, 10)
    setSchedStartDate(today)
    setSchedEndDate(twoWeeks)
    setSchedCallStart('09:00')
    setSchedCallEnd('18:00')
    setSchedStatus(deriveScheduleStatus(today, twoWeeks))
    setSchedErrors({})
  }

  function startEditSchedule(schedule: CampaignSchedule) {
    setEditingScheduleId(schedule.id)
    setSchedCampaignId(schedule.campaignId)
    setSchedStartDate(schedule.startDate)
    setSchedEndDate(schedule.endDate)
    setSchedCallStart(schedule.callingStartTime)
    setSchedCallEnd(schedule.callingEndTime)
    setSchedStatus(schedule.status)
    setSchedErrors({})
  }

  function handleSaveSchedule(event: FormEvent) {
    event.preventDefault()
    const matchedCampaign = campaigns.find((c) => c.id === schedCampaignId)
    const payload = {
      id: editingScheduleId ?? undefined,
      campaignId: schedCampaignId,
      campaignName: matchedCampaign?.name ?? schedules.find((s) => s.id === editingScheduleId)?.campaignName ?? 'Campaign',
      startDate: schedStartDate,
      endDate: schedEndDate,
      callingStartTime: schedCallStart,
      callingEndTime: schedCallEnd,
      status: schedStatus,
    }
    const validation = validateCampaignSchedule(payload)
    if (Object.keys(validation).length > 0) {
      setSchedErrors(validation)
      return
    }
    const updated = localSaveCampaignSchedule(campaigns, payload)
    setSchedules(updated)
    onNotify(editingScheduleId ? 'Campaign schedule updated.' : 'Campaign schedule saved.')
    resetSchedulerForm()
  }

  function handleDeleteSchedule(schedule: CampaignSchedule) {
    if (!window.confirm(`Delete schedule for "${schedule.campaignName}"?`)) return
    const updated = localDeleteCampaignSchedule(campaigns, schedule.id)
    setSchedules(updated)
    if (editingScheduleId === schedule.id) resetSchedulerForm()
    onNotify(`Schedule removed for "${schedule.campaignName}".`)
  }

  function clearFilters() {
    setSearchQuery('')
    setStatusFilter('All')
    setTypeFilter('All')
  }

  function handleStatusChange(campaign: Campaign, nextStatus: CampaignStatus) {
    setOpenMenuId(null)
    onStatusChange(campaign.id, nextStatus)
    onNotify(`"${campaign.name}" status updated to ${nextStatus}.`)
  }

  return (
    <div className="cp-page">
      {/* Page Header */}
      <header className="cp-header">
        <div className="cp-title-wrap">
          <div className="cp-title-icon" aria-hidden="true">
            <Megaphone size={23} />
          </div>
          <div>
            <h1 className="cp-title">Campaigns</h1>
            <p className="cp-subtitle">
              Manage your AI calling campaigns and track performance
            </p>
          </div>
        </div>
      </header>

      <CampaignInterestPanel apiMode={Boolean(apiMode)} canManage={Boolean(canManage)} />

      {/* 4 Dynamic Dashboard Summary Cards */}
      <section className="cp-kpi-grid" aria-label="Campaign dashboard metrics">
        <button
          type="button"
          className={`cp-kpi-card cp-kpi-purple ${statusFilter === 'All' ? '' : ''}`}
          onClick={() => setStatusFilter('All')}
        >
          <span className="cp-kpi-icon cp-kpi-icon-purple">
            <Megaphone size={20} />
          </span>
          <span className="cp-kpi-body">
            <strong className="cp-kpi-value" data-testid="kpi-total-campaigns">{counts.total}</strong>
            <span className="cp-kpi-label">Total Campaigns</span>
          </span>
          <MiniSparkline stroke="#7c3aed" />
        </button>

        <button
          type="button"
          className={`cp-kpi-card cp-kpi-green ${statusFilter === 'Active' ? 'cp-kpi-selected' : ''}`}
          onClick={() => setStatusFilter((prev) => (prev === 'Active' ? 'All' : 'Active'))}
        >
          <span className="cp-kpi-icon cp-kpi-icon-green">
            <Play size={20} />
          </span>
          <span className="cp-kpi-body">
            <strong className="cp-kpi-value" data-testid="kpi-active-campaigns">{counts.active}</strong>
            <span className="cp-kpi-label">Active Campaigns</span>
          </span>
          <MiniSparkline stroke="#16a34a" />
        </button>

        <button
          type="button"
          className={`cp-kpi-card cp-kpi-blue ${statusFilter === 'Completed' ? 'cp-kpi-selected' : ''}`}
          onClick={() => setStatusFilter((prev) => (prev === 'Completed' ? 'All' : 'Completed'))}
        >
          <span className="cp-kpi-icon cp-kpi-icon-blue">
            <CheckCircle2 size={20} />
          </span>
          <span className="cp-kpi-body">
            <strong className="cp-kpi-value" data-testid="kpi-completed-campaigns">{counts.completed}</strong>
            <span className="cp-kpi-label">Completed Campaigns</span>
          </span>
          <MiniSparkline stroke="#2563eb" />
        </button>

        <button
          type="button"
          className={`cp-kpi-card cp-kpi-amber ${statusFilter === 'Paused' ? 'cp-kpi-selected' : ''}`}
          onClick={() => setStatusFilter((prev) => (prev === 'Paused' ? 'All' : 'Paused'))}
        >
          <span className="cp-kpi-icon cp-kpi-icon-amber">
            <PauseCircle size={20} />
          </span>
          <span className="cp-kpi-body">
            <strong className="cp-kpi-value" data-testid="kpi-paused-campaigns">{counts.paused}</strong>
            <span className="cp-kpi-label">Paused Campaigns</span>
          </span>
          <MiniSparkline stroke="#ea580c" />
        </button>
      </section>

      {/* Toolbar: Search & Combined Filters */}
      <section className="cp-toolbar" aria-label="Search and filter campaigns">
        <div className="cp-toolbar-left">
          <button type="button" className="cp-btn cp-btn-primary" onClick={onNew}>
            <Plus size={16} />
            <span>New Campaign</span>
          </button>
          <span className="cp-result-count" data-testid="campaigns-result-count">
            Showing <strong>{filteredCampaigns.length}</strong> of <strong>{campaigns.length}</strong> campaign{campaigns.length === 1 ? '' : 's'}
          </span>
        </div>

        <div className="cp-toolbar-right">
          <div className="cp-search-wrap">
            <Search size={15} className="cp-search-icon" aria-hidden="true" />
            <input
              aria-label="Search campaigns"
              className="cp-search-input"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder="Search campaigns..."
            />
            {searchQuery && (
              <button
                type="button"
                className="cp-search-clear"
                aria-label="Clear campaign search"
                onClick={() => setSearchQuery('')}
              >
                <X size={14} />
              </button>
            )}
          </div>

          <select
            aria-label="Filter by status"
            className="cp-filter-select"
            value={statusFilter}
            onChange={(event) => setStatusFilter(event.target.value as 'All' | CampaignStatus)}
          >
            <option value="All">All Status</option>
            {CAMPAIGN_STATUSES.map((st) => (
              <option key={st} value={st}>{st}</option>
            ))}
          </select>

          <select
            aria-label="Filter by campaign type"
            className="cp-filter-select"
            value={typeFilter}
            onChange={(event) => setTypeFilter(event.target.value as 'All' | CampaignType)}
          >
            <option value="All">All Types</option>
            {CAMPAIGN_TYPES.map((type) => (
              <option key={type} value={type}>{type}</option>
            ))}
          </select>

          <button type="button" className="cp-btn cp-btn-outline" onClick={clearFilters}>
            <RotateCcw size={14} />
            <span>Clear Filters</span>
          </button>
        </div>
      </section>

      {/* Campaign List Table */}
      <section className="cp-table-card">
        <div className="cp-table-wrap">
          <table className="cp-table">
            <thead>
              <tr>
                <th>Campaign Name</th>
                <th>Campaign Type</th>
                <th>Start Date</th>
                <th>End Date</th>
                <th>Status</th>
                <th>Total Leads</th>
                <th className="cp-col-actions">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredCampaigns.map((campaign) => {
                const isMenuOpen = openMenuId === campaign.id
                return (
                  <tr
                    key={campaign.id}
                    className="cp-table-row"
                    onClick={() => setViewingCampaign(campaign)}
                  >
                    <td>
                      <div className="cp-name-cell">
                        <CampaignRowIcon campaign={campaign} />
                        <div className="cp-name-copy">
                          <span className="cp-name-text">{campaign.name}</span>
                          <span className="cp-name-sub">{campaign.description}</span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="cp-type-pill">{campaign.campaignType}</span>
                    </td>
                    <td className="cp-date-cell">
                      <span>
                        <Calendar size={13} aria-hidden="true" />
                        {formatCampaignDate(campaign.startDate)}
                      </span>
                    </td>
                    <td className="cp-date-cell">
                      <span>
                        <Calendar size={13} aria-hidden="true" />
                        {formatCampaignDate(campaign.endDate)}
                      </span>
                    </td>
                    <td>
                      <span className={`cp-status-pill ${statusPillClass(campaign.status)}`}>
                        <span className="cp-status-dot" />
                        {campaign.status}
                      </span>
                    </td>
                    <td>
                      <div className="cp-leads-cell">
                        <strong>{campaign.totalLeads}</strong>
                        {campaign.targetLeads > 0 && (
                          <span className="cp-target-hint">Target: {campaign.targetLeads}</span>
                        )}
                      </div>
                    </td>
                    <td className="cp-col-actions" onClick={(event) => event.stopPropagation()}>
                      <div className="cp-action-group">
                        <button
                          type="button"
                          className="cp-btn-row"
                          onClick={() => setViewingCampaign(campaign)}
                        >
                          View
                        </button>
                        <button
                          type="button"
                          className="cp-btn-row"
                          onClick={() => setEditingCampaign(campaign)}
                        >
                          Edit
                        </button>
                        <div className="sm-menu-anchor">
                          <button
                            type="button"
                            className="sm-dots-btn"
                            aria-label={`More actions for ${campaign.name}`}
                            aria-expanded={isMenuOpen}
                            onClick={(event) => {
                              event.stopPropagation()
                              setOpenMenuId(isMenuOpen ? null : campaign.id)
                            }}
                          >
                            <MoreHorizontal size={16} />
                          </button>
                          {isMenuOpen && (
                            <div className="sm-dropdown" role="menu" onClick={(event) => event.stopPropagation()}>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  setViewingCampaign(campaign)
                                }}
                              >
                                <Megaphone size={14} /> View Details
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  setEditingCampaign(campaign)
                                }}
                              >
                                <Edit3 size={14} /> Edit Campaign
                              </button>
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item"
                                disabled={eligibleCount === 0}
                                onClick={() => {
                                  setOpenMenuId(null)
                                  onRun(campaign)
                                }}
                              >
                                <PhoneCall size={14} /> Run One Demo
                              </button>
                              <div className="sm-dropdown-divider" />
                              {CAMPAIGN_STATUSES.filter((s) => s !== campaign.status).map((nextStatus) => (
                                <button
                                  key={nextStatus}
                                  type="button"
                                  role="menuitem"
                                  className="sm-dropdown-item"
                                  onClick={() => handleStatusChange(campaign, nextStatus)}
                                >
                                  {nextStatus === 'Active' && <Play size={14} />}
                                  {nextStatus === 'Paused' && <PauseCircle size={14} />}
                                  {nextStatus === 'Completed' && <CheckCircle2 size={14} />}
                                  {nextStatus === 'Draft' && <Edit3 size={14} />}
                                  <span>Set {nextStatus}</span>
                                </button>
                              ))}
                              <div className="sm-dropdown-divider" />
                              <button
                                type="button"
                                role="menuitem"
                                className="sm-dropdown-item sm-dropdown-danger"
                                onClick={() => {
                                  setOpenMenuId(null)
                                  setDeletingCampaign(campaign)
                                }}
                              >
                                <Trash2 size={14} /> Delete Campaign
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>

          {!filteredCampaigns.length && (
            <div className="cp-empty-wrap">
              <EmptyPanel
                title={hasActiveFilters ? 'No matching campaigns found' : 'No campaigns created'}
                detail={
                  hasActiveFilters
                    ? 'Try adjusting your search or filter selections, or clear filters to view all campaigns.'
                    : 'Click "+ New Campaign" to create your first outreach campaign.'
                }
              />
              {hasActiveFilters ? (
                <button type="button" className="cp-btn cp-btn-outline" onClick={clearFilters}>
                  <RotateCcw size={14} /> Clear Filters
                </button>
              ) : (
                <button type="button" className="cp-btn cp-btn-primary" onClick={onNew}>
                  <Plus size={15} /> New Campaign
                </button>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Lead Conversion Funnel & Campaign Scheduler */}
      <section className="cp-insights-grid" aria-label="Lead conversion funnel and campaign scheduler">
        {/* 1. Lead Conversion Funnel */}
        <article className="cp-feature-card" data-testid="lead-conversion-funnel">
          <div className="cp-feature-head">
            <div className="cp-feature-title-wrap">
              <span className="cp-feature-icon cp-feature-icon-indigo" aria-hidden="true">
                <Filter size={18} />
              </span>
              <div>
                <h2>Lead Conversion Funnel</h2>
                <p>
                  {hasActiveFilters
                    ? `Filtered view (${filteredCampaigns.length} campaign${filteredCampaigns.length === 1 ? '' : 's'})`
                    : `All campaigns (${filteredCampaigns.length})`}
                </p>
              </div>
            </div>
            <span className="cp-overall-rate-pill" title="Overall Admissions / Total Leads">
              {funnelData.overallConversionRate}% Overall
            </span>
          </div>

          {funnelData.stages[0].count === 0 ? (
            <div className="cp-funnel-empty">
              <p className="muted">No lead volume recorded for the current campaign filter.</p>
            </div>
          ) : (
            <div className="cp-funnel-list">
              {funnelData.stages.map((stage, idx) => {
                const widthPct = Math.max(24, Math.round(stage.shareOfTotal))
                return (
                  <div key={stage.key} className="cp-funnel-row">
                    <div className="cp-funnel-bar-col">
                      <div
                        className="cp-funnel-bar"
                        style={{ width: `${widthPct}%`, background: stage.color }}
                      >
                        <strong>{stage.count.toLocaleString('en-IN')}</strong>
                      </div>
                    </div>
                    <div className="cp-funnel-meta">
                      <span className="cp-funnel-stage-name">{stage.label}</span>
                      <div className="cp-funnel-numbers">
                        <strong>{stage.count.toLocaleString('en-IN')}</strong>
                        {idx > 0 && stage.conversionFromPrev !== null && (
                          <span className="cp-funnel-rate-pill">
                            {stage.conversionFromPrev}%
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </article>

        {/* 2. Campaign Scheduler */}
        <article className="cp-feature-card" data-testid="campaign-scheduler">
          <div className="cp-feature-head">
            <div className="cp-feature-title-wrap">
              <span className="cp-feature-icon cp-feature-icon-violet" aria-hidden="true">
                <CalendarClock size={18} />
              </span>
              <div>
                <h2>Campaign Scheduler</h2>
                <p>Schedule start/end dates and daily calling windows (saved locally)</p>
              </div>
            </div>
          </div>

          <form className="cp-sched-form" onSubmit={handleSaveSchedule} noValidate>
            {schedErrors.summary && <ErrorNotice message={schedErrors.summary} />}
            <div className="cp-sched-grid">
              <div className="field">
                <label htmlFor="sched-campaign">Select Campaign</label>
                <select
                  id="sched-campaign"
                  value={schedCampaignId}
                  onChange={(e) => {
                    setSchedCampaignId(e.target.value)
                    setSchedErrors((prev) => ({ ...prev, campaignId: undefined, summary: undefined }))
                  }}
                >
                  {campaigns.length === 0 && <option value="">No campaigns available</option>}
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                {schedErrors.campaignId && <span className="cm-field-error">{schedErrors.campaignId}</span>}
              </div>

              <div className="field">
                <label htmlFor="sched-status">Status</label>
                <select
                  id="sched-status"
                  value={schedStatus}
                  onChange={(e) => setSchedStatus(e.target.value as CampaignScheduleStatus)}
                >
                  <option value="Scheduled">Scheduled</option>
                  <option value="Active">Active</option>
                  <option value="Completed">Completed</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="sched-start-date">Start Date</label>
                <input
                  id="sched-start-date"
                  type="date"
                  value={schedStartDate}
                  onChange={(e) => {
                    const nextStart = e.target.value
                    setSchedStartDate(nextStart)
                    setSchedStatus(deriveScheduleStatus(nextStart, schedEndDate))
                    setSchedErrors((prev) => ({ ...prev, startDate: undefined, endDate: undefined, summary: undefined }))
                  }}
                />
                {schedErrors.startDate && <span className="cm-field-error">{schedErrors.startDate}</span>}
              </div>

              <div className="field">
                <label htmlFor="sched-end-date">End Date</label>
                <input
                  id="sched-end-date"
                  type="date"
                  value={schedEndDate}
                  onChange={(e) => {
                    const nextEnd = e.target.value
                    setSchedEndDate(nextEnd)
                    setSchedStatus(deriveScheduleStatus(schedStartDate, nextEnd))
                    setSchedErrors((prev) => ({ ...prev, endDate: undefined, summary: undefined }))
                  }}
                />
                {schedErrors.endDate && <span className="cm-field-error">{schedErrors.endDate}</span>}
              </div>

              <div className="field">
                <label htmlFor="sched-call-start">Calling Start Time</label>
                <input
                  id="sched-call-start"
                  type="time"
                  value={schedCallStart}
                  onChange={(e) => {
                    setSchedCallStart(e.target.value)
                    setSchedErrors((prev) => ({ ...prev, callingStartTime: undefined, callingEndTime: undefined, summary: undefined }))
                  }}
                />
                {schedErrors.callingStartTime && <span className="cm-field-error">{schedErrors.callingStartTime}</span>}
              </div>

              <div className="field">
                <label htmlFor="sched-call-end">Calling End Time</label>
                <input
                  id="sched-call-end"
                  type="time"
                  value={schedCallEnd}
                  onChange={(e) => {
                    setSchedCallEnd(e.target.value)
                    setSchedErrors((prev) => ({ ...prev, callingEndTime: undefined, summary: undefined }))
                  }}
                />
                {schedErrors.callingEndTime && <span className="cm-field-error">{schedErrors.callingEndTime}</span>}
              </div>
            </div>

            <div className="cp-sched-actions">
              <button type="submit" className="cp-btn cp-btn-primary" disabled={campaigns.length === 0}>
                <CalendarClock size={15} />
                <span>{editingScheduleId ? 'Save Schedule' : 'Schedule Campaign'}</span>
              </button>
              {editingScheduleId && (
                <button type="button" className="cp-btn cp-btn-outline" onClick={resetSchedulerForm}>
                  Cancel Edit
                </button>
              )}
            </div>
          </form>

          <div className="cp-sched-list-head">
            <h3>Scheduled Campaigns ({schedules.length})</h3>
          </div>
          {schedules.length === 0 ? (
            <EmptyPanel
              title="No campaign schedules created yet"
              detail="Select a campaign above and choose start/end dates and calling hours to schedule it."
            />
          ) : (
            <div className="cp-sched-table-wrap">
              <table className="cp-sched-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Dates</th>
                    <th>Calling Time</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {schedules.map((item) => {
                    const pillClass = item.status === 'Active'
                      ? 'cp-status-active'
                      : item.status === 'Completed'
                        ? 'cp-status-completed'
                        : 'cp-status-scheduled'
                    return (
                      <tr key={item.id}>
                        <td><strong>{item.campaignName}</strong></td>
                        <td className="cp-sched-nowrap">
                          {formatCampaignDate(item.startDate)} – {formatCampaignDate(item.endDate)}
                        </td>
                        <td className="cp-sched-nowrap">
                          <Clock size={12} style={{ verticalAlign: '-1px', marginRight: 4 }} aria-hidden="true" />
                          {formatCallingTime(item.callingStartTime)} – {formatCallingTime(item.callingEndTime)}
                        </td>
                        <td>
                          <span className={`cp-status-pill ${pillClass}`}>
                            <span className="cp-status-dot" />
                            {item.status}
                          </span>
                        </td>
                        <td>
                          <div className="cp-sched-row-actions">
                            <button
                              type="button"
                              className="cp-btn-row"
                              aria-label={`Edit schedule for ${item.campaignName}`}
                              onClick={() => startEditSchedule(item)}
                            >
                              <Edit3 size={13} />
                            </button>
                            <button
                              type="button"
                              className="cp-btn-row cp-btn-row-danger"
                              aria-label={`Delete schedule for ${item.campaignName}`}
                              onClick={() => handleDeleteSchedule(item)}
                            >
                              <Trash2 size={13} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
        </article>
      </section>

      {/* Demo Mode Disclosure Banner */}
      <section className="cp-demo-card" aria-label="Demo mode information">
        <span className="cp-demo-icon" aria-hidden="true">
          <Info size={18} />
        </span>
        <div className="cp-demo-copy">
          <strong>Demo Mode</strong>
          <p>
            Campaign actions are previews only — running a demo from{' '}
            <strong>{eligibleCount}</strong> consented lead{eligibleCount === 1 ? '' : 's'} adds one
            simulated call to call history without dialing an actual number. Calling window: 10:00 – 19:00 IST.
          </p>
        </div>
      </section>

      {/* View Campaign Details Modal */}
      {currentViewed && (
        <CampaignDetailsModal
          campaign={currentViewed}
          eligibleCount={eligibleCount}
          onClose={() => setViewingCampaign(null)}
          onEdit={() => {
            setViewingCampaign(null)
            setEditingCampaign(currentViewed)
          }}
          onStatusChange={(nextStatus) => handleStatusChange(currentViewed, nextStatus)}
          onRunDemo={() => {
            setViewingCampaign(null)
            onRun(currentViewed)
          }}
          onDelete={() => {
            setViewingCampaign(null)
            setDeletingCampaign(currentViewed)
          }}
        />
      )}

      {/* Edit Campaign Modal */}
      {editingCampaign && (
        <CampaignFormModal
          mode="edit"
          existingCampaigns={campaigns}
          initialCampaign={editingCampaign}
          onClose={() => setEditingCampaign(null)}
          onSave={(updated) => {
            onUpdate(updated)
            setEditingCampaign(null)
            onNotify('Campaign updated successfully!')
          }}
        />
      )}

      {/* Delete Confirmation Modal */}
      {deletingCampaign && (
        <Dialog
          title="Delete Campaign"
          subtitle={`Confirm action for ${deletingCampaign.name}`}
          onClose={() => setDeletingCampaign(null)}
        >
          <div className="sm-danger-banner">
            <AlertTriangle size={18} />
            <div>
              <strong>Delete &ldquo;{deletingCampaign.name}&rdquo;?</strong>
              <p style={{ margin: '4px 0 0' }}>
                This removes the campaign from your local workspace and updates dashboard counts. Cancel to preserve it.
              </p>
            </div>
          </div>
          <div className="modal-actions">
            <button type="button" className="cp-btn cp-btn-outline" onClick={() => setDeletingCampaign(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="sm-btn sm-btn-danger"
              onClick={() => {
                const deletedName = deletingCampaign.name
                onDelete(deletingCampaign.id)
                setDeletingCampaign(null)
                onNotify(`"${deletedName}" deleted.`)
              }}
            >
              <Trash2 size={14} /> Delete Campaign
            </button>
          </div>
        </Dialog>
      )}
    </div>
  )
}

export function CampaignFormModal({
  mode,
  existingCampaigns,
  initialCampaign,
  onClose,
  onSave,
}: {
  mode: 'create' | 'edit'
  existingCampaigns: Campaign[]
  initialCampaign?: Campaign | null
  onClose: () => void
  onSave: (campaign: Campaign) => void
}) {
  const [name, setName] = useState(initialCampaign?.name ?? '')
  const [description, setDescription] = useState(initialCampaign?.description ?? '')
  const [source, setSource] = useState(initialCampaign?.source ?? CAMPAIGN_SOURCES[0])
  const [campaignType, setCampaignType] = useState<CampaignType>(
    initialCampaign?.campaignType ?? 'Call Campaign',
  )
  const [startDate, setStartDate] = useState(initialCampaign?.startDate ?? '2026-12-20')
  const [endDate, setEndDate] = useState(initialCampaign?.endDate ?? '2026-12-31')
  const [targetLeads, setTargetLeads] = useState(
    initialCampaign ? String(initialCampaign.targetLeads) : '500',
  )
  const [status, setStatus] = useState<CampaignStatus>(initialCampaign?.status ?? 'Active')
  const [language, setLanguage] = useState(initialCampaign?.language ?? 'English, Telugu')
  const [errors, setErrors] = useState<CampaignFormErrors>({})

  const sourceOptions = useMemo(() => {
    const set = new Set(CAMPAIGN_SOURCES)
    if (source) set.add(source)
    return Array.from(set)
  }, [source])

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const draft: CampaignDraftInput = {
      name,
      description,
      source,
      startDate,
      endDate,
      targetLeads,
      campaignType,
      status,
      language,
    }
    const validationErrors = validateCampaignDraft(draft, existingCampaigns, initialCampaign?.id)
    if (Object.keys(validationErrors).length > 0) {
      setErrors(validationErrors)
      return
    }

    const parsedTarget = targetLeads.trim() === '' ? 0 : Number(targetLeads.trim())
    const cleanName = name.trim()
    const cleanDescription = description.trim() || `${source} outreach campaign`
    const now = new Date().toISOString()

    const saved: Campaign = initialCampaign
      ? {
        ...initialCampaign,
        name: cleanName,
        description: cleanDescription,
        audience: cleanDescription,
        source,
        language,
        campaignType,
        startDate,
        endDate,
        targetLeads: parsedTarget,
        status,
        updatedAt: now,
      }
      : {
        id: makeCampaignId(),
        name: cleanName,
        description: cleanDescription,
        audience: cleanDescription,
        source,
        language,
        campaignType,
        startDate,
        endDate,
        targetLeads: parsedTarget,
        totalLeads: 0,
        status,
        calls: 0,
        connected: 0,
        appointments: 0,
        createdAt: now,
        updatedAt: now,
      }

    onSave(saved)
  }

  return (
    <Dialog
      wide
      title={mode === 'edit' ? 'Edit Campaign' : 'Create Campaign'}
      subtitle={
        mode === 'edit'
          ? 'Update campaign details, schedule, target leads, or status.'
          : 'Configure your campaign details, schedule, source, and status.'
      }
      onClose={onClose}
    >
      <form className="cp-form" onSubmit={handleSubmit} noValidate>
        {errors.summary && <ErrorNotice message={errors.summary} />}

        <div className="form-grid">
          <div className="field full">
            <label htmlFor="cp-form-name">Campaign Name *</label>
            <input
              id="cp-form-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Winter Admissions Drive"
              aria-invalid={Boolean(errors.name)}
            />
            {errors.name && <span className="cm-field-error">{errors.name}</span>}
          </div>

          <div className="field full">
            <label htmlFor="cp-form-desc">Campaign Description</label>
            <textarea
              id="cp-form-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Follow up with interested students for upcoming admissions."
            />
          </div>

          <div className="field">
            <label htmlFor="cp-form-source">Campaign Source</label>
            <select
              id="cp-form-source"
              value={source}
              onChange={(e) => setSource(e.target.value)}
            >
              {sourceOptions.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cp-form-type">Campaign Type</label>
            <select
              id="cp-form-type"
              value={campaignType}
              onChange={(e) => setCampaignType(e.target.value as CampaignType)}
            >
              {CAMPAIGN_TYPES.map((item) => (
                <option key={item} value={item}>{item}</option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="cp-form-start">Start Date *</label>
            <input
              id="cp-form-start"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-invalid={Boolean(errors.startDate)}
            />
            {errors.startDate && <span className="cm-field-error">{errors.startDate}</span>}
          </div>

          <div className="field">
            <label htmlFor="cp-form-end">End Date *</label>
            <input
              id="cp-form-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-invalid={Boolean(errors.endDate)}
            />
            {errors.endDate && <span className="cm-field-error">{errors.endDate}</span>}
          </div>

          <div className="field">
            <label htmlFor="cp-form-target">Target Leads</label>
            <input
              id="cp-form-target"
              type="number"
              min="0"
              step="1"
              value={targetLeads}
              onChange={(e) => setTargetLeads(e.target.value)}
              placeholder="500"
              aria-invalid={Boolean(errors.targetLeads)}
            />
            {errors.targetLeads && <span className="cm-field-error">{errors.targetLeads}</span>}
          </div>

          <div className="field">
            <label htmlFor="cp-form-lang">Call Language</label>
            <select
              id="cp-form-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
            >
              <option value="English, Telugu">English, Telugu</option>
              <option value="Telugu, English">Telugu, English</option>
              <option value="English">English</option>
              <option value="Telugu">Telugu</option>
              <option value="Hindi">Hindi</option>
            </select>
          </div>

          <div className="field full">
            <label>Status</label>
            <div className="cp-status-radio-grid" role="radiogroup" aria-label="Campaign Status">
              {CAMPAIGN_STATUSES.map((option) => (
                <label
                  key={option}
                  className={`cp-radio-pill ${status === option ? 'selected' : ''}`}
                >
                  <input
                    type="radio"
                    name="campaign-status"
                    value={option}
                    checked={status === option}
                    onChange={() => setStatus(option)}
                  />
                  <span className={`cp-status-dot ${statusPillClass(option)}`} />
                  <span>{option}</span>
                </label>
              ))}
            </div>
          </div>
        </div>

        <div className="modal-actions">
          <button type="button" className="cp-btn cp-btn-outline" onClick={onClose}>
            {mode === 'edit' ? 'Cancel Changes' : 'Cancel'}
          </button>
          <button type="submit" className="cp-btn cp-btn-primary">
            {mode === 'edit' ? 'Save Changes' : 'Create Campaign'}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function CampaignDetailsModal({
  campaign,
  eligibleCount,
  onClose,
  onEdit,
  onStatusChange,
  onRunDemo,
  onDelete,
}: {
  campaign: Campaign
  eligibleCount: number
  onClose: () => void
  onEdit: () => void
  onStatusChange: (status: CampaignStatus) => void
  onRunDemo: () => void
  onDelete: () => void
}) {
  const targetRatio = campaign.targetLeads > 0
    ? Math.min(100, Math.round((campaign.totalLeads / campaign.targetLeads) * 100))
    : 0

  return (
    <Dialog
      wide
      title={campaign.name}
      subtitle={`${campaign.campaignType} · Source: ${campaign.source}`}
      onClose={onClose}
    >
      <div className="cp-detail-stack">
        <div className="cp-detail-top-badges">
          <span className={`cp-status-pill ${statusPillClass(campaign.status)}`}>
            <span className="cp-status-dot" />
            {campaign.status}
          </span>
          <span className="cp-type-pill">{campaign.campaignType}</span>
          <span className="cp-lang-pill">{campaign.language}</span>
        </div>

        <section className="cp-detail-card">
          <h3>Campaign Overview</h3>
          <p className="cp-detail-desc">{campaign.description}</p>
          <dl className="cp-detail-kv">
            <dt>Campaign Source</dt>
            <dd>{campaign.source}</dd>
            <dt>Start Date</dt>
            <dd>{formatCampaignDate(campaign.startDate)}</dd>
            <dt>End Date</dt>
            <dd>{formatCampaignDate(campaign.endDate)}</dd>
            <dt>Audience</dt>
            <dd>{campaign.audience}</dd>
          </dl>
        </section>

        <section className="cp-detail-card">
          <div className="cp-detail-card-head">
            <h3>Leads &amp; Performance</h3>
            <span className="cp-progress-label">
              {campaign.totalLeads} / {campaign.targetLeads || '—'} leads ({targetRatio}%)
            </span>
          </div>
          <div className="cp-progress-track">
            <div className="cp-progress-fill" style={{ width: `${targetRatio}%` }} />
          </div>
          <div className="cp-metrics-row">
            <div className="cp-metric-box">
              <Users size={15} />
              <strong>{campaign.totalLeads}</strong>
              <span>Total Leads</span>
            </div>
            <div className="cp-metric-box">
              <Megaphone size={15} />
              <strong>{campaign.targetLeads}</strong>
              <span>Target Leads</span>
            </div>
            <div className="cp-metric-box">
              <PhoneCall size={15} />
              <strong>{campaign.connected}</strong>
              <span>Connected</span>
            </div>
            <div className="cp-metric-box">
              <CheckCircle2 size={15} />
              <strong>{campaign.appointments}</strong>
              <span>Appointments</span>
            </div>
          </div>
        </section>

        <section className="cp-detail-card">
          <h3>Quick Status Change</h3>
          <div className="cp-status-switch-row">
            {CAMPAIGN_STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                className={`cp-btn cp-btn-sm ${campaign.status === st ? 'cp-btn-primary' : 'cp-btn-outline'}`}
                onClick={() => {
                  if (campaign.status !== st) onStatusChange(st)
                }}
              >
                {st}
              </button>
            ))}
          </div>
        </section>

        <div className="cp-detail-footer">
          <div className="cp-detail-footer-left">
            <button type="button" className="cp-btn cp-btn-primary" onClick={onEdit}>
              <Edit3 size={14} /> Edit Campaign
            </button>
            <button
              type="button"
              className="cp-btn cp-btn-outline"
              disabled={eligibleCount === 0}
              onClick={onRunDemo}
            >
              <PhoneCall size={14} /> Run One Demo
            </button>
          </div>
          <div className="cp-detail-footer-right">
            <button type="button" className="sm-btn sm-btn-danger-outline" onClick={onDelete}>
              <Trash2 size={14} /> Delete
            </button>
            <button type="button" className="cp-btn cp-btn-outline" onClick={onClose}>
              Close
            </button>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

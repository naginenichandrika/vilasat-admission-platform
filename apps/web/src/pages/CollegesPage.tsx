import { useCallback, useEffect, useState } from 'react'
import { Megaphone, Plus, RefreshCw, Search } from 'lucide-react'
import { apiRequest } from '../apiClient'
import {
  ApiRequired, Badge, Dialog, EmptyPanel, ErrorNotice, Loading, Notice, PageHeader,
  errorMessage, formatDate, formatMoney,
} from './common'

interface College {
  id: string
  name: string
  shortName: string | null
  logoUrl: string | null
  website: string | null
  city: string | null
  state: string | null
  status: string
  createdAt: string
  courseCount?: number
}

interface Course {
  id: string
  name: string
  specialization: string | null
  degreeLevel: string | null
  durationYears: number | null
  eligibility: string | null
  entranceExam: string | null
  tuitionFeePaise: number | null
  hostelFeePaise: number | null
  status: string
}

interface Campaign {
  id: string
  name: string
  status: string
  startDate: string | null
  endDate: string | null
}

interface CollegeDetail {
  college: College & { address?: string | null; description?: string | null; contactPhone?: string | null }
  courses: Course[]
  campaigns: Campaign[]
}

export function CollegesPage({ apiMode, canManage }: { apiMode: boolean; canManage: boolean }) {
  const [colleges, setColleges] = useState<College[]>([])
  const [total, setTotal] = useState(0)
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('active')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [detail, setDetail] = useState<CollegeDetail | null>(null)
  const [showCreate, setShowCreate] = useState(false)
  const [message, setMessage] = useState<string | null>(null)

  const load = useCallback(async () => {
    if (!apiMode) return
    setLoading(true)
    setError(null)
    try {
      const params = new URLSearchParams({ q: query, status, limit: '100' })
      const result = await apiRequest<{ colleges: College[]; total: number }>(`/v1/colleges?${params.toString()}`)
      setColleges(result.colleges)
      setTotal(result.total)
    } catch (loadError) {
      setError(errorMessage(loadError))
    } finally {
      setLoading(false)
    }
  }, [apiMode, query, status])

  useEffect(() => { void load() }, [load])

  const toast = useCallback((value: string) => {
    setMessage(value)
    window.setTimeout(() => setMessage(null), 6000)
  }, [])

  async function openDetail(collegeId: string) {
    setError(null)
    try {
      setDetail(await apiRequest<CollegeDetail>(`/v1/colleges/${collegeId}`))
    } catch (loadError) {
      setError(errorMessage(loadError))
    }
  }

  async function refreshDetail() {
    if (detail) await openDetail(detail.college.id)
  }

  async function archiveCollege() {
    if (!detail) return
    if (!window.confirm(`Archive ${detail.college.name}? Existing students and campaigns keep their records.`)) return
    try {
      await apiRequest(`/v1/colleges/${detail.college.id}`, { method: 'DELETE' })
      setDetail(null)
      await load()
      toast('College archived. It no longer appears in active campaign options.')
    } catch (archiveError) {
      setError(errorMessage(archiveError))
    }
  }

  async function archiveCourse(courseId: string) {
    if (!detail) return
    try {
      await apiRequest(`/v1/colleges/${detail.college.id}/courses/${courseId}`, { method: 'DELETE' })
      await refreshDetail()
      toast('Course archived.')
    } catch (archiveError) {
      setError(errorMessage(archiveError))
    }
  }

  if (!apiMode) return <><PageHeader eyebrow="College catalogue" title="Colleges" description="Colleges, courses, fees and campaigns." /><ApiRequired /></>

  return (
    <>
      <PageHeader
        eyebrow="College catalogue"
        title="Colleges & courses"
        description="Maintain the verified college and course catalogue that powers preferences, campaigns and student guidance. Fee values are stored in paise."
        actions={<>
          <button type="button" className="button button-secondary" onClick={() => void load()}><RefreshCw size={15} />Refresh</button>
          {canManage && <button type="button" className="button button-primary" onClick={() => setShowCreate(true)}><Plus size={15} />Add college</button>}
        </>}
      />

      {message && <Notice kind="success">{message}</Notice>}
      {error && <ErrorNotice message={error} onRetry={() => void load()} />}

      <div className="table-toolbar">
        <div className="toolbar-group">
          <div className="searchbox">
            <Search size={15} />
            <input aria-label="Search colleges" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search name or city" />
          </div>
          <select className="filter-select" aria-label="College status" value={status} onChange={(event) => setStatus(event.target.value)}>
            <option value="active">Active</option><option value="archived">Archived</option><option value="all">All</option>
          </select>
        </div>
        <span className="muted" style={{ fontSize: 11 }}>{colleges.length} of {total}</span>
      </div>

      {loading && <Loading label="Loading colleges…" />}
      <div className="campaign-grid">
        {colleges.map((college) => (
          <button key={college.id} type="button" className="campaign-card college-card" onClick={() => void openDetail(college.id)}>
            <div className="campaign-top">
              <div>
                <h3>{college.name}</h3>
                <p>{[college.city, college.state].filter(Boolean).join(', ') || 'Location not recorded'}</p>
              </div>
              <Badge value={college.status} />
            </div>
            <div className="campaign-metrics">
              <div className="campaign-metric"><strong>{college.courseCount ?? 0}</strong><span>Courses</span></div>
              <div className="campaign-metric"><strong>{college.shortName ?? '—'}</strong><span>Short name</span></div>
            </div>
            {college.website && <span className="link-button">{college.website}</span>}
          </button>
        ))}
      </div>
      {!colleges.length && !loading && <EmptyPanel title="No colleges yet" detail="Add the first college, then add its courses and create a campaign." />}

      {detail && (
        <Dialog wide title={detail.college.name} subtitle={[detail.college.city, detail.college.state].filter(Boolean).join(', ') || 'College profile'} onClose={() => setDetail(null)}>
          <div className="student-actions">
            {canManage && <button type="button" className="button button-danger button-small" onClick={() => void archiveCollege()}>Archive college</button>}
          </div>
          {detail.college.description && <p>{detail.college.description}</p>}
          <dl className="detail-list">
            <dt>Website</dt><dd>{detail.college.website ?? '—'}</dd>
            <dt>Contact phone</dt><dd>{detail.college.contactPhone ?? '—'}</dd>
            <dt>Address</dt><dd>{detail.college.address ?? '—'}</dd>
            <dt>Created</dt><dd>{formatDate(detail.college.createdAt)}</dd>
          </dl>

          <div className="detail-grid">
            <section className="setting-card">
              <h3>Courses</h3>
              {canManage && <CourseForm collegeId={detail.college.id} onSaved={() => { void refreshDetail(); toast('Course added.') }} onError={setError} />}
              {detail.courses.length === 0 && <p className="muted">No courses recorded.</p>}
              {detail.courses.map((course) => (
                <div key={course.id} className="preference-row">
                  <div>
                    <strong>{course.name}{course.specialization ? ` · ${course.specialization}` : ''}</strong>
                    <span className="muted">
                      {[course.degreeLevel, course.durationYears ? `${course.durationYears} yrs` : null, course.entranceExam]
                        .filter(Boolean).join(' · ') || 'Details pending'}
                    </span>
                    <span className="muted">Tuition {formatMoney(course.tuitionFeePaise)} · Hostel {formatMoney(course.hostelFeePaise)}</span>
                  </div>
                  {canManage && course.status === 'active' && (
                    <button type="button" className="button button-secondary button-small" onClick={() => void archiveCourse(course.id)}>Archive</button>
                  )}
                </div>
              ))}
            </section>

            <section className="setting-card">
              <h3>Campaigns</h3>
              {canManage && <CampaignForm collegeId={detail.college.id} onSaved={() => { void refreshDetail(); toast('Campaign created as active. Existing preferences were linked.') }} onError={setError} />}
              {detail.campaigns.length === 0 && <p className="muted">No campaigns for this college.</p>}
              {detail.campaigns.map((campaign) => (
                <div key={campaign.id} className="preference-row">
                  <div>
                    <strong>{campaign.name}</strong>
                    <span className="muted">{[campaign.startDate, campaign.endDate].filter(Boolean).join(' → ') || 'No dates set'}</span>
                  </div>
                  <Badge value={campaign.status} />
                </div>
              ))}
            </section>
          </div>
        </Dialog>
      )}

      {showCreate && <CollegeForm onClose={() => setShowCreate(false)} onSaved={() => { setShowCreate(false); void load(); toast('College added to the catalogue.') }} onError={setError} />}
    </>
  )
}

function CollegeForm({ onClose, onSaved, onError }: {
  onClose: () => void
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [shortName, setShortName] = useState('')
  const [city, setCity] = useState('')
  const [stateValue, setStateValue] = useState('')
  const [website, setWebsite] = useState('')
  const [contactPhone, setContactPhone] = useState('')
  const [description, setDescription] = useState('')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    setSaving(true)
    setError(null)
    try {
      await apiRequest('/v1/colleges', {
        method: 'POST',
        body: JSON.stringify({
          name, shortName: shortName || undefined, city: city || undefined,
          state: stateValue || undefined, website: website || undefined,
          contactPhone: contactPhone || undefined, description: description || undefined,
        }),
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
    <Dialog title="Add college" subtitle="Only verified details should be entered; counsellors will share them with students." onClose={onClose}>
      {error && <ErrorNotice message={error} />}
      <div className="form-grid">
        <div className="field full"><label htmlFor="college-name">College name</label><input id="college-name" value={name} onChange={(event) => setName(event.target.value)} /></div>
        <div className="field"><label htmlFor="college-short">Short name</label><input id="college-short" value={shortName} onChange={(event) => setShortName(event.target.value)} /></div>
        <div className="field"><label htmlFor="college-city">City</label><input id="college-city" value={city} onChange={(event) => setCity(event.target.value)} /></div>
        <div className="field"><label htmlFor="college-state">State</label><input id="college-state" value={stateValue} onChange={(event) => setStateValue(event.target.value)} /></div>
        <div className="field"><label htmlFor="college-website">Website</label><input id="college-website" value={website} onChange={(event) => setWebsite(event.target.value)} placeholder="https://" /></div>
        <div className="field"><label htmlFor="college-phone">Contact phone</label><input id="college-phone" value={contactPhone} onChange={(event) => setContactPhone(event.target.value)} /></div>
        <div className="field full"><label htmlFor="college-description">Description</label><textarea id="college-description" rows={3} value={description} onChange={(event) => setDescription(event.target.value)} /></div>
      </div>
      <div className="modal-actions">
        <button type="button" className="button button-secondary" onClick={onClose}>Cancel</button>
        <button type="button" className="button button-primary" disabled={saving || name.trim().length < 2} onClick={() => void submit()}>{saving ? 'Saving…' : 'Create college'}</button>
      </div>
    </Dialog>
  )
}

function CourseForm({ collegeId, onSaved, onError }: {
  collegeId: string
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [specialization, setSpecialization] = useState('')
  const [degreeLevel, setDegreeLevel] = useState('')
  const [tuition, setTuition] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true)
    try {
      await apiRequest(`/v1/colleges/${collegeId}/courses`, {
        method: 'POST',
        body: JSON.stringify({
          name, specialization: specialization || undefined, degreeLevel: degreeLevel || undefined,
          tuitionFeePaise: tuition ? Math.round(Number(tuition) * 100) : undefined,
        }),
      })
      setName('')
      setSpecialization('')
      onSaved()
    } catch (saveError) {
      onError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="inline-form">
      <input aria-label="Course name" placeholder="Course name" value={name} onChange={(event) => setName(event.target.value)} />
      <input aria-label="Specialization" placeholder="Specialization" value={specialization} onChange={(event) => setSpecialization(event.target.value)} />
      <input aria-label="Degree level" placeholder="Degree level" value={degreeLevel} onChange={(event) => setDegreeLevel(event.target.value)} />
      <input aria-label="Tuition rupees" type="number" min="0" placeholder="Tuition ₹" value={tuition} onChange={(event) => setTuition(event.target.value)} />
      <button type="button" className="button button-secondary button-small" disabled={saving || name.trim().length < 2} onClick={() => void submit()}><Plus size={14} />Add course</button>
    </div>
  )
}

function CampaignForm({ collegeId, onSaved, onError }: {
  collegeId: string
  onSaved: () => void
  onError: (message: string) => void
}) {
  const [name, setName] = useState('')
  const [startDate, setStartDate] = useState('')
  const [endDate, setEndDate] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit() {
    setSaving(true)
    try {
      await apiRequest('/v1/campaigns', {
        method: 'POST',
        body: JSON.stringify({
          collegeId, name, status: 'active',
          startDate: startDate || undefined, endDate: endDate || undefined,
        }),
      })
      setName('')
      onSaved()
    } catch (saveError) {
      onError(errorMessage(saveError))
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="inline-form">
      <input aria-label="Campaign name" placeholder="Campaign name" value={name} onChange={(event) => setName(event.target.value)} />
      <input aria-label="Start date" type="date" value={startDate} onChange={(event) => setStartDate(event.target.value)} />
      <input aria-label="End date" type="date" value={endDate} onChange={(event) => setEndDate(event.target.value)} />
      <button type="button" className="button button-secondary button-small" disabled={saving || name.trim().length < 2} onClick={() => void submit()}><Megaphone size={14} />Create campaign</button>
    </div>
  )
}

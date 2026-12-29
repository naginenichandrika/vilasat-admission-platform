import { useCallback, useEffect, useRef, useState } from 'react'
import { Download, FileSpreadsheet, RefreshCw, Upload } from 'lucide-react'
import { apiRequest } from '../../apiClient'
import { Dialog, EmptyPanel, ErrorNotice, Loading, Notice, formatDateTime, errorMessage } from '../common'
import {
  formatImportJobSummary,
  importIssues,
  readImportFile,
  type ImportJob,
  type ImportResponse,
} from './featureCompletionModel'

const TEMPLATE_CSV = [
  'Full name,Phone,Email,City,Parent name,Preferred course,Status,Consent,WhatsApp consent,Language',
  'QA Import Sample,+919900000101,qa.import.sample@example.test,Hyderabad,QA Parent,B.Tech CSE,New,yes,yes,English',
].join('\n')

function downloadImportTemplate() {
  const blob = new Blob([TEMPLATE_CSV], { type: 'text/csv;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'vilasat-students-import-template.csv'
  link.click()
  URL.revokeObjectURL(url)
}

export function StudentImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void
  onImported: () => void | Promise<void>
}) {
  const inputRef = useRef<HTMLInputElement | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<ImportResponse | null>(null)
  const [jobs, setJobs] = useState<ImportJob[]>([])
  const [jobsLoading, setJobsLoading] = useState(false)
  const [jobsError, setJobsError] = useState<string | null>(null)

  const loadJobs = useCallback(async () => {
    setJobsLoading(true)
    setJobsError(null)
    try {
      const response = await apiRequest<{ jobs: ImportJob[] }>('/v1/students/import/jobs?limit=10')
      setJobs(response.jobs)
    } catch (loadError) {
      setJobsError(errorMessage(loadError))
    } finally {
      setJobsLoading(false)
    }
  }, [])

  useEffect(() => { void loadJobs() }, [loadJobs])

  async function submit() {
    if (!file) {
      setError('Choose a .csv or .xlsx file to import.')
      return
    }
    setBusy(true)
    setError(null)
    setResult(null)
    try {
      const payload = await readImportFile(file)
      const response = await apiRequest<ImportResponse>('/v1/students/import', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      setResult(response)
      setFile(null)
      if (inputRef.current) inputRef.current.value = ''
      await onImported()
      await loadJobs()
    } catch (submitError) {
      setError(errorMessage(submitError))
    } finally {
      setBusy(false)
    }
  }

  const issues = importIssues(result?.job)

  return (
    <Dialog
      wide
      title="Import Students (CSV / XLSX)"
      subtitle="Server-side bulk import. Duplicate phone numbers within the file or existing students are skipped and reported; valid rows are queued for CRM sync when a CRM integration is connected."
      onClose={onClose}
    >
      {error && <ErrorNotice message={error} onRetry={() => void submit()} />}

      <section className="panel" data-testid="student-import-form">
        <div className="section-head">
          <h2><FileSpreadsheet size={18} /> Upload student file</h2>
          <button type="button" className="button button-secondary button-small" onClick={downloadImportTemplate}>
            <Download size={14} /> Download CSV template
          </button>
        </div>
        <p className="field-hint">
          Required columns: <strong>Full name</strong> and <strong>Phone</strong>. Optional aliases are accepted for
          email, city, parent name, preferred course, status, consent, WhatsApp consent and language. Maximum 5,000
          data rows per import; file size up to 10 MB.
        </p>
        <div className="form-grid">
          <div className="field full">
            <label htmlFor="student-import-file">Student file (.csv or .xlsx)</label>
            <input
              ref={inputRef}
              id="student-import-file"
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(event) => {
                setError(null)
                setResult(null)
                setFile(event.target.files?.[0] ?? null)
              }}
              disabled={busy}
            />
          </div>
        </div>
        <div className="modal-actions">
          <button type="button" className="button button-secondary" onClick={onClose} disabled={busy}>Close</button>
          <button
            type="button"
            className="button button-primary"
            onClick={() => void submit()}
            disabled={busy || !file}
            data-testid="student-import-submit"
          >
            <Upload size={15} /> {busy ? 'Importing…' : 'Import students'}
          </button>
        </div>
      </section>

      {result && (
        <Notice kind={result.job.errorRows > 0 && result.job.createdRows === 0 ? 'warning' : 'success'}>
          <strong>{result.message}</strong> {formatImportJobSummary(result.job)}
        </Notice>
      )}

      {result && issues.length > 0 && (
        <section className="panel" style={{ marginTop: 12 }} data-testid="student-import-issues">
          <div className="section-head">
            <h2>Rows needing attention</h2>
            <span className="muted">{issues.length} issue{issues.length === 1 ? '' : 's'}</span>
          </div>
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>Row</th><th>Field</th><th>Value</th><th>Issue</th></tr>
              </thead>
              <tbody>
                {issues.map((issue, index) => (
                  <tr key={`${issue.row}-${issue.field ?? 'row'}-${index}`}>
                    <td>{issue.row}</td>
                    <td>{issue.field ?? '—'}</td>
                    <td>{issue.value || '—'}</td>
                    <td>{issue.message}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <section className="panel" style={{ marginTop: 12 }} data-testid="student-import-history">
        <div className="section-head">
          <h2>Recent import jobs</h2>
          <button type="button" className="button button-secondary button-small" onClick={() => void loadJobs()} disabled={jobsLoading}>
            <RefreshCw size={14} /> Refresh
          </button>
        </div>
        {jobsError && <ErrorNotice message={jobsError} onRetry={() => void loadJobs()} />}
        {jobsLoading && <Loading label="Loading import history…" />}
        {!jobsLoading && jobs.length === 0 && !jobsError && (
          <EmptyPanel title="No imports yet" detail="Upload a CSV or XLSX file to see the import job history here." />
        )}
        {jobs.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr><th>File</th><th>Format</th><th>Rows</th><th>Imported</th><th>Duplicates</th><th>Errors</th><th>Status</th><th>Created</th></tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td><strong>{job.fileName || 'students'}</strong></td>
                    <td>{job.format.toUpperCase()}</td>
                    <td>{job.totalRows}</td>
                    <td>{job.createdRows}</td>
                    <td>{job.duplicateRows}</td>
                    <td>{job.errorRows}</td>
                    <td>{job.status}</td>
                    <td>{formatDateTime(job.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </Dialog>
  )
}

import fs from 'node:fs'
import { expect, test } from '@playwright/test'
import { API_ORIGIN, installMockApi } from './fixtures/mockApi'

function parseCsvLines(raw: string): string[][] {
  return raw
    .trim()
    .split(/\r?\n/)
    .map((line) =>
      line
        .split(/,(?=(?:[^"]*"[^"]*")*[^"]*$)/)
        .map((cell) => cell.replace(/^"|"$/g, '').replaceAll('""', '"')),
    )
}

test.describe('Phase 2 Students Filters & CSV Exports + Performance CSV Export', () => {
  test('3. filters Students by search query, status tabs, course, city, counsellor, and clears filters', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })
    await page.goto('/#/students')

    await expect(page.getByRole('heading', { name: /students management/i })).toBeVisible()
    await expect(page.getByText('Alpha Student 01')).toBeVisible()

    // Search query
    const searchInput = page.getByLabel(/search students by name, phone, email, or counsellor/i)
    await searchInput.fill('Alpha Student 04')
    await expect(page.getByText('Alpha Student 04')).toBeVisible()
    await expect(page.getByText('Alpha Student 01')).toHaveCount(0)
    await searchInput.fill('')
    await expect(page.getByText('Alpha Student 01')).toBeVisible()

    // Status tab + Course + City + Counsellor filters
    await page.getByRole('tab', { name: /^interested$/i }).click()
    await page.getByLabel('Filter by course').selectOption('B.Tech CSE')
    await page.getByLabel('Filter by city').selectOption('Bengaluru')
    await page.getByLabel('Filter by counsellor').selectOption('c-alpha-1')
    await expect(page.getByText('Alpha Student 01')).toBeVisible()
    await expect(page.getByText('Alpha Student 02')).toHaveCount(0)

    // Clear filters
    await page.getByRole('button', { name: /^clear$/i }).click()
    await expect(page.getByText('Alpha Student 02')).toBeVisible()
  })

  test('4, 5 & 6. Students Export CSV paginates full API dataset, Export Selected exports chosen rows, and verifies downloaded CSVs', async ({ page }) => {
    let exportRequests = 0
    let failExport = false
    let releaseFirstExport!: () => void
    const firstExportGate = new Promise<void>((resolve) => {
      releaseFirstExport = resolve
    })
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu', studentExportBatchSize: 10 })

    // Intercept /v1/students specifically when limit=100 to verify pagination, loading/disabled state, and error state
    await page.route(`${API_ORIGIN}/v1/students*`, async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.get('limit') === '100') {
        exportRequests += 1
        if (failExport) {
          return route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ error: 'Student export service failed' }),
          })
        }
        if (exportRequests === 1) {
          await firstExportGate
        }
      }
      return route.fallback()
    })

    await page.goto('/#/students')
    await expect(page.getByText('Alpha Student 01')).toBeVisible()

    // 1. Export CSV (full dataset = 24 rows across 3 paginated batch requests of 10, 10, 4)
    const exportBtn = page.getByRole('button', { name: /export csv/i })
    const downloadPromise = page.waitForEvent('download')
    await exportBtn.click()
    await expect(page.getByRole('button', { name: /exporting/i })).toBeDisabled()
    releaseFirstExport()
    const allDownload = await downloadPromise
    await expect(exportBtn).toBeEnabled()

    expect(allDownload.suggestedFilename()).toMatch(/^vilasat-students-\d{4}-\d{2}-\d{2}\.csv$/)
    const allCsvPath = await allDownload.path()
    expect(allCsvPath).toBeTruthy()
    const allRows = parseCsvLines(fs.readFileSync(allCsvPath!, 'utf-8'))
    expect(allRows[0]).toEqual([
      'Student Code',
      'Full Name',
      'Phone',
      'Email',
      'City',
      'Qualification',
      'Preferred Course',
      'Preferred College',
      'Preferred City',
      'Status',
      'Counsellor',
      'Consent',
      'Created At',
    ])
    expect(allRows).toHaveLength(25) // 1 header + 24 paginated students
    expect(allRows[1][1]).toBe('Alpha Student 01')
    expect(allRows[24][1]).toBe('Alpha Student 24')
    expect(exportRequests).toBe(3)
    await expect(page.getByRole('status')).toContainText(/exported 24 students to csv/i)

    // 2. Export Selected (2 rows checked)
    await page.getByRole('checkbox', { name: 'Select Alpha Student 01' }).check()
    await page.getByRole('checkbox', { name: 'Select Alpha Student 03' }).check()
    const selectedDownloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /^export selected$/i }).click()
    const selectedDownload = await selectedDownloadPromise

    expect(selectedDownload.suggestedFilename()).toMatch(/^vilasat-students-selected-\d{4}-\d{2}-\d{2}\.csv$/)
    const selectedCsvPath = await selectedDownload.path()
    expect(selectedCsvPath).toBeTruthy()
    const selectedRows = parseCsvLines(fs.readFileSync(selectedCsvPath!, 'utf-8'))
    expect(selectedRows).toHaveLength(3) // 1 header + 2 selected students
    expect(selectedRows[1][1]).toBe('Alpha Student 01')
    expect(selectedRows[2][1]).toBe('Alpha Student 03')

    // 3. Export failure shows error alert and no false success toast
    failExport = true
    await page.getByRole('button', { name: /export csv/i }).click()
    await expect(page.getByRole('alert')).toContainText(/student export service failed/i)
  })

  test('7 & 6. Performance CSV export succeeds for Owner and Admission Manager and verifies CSV contents', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })

    for (const account of [
      { email: 'owner@alpha.edu', expectedRoleText: /organization owner/i },
      { email: 'manager@alpha.edu', expectedRoleText: /admission manager/i },
    ]) {
      if (account.email === 'owner@alpha.edu') {
        await page.goto('/#/performance')
      } else {
        await page.locator('button.profile-button').click()
        await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
        await page.getByLabel(/work email/i).fill(account.email)
        await page.getByLabel(/^password$/i).fill('Password123!')
        await page.getByRole('button', { name: /enter workspace/i }).click()
        await expect(page.getByText(/welcome, vikram nair/i)).toBeVisible()
        await page.locator('aside.sidebar').getByRole('button', { name: /^performance$/i }).click()
      }

      await expect(page.getByTestId('performance-dashboard')).toBeVisible()
      await expect(page.locator('button.profile-button')).toContainText(account.expectedRoleText)

      const exportBtn = page.getByTestId('pf-export-csv')
      await expect(exportBtn).toBeEnabled()

      const downloadPromise = page.waitForEvent('download')
      await exportBtn.click()
      const download = await downloadPromise

      expect(download.suggestedFilename()).toMatch(/^vilasat-performance-\d{4}-\d{2}-\d{2}-to-\d{4}-\d{2}-\d{2}\.csv$/)
      const csvPath = await download.path()
      expect(csvPath).toBeTruthy()
      const rows = parseCsvLines(fs.readFileSync(csvPath!, 'utf-8'))
      // Header + 1 Summary KPI + 2 Counsellors + 1 Campaign = 5 rows
      expect(rows).toHaveLength(5)
      expect(rows[0][0]).toBe('Section')
      expect(rows[1][0]).toBe('Summary KPIs')
      expect(rows[2][1]).toBe('Priya Nair')
      expect(rows[3][1]).toBe('Kiran Rao')
      expect(rows[4][1]).toBe('Alpha Engineering Drive 2026')
      await expect(page.getByText(/exported performance report/i)).toBeVisible()
    }
  })
})

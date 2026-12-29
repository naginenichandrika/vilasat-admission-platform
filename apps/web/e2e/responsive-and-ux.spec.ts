import fs from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { API_ORIGIN, installMockApi } from './fixtures/mockApi'

const VIEWPORTS = [
  { name: 'mobile-375', width: 375, height: 812 },
  { name: 'mobile-400', width: 400, height: 844 },
  { name: 'tablet-768', width: 768, height: 1024 },
  { name: 'desktop-1024', width: 1024, height: 768 },
  { name: 'desktop-1440', width: 1440, height: 900 },
] as const

const FIVE_DASHBOARDS = [
  {
    name: 'Students',
    hash: '#/students',
    readyLocator: (page: Page) => page.getByRole('heading', { name: /students management/i }),
  },
  {
    name: 'Performance',
    hash: '#/performance',
    readyLocator: (page: Page) => page.getByTestId('performance-dashboard'),
  },
  {
    name: 'Working Hours / Schedule',
    hash: '#/schedule',
    readyLocator: (page: Page) => page.getByRole('heading', { name: /working hours & assignment/i }),
  },
  {
    name: 'Colleges',
    hash: '#/colleges',
    readyLocator: (page: Page) => page.getByRole('heading', { name: /colleges & courses catalogue/i }),
  },
  {
    name: 'Campaigns',
    hash: '#/campaigns',
    readyLocator: (page: Page) => page.getByTestId('lead-conversion-funnel'),
  },
] as const

async function checkNoHorizontalOverflow(page: Page) {
  return page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }))
}

async function findUnlabeledControls(page: Page) {
  return page.evaluate(() => {
    const issues: string[] = []
    const controls = Array.from(document.querySelectorAll('main input, main select, main textarea'))
    for (const el of controls) {
      if ((el as HTMLInputElement).type === 'hidden') continue
      const style = window.getComputedStyle(el)
      if (style.display === 'none' || style.visibility === 'hidden') continue
      const ariaLabel = el.getAttribute('aria-label')?.trim()
      const ariaLabelledBy = el.getAttribute('aria-labelledby')?.trim()
      const id = el.getAttribute('id')
      const explicitLabel = id ? document.querySelector(`label[for="${CSS.escape(id)}"]`)?.textContent?.trim() : ''
      const wrappingLabel = el.closest('label')?.textContent?.trim()
      if (!ariaLabel && !ariaLabelledBy && !explicitLabel && !wrappingLabel) {
        issues.push(`${el.tagName.toLowerCase()}#${id ?? ''} class="${el.className}"`)
      }
    }
    return issues
  })
}

test.describe('Phase 3 Responsive & UX Verification', () => {
  for (const vp of VIEWPORTS) {
    test(`responsive matrix (${vp.width}px): all 5 dashboards have zero page overflow, accessible controls, and clean layout`, async ({ page }) => {
      await page.setViewportSize({ width: vp.width, height: vp.height })
      await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })

      const pageErrors: string[] = []
      page.on('pageerror', (err) => pageErrors.push(err.message))

      for (const dash of FIVE_DASHBOARDS) {
        await page.goto(`/${dash.hash}`)
        await expect(dash.readyLocator(page)).toBeVisible()

        // Ensure nav remains visible and sidebar items are present
        await expect(page.locator('aside.sidebar')).toBeVisible()

        const overflow = await checkNoHorizontalOverflow(page)
        expect(
          overflow.scrollWidth,
          `${dash.name} at ${vp.width}px overflowed horizontally (scrollWidth=${overflow.scrollWidth}, innerWidth=${overflow.innerWidth})`,
        ).toBeLessThanOrEqual(overflow.innerWidth + 1)

        const unlabeled = await findUnlabeledControls(page)
        expect(unlabeled, `${dash.name} at ${vp.width}px has unlabeled controls`).toEqual([])
      }

      expect(pageErrors).toEqual([])
    })
  }

  test('dialogs & drawers fit mobile (375px) & desktop (1440px) viewports and support Escape / keyboard navigation', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })

    for (const width of [375, 1440]) {
      await page.setViewportSize({ width, height: 812 })

      // 1. Students: keyboard Enter opens row drawer + Escape closes, Add Student dialog fits cleanly
      await page.goto('/#/students')
      await expect(page.getByText('Alpha Student 01')).toBeVisible()

      const firstRow = page.getByRole('row', { name: /open details for alpha student 01/i })
      await firstRow.focus()
      await page.keyboard.press('Enter')
      const drawer = page.getByTestId('student-details-drawer')
      await expect(drawer).toBeVisible()
      if (width <= 1180) {
        await expect(drawer).toHaveAttribute('role', 'dialog')
        await expect(drawer).toHaveAttribute('aria-modal', 'true')
      }
      const drawerBox = await drawer.boundingBox()
      expect(drawerBox).toBeTruthy()
      expect(drawerBox!.width).toBeLessThanOrEqual(width + 1)

      await page.keyboard.press('Escape')
      await expect(drawer).toHaveCount(0)

      await page.getByRole('button', { name: /add student/i }).click()
      const addStudentDialog = page.getByRole('dialog')
      await expect(addStudentDialog).toBeVisible()
      const addDialogBox = await addStudentDialog.boundingBox()
      expect(addDialogBox).toBeTruthy()
      expect(addDialogBox!.width).toBeLessThanOrEqual(width + 1)
      await page.keyboard.press('Escape')
      await expect(addStudentDialog).toHaveCount(0)

      // 2. Colleges: Add College dialog fits viewport cleanly & closes via Escape
      await page.goto('/#/colleges')
      await expect(page.getByRole('heading', { name: /colleges & courses catalogue/i })).toBeVisible()
      await page.getByRole('button', { name: /add college/i }).click()
      const collegeDialog = page.getByRole('dialog')
      await expect(collegeDialog).toBeVisible()
      const colDialogBox = await collegeDialog.boundingBox()
      expect(colDialogBox).toBeTruthy()
      expect(colDialogBox!.width).toBeLessThanOrEqual(width + 1)
      await page.keyboard.press('Escape')
      await expect(collegeDialog).toHaveCount(0)

      // 3. Campaigns: Create Campaign dialog fits viewport cleanly & closes via Escape
      await page.goto('/#/campaigns')
      await expect(page.getByTestId('lead-conversion-funnel')).toBeVisible()
      await page.locator('.cp-page').getByRole('button', { name: 'New Campaign', exact: true }).click()
      const campDialog = page.getByRole('dialog')
      await expect(campDialog).toBeVisible()
      const campBox = await campDialog.boundingBox()
      expect(campBox).toBeTruthy()
      expect(campBox!.width).toBeLessThanOrEqual(width + 1)
      await page.keyboard.press('Escape')
      await expect(campDialog).toHaveCount(0)
    }
  })

  test('verifies Loading, Empty, Error, and Retry recovery across Students, Performance, Schedule, Colleges, and Campaigns', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 })
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })

    // 1. Students: Loading -> Error + Retry -> Empty -> Success
    let stuMode: 'delay_error' | 'empty' | 'ok' = 'delay_error'
    let releaseStu!: () => void
    const stuGate = new Promise<void>((r) => {
      releaseStu = r
    })
    await page.route(`${API_ORIGIN}/v1/students*`, async (route) => {
      if (stuMode === 'delay_error') {
        await stuGate
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Students service unavailable' }) })
      }
      if (stuMode === 'empty') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ students: [], total: 0 }) })
      }
      return route.fallback()
    })

    await page.goto('/#/students')
    await expect(page.getByText(/loading student records/i)).toBeVisible()
    releaseStu()
    await expect(page.getByRole('alert')).toContainText(/students service unavailable/i)

    stuMode = 'empty'
    await page.getByRole('button', { name: /try again/i }).click()
    await expect(page.getByText(/no matching students found/i)).toBeVisible()

    // 2. Performance: Loading -> Error + Retry -> Empty
    let perfMode: 'delay_error' | 'empty' = 'delay_error'
    let releasePerf!: () => void
    const perfGate = new Promise<void>((r) => {
      releasePerf = r
    })
    await page.route(`${API_ORIGIN}/api/performance*`, async (route) => {
      if (perfMode === 'delay_error') {
        await perfGate
        return route.fulfill({ status: 503, contentType: 'application/json', body: JSON.stringify({ error: 'Metrics backend offline' }) })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          source: 'api',
          kpis: { totalLeads: 0, totalCalls: 0, connectedCalls: 0, interestedStudents: 0, conversions: 0 },
          dailyCallsTrend: [],
          leadStatusBreakdown: [],
          campaignPerformance: [],
          counsellorPerformance: [],
        }),
      })
    })

    await page.goto('/#/performance')
    await expect(page.getByTestId('performance-loading-skeleton')).toBeVisible()
    releasePerf()
    await expect(page.getByTestId('performance-error-state')).toContainText(/metrics backend offline/i)

    perfMode = 'empty'
    await page.getByRole('button', { name: /try again/i }).click()
    await expect(page.getByTestId('performance-empty-state')).toBeVisible()
    await expect(page.getByTestId('pf-export-csv')).toBeDisabled()

    // 3. Working Hours / Schedule: Loading -> Error + Retry -> Empty
    let schedMode: 'delay_error' | 'empty' = 'delay_error'
    let releaseSched!: () => void
    const schedGate = new Promise<void>((r) => {
      releaseSched = r
    })
    await page.route(`${API_ORIGIN}/v1/settings`, async (route) => {
      if (schedMode === 'delay_error') {
        await schedGate
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Settings load failed' }) })
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ settings: null }) })
    })
    await page.route(`${API_ORIGIN}/v1/team/schedules`, async (route) => {
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ schedules: [] }) })
    })

    await page.goto('/#/schedule')
    await expect(page.getByText(/loading schedules/i)).toBeVisible()
    releaseSched()
    await expect(page.getByRole('alert')).toContainText(/settings load failed/i)

    schedMode = 'empty'
    await page.getByRole('button', { name: /try again/i }).click()
    await expect(page.getByText(/organization settings unavailable/i)).toBeVisible()
    await expect(page.getByText(/no counsellor accounts yet/i)).toBeVisible()

    // 4. Colleges: Loading -> Error + Retry -> Empty -> Success
    let colMode: 'delay_error' | 'empty' | 'ok' = 'delay_error'
    let releaseCol!: () => void
    const colGate = new Promise<void>((r) => {
      releaseCol = r
    })
    await page.route(`${API_ORIGIN}/v1/colleges*`, async (route) => {
      if (colMode === 'delay_error') {
        await colGate
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'Catalogue failed to load' }) })
      }
      if (colMode === 'empty') {
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ colleges: [] }) })
      }
      return route.fallback()
    })

    await page.goto('/#/colleges')
    await expect(page.getByText(/loading colleges/i)).toBeVisible()
    releaseCol()
    await expect(page.getByRole('alert')).toContainText(/catalogue failed to load/i)

    colMode = 'empty'
    await page.getByRole('button', { name: /try again/i }).click()
    await expect(page.getByText(/no colleges in the catalogue/i)).toBeVisible()

    // 5. Campaigns: Empty search filter state
    await page.goto('/#/campaigns')
    await expect(page.getByTestId('lead-conversion-funnel')).toBeVisible()
    const campSearch = page.getByPlaceholder(/search campaigns/i)
    await campSearch.fill('nonexistent-campaign-xyz')
    await expect(page.getByText(/no matching campaigns found/i)).toBeVisible()
  })

  test('verifies CSV export duplicate-click protection, disabled/busy state, and Colleges CSV download', async ({ page }) => {
    let exportCalls = 0
    let releaseBatch!: () => void
    const gate = new Promise<void>((r) => {
      releaseBatch = r
    })

    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu', studentExportBatchSize: 30 })
    await page.route(`${API_ORIGIN}/v1/students*`, async (route) => {
      const url = new URL(route.request().url())
      if (url.searchParams.get('limit') === '100') {
        exportCalls += 1
        await gate
      }
      return route.fallback()
    })

    await page.goto('/#/students')
    await expect(page.getByText('Alpha Student 01')).toBeVisible()

    const stuExportBtn = page.getByRole('button', { name: /export csv/i })
    const downloadPromise = page.waitForEvent('download')
    await stuExportBtn.click()
    await expect(page.getByRole('button', { name: /exporting/i })).toBeDisabled()
    await expect(page.getByRole('button', { name: /exporting/i })).toHaveAttribute('aria-busy', 'true')
    // Duplicate forced click while disabled does not trigger a second export call
    await page.getByRole('button', { name: /exporting/i }).click({ force: true })
    releaseBatch()
    await downloadPromise
    expect(exportCalls).toBe(1)
    await expect(page.getByRole('status')).toContainText(/exported 24 students to csv/i)

    // Colleges Export CSV download verification
    await page.goto('/#/colleges')
    await expect(page.getByText('Alpha Tech College')).toBeVisible()
    const colDownloadPromise = page.waitForEvent('download')
    await page.getByRole('button', { name: /export csv/i }).click()
    const colDownload = await colDownloadPromise
    expect(colDownload.suggestedFilename()).toMatch(/^vilasat-colleges-courses-\d{4}-\d{2}-\d{2}\.csv$/)
    const colPath = await colDownload.path()
    expect(fs.readFileSync(colPath!, 'utf-8')).toContain('Alpha Tech College')
    await expect(page.getByRole('status')).toContainText(/exported 2 colleges/i)
  })
})

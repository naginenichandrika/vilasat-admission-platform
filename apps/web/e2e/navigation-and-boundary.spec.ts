import { expect, test } from '@playwright/test'
import { installMockApi } from './fixtures/mockApi'

test.describe('Phase 2 Lazy Navigation & Error Boundary E2E', () => {
  test('14. navigates cleanly across all lazy-loaded dashboards without runtime errors', async ({ page }) => {
    const pageErrors: string[] = []
    page.on('pageerror', (err) => pageErrors.push(err.message))

    const loadedPageModules = new Set<string>()
    page.on('response', (res) => {
      if (res.status() === 200 && res.url().includes('/src/pages/')) {
        loadedPageModules.add(res.url())
      }
    })

    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })
    await page.goto('/#/overview')
    await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()

    // 1. Students
    await page.locator('aside.sidebar').getByRole('button', { name: /^students$/i }).click()
    await expect(page.getByRole('heading', { name: /students management/i })).toBeVisible()

    // 2. Colleges
    await page.locator('aside.sidebar').getByRole('button', { name: /^colleges$/i }).click()
    await expect(page.getByRole('heading', { name: /colleges & courses catalogue/i })).toBeVisible()

    // 3. Campaigns
    await page.locator('aside.sidebar').getByRole('button', { name: /^campaigns$/i }).click()
    await expect(page.getByTestId('lead-conversion-funnel')).toBeVisible()

    // 4. Performance
    await page.locator('aside.sidebar').getByRole('button', { name: /^performance$/i }).click()
    await expect(page.getByTestId('performance-dashboard')).toBeVisible()

    // 5. Working hours
    await page.locator('aside.sidebar').getByRole('button', { name: /working hours/i }).click()
    await expect(page.getByRole('heading', { name: /working hours & assignment/i })).toBeVisible()

    // 6. Integrations
    await page.locator('aside.sidebar').getByRole('button', { name: /^integrations$/i }).click()
    await expect(page.getByTestId('integration-health-monitor')).toBeVisible()

    expect(Array.from(loadedPageModules).some((u) => u.includes('StudentsPage'))).toBe(true)
    expect(Array.from(loadedPageModules).some((u) => u.includes('PerformancePage'))).toBe(true)
    expect(Array.from(loadedPageModules).some((u) => u.includes('SchedulePage'))).toBe(true)
    expect(pageErrors).toEqual([])
  })

  test('13. DashboardErrorBoundary catches lazy chunk failure, keeps app shell interactive, and resets on navigation', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })
    await page.goto('/#/overview')
    await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()

    // Fail loading CampaignsPage lazy module
    await page.route('**/src/pages/CampaignsPage.tsx*', async (route) => {
      await route.fulfill({ status: 500, contentType: 'text/plain', body: 'Simulated chunk load failure' })
    })

    await page.locator('aside.sidebar').getByRole('button', { name: /^campaigns$/i }).click()

    const alert = page.getByRole('alert')
    await expect(alert).toBeVisible()
    await expect(alert).toContainText(/this dashboard could not be loaded cleanly/i)
    await expect(page.getByRole('button', { name: /try again/i })).toBeVisible()

    // Navigating to another route resets DashboardErrorBoundary via resetKey={activePage}
    await page.locator('aside.sidebar').getByRole('button', { name: /^students$/i }).click()
    await expect(page.getByRole('heading', { name: /students management/i })).toBeVisible()
  })
})

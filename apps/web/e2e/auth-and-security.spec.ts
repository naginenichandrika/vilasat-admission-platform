import { expect, test, type Page } from '@playwright/test'
import { installMockApi } from './fixtures/mockApi'

async function signIn(page: Page, email: string, password = 'Password123!') {
  await page.getByLabel(/work email/i).fill(email)
  await page.getByLabel(/^password$/i).fill(password)
  await page.getByRole('button', { name: /enter workspace/i }).click()
}

test.describe('Phase 2 Auth, Security & Role Isolation E2E', () => {
  test('1. login, session persistence on reload, and logout redirect', async ({ page }) => {
    await installMockApi(page)
    await page.goto('/#/login')

    await signIn(page, 'owner@alpha.edu')
    await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()
    await expect(page).toHaveURL(/#\/overview/)

    // Reload preserves authenticated session via /v1/auth/me
    await page.reload()
    await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()

    // Logout clears session and keeps user at #/login across reload
    await page.locator('button.profile-button').click()
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
    await expect(page).toHaveURL(/#\/login/)

    await page.reload()
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
  })

  test('2. registration is hidden when disabled and enabled/functional when flag is true', async ({ page }) => {
    await installMockApi(page)

    // Flag disabled (:4174)
    await page.goto('http://127.0.0.1:4174/#/login')
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /register your organization/i })).toHaveCount(0)

    // Flag enabled (:4175)
    await page.goto('http://127.0.0.1:4175/#/login')
    const registerBtn = page.getByRole('button', { name: /register your organization/i })
    await expect(registerBtn).toBeVisible()
    await registerBtn.click()

    await expect(page.getByRole('heading', { name: /register organization/i })).toBeVisible()
    await page.getByLabel(/organization name/i).fill('Gamma Academy')
    await page.getByLabel(/organization type/i).selectOption('College')
    await page.getByLabel(/city and state/i).fill('Chennai, Tamil Nadu')
    await page.getByLabel(/owner \/ admin name/i).fill('Arun Kumar')
    await page.getByLabel(/owner email/i).fill('arun@gamma.edu')
    await page.getByLabel(/^password$/i).fill('StrongPass123!')
    await page.getByRole('button', { name: /verify email to continue/i }).click()

    await expect(page.getByRole('heading', { name: /verify your email/i })).toBeVisible()
    await page.getByLabel(/email verification code/i).fill('123456')
    await page.getByRole('button', { name: /verify email and create workspace/i }).click()

    await expect(page.getByText(/welcome, arun kumar/i)).toBeVisible()
    await expect(page.getByLabel('Institution')).toContainText('Gamma Academy')
  })

  test('8 & 9. Plans, Usage, Subscription, Billing, and Platform-Admin routes & nav are inaccessible', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'owner@alpha.edu' })
    await page.goto('/#/overview')
    await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()

    const forbiddenNavLabels = [
      /^plans$/i,
      /^usage$/i,
      /^subscription$/i,
      /^payments$/i,
      /^revenue$/i,
      /^organizations$/i,
      /platform analytics/i,
      /^operations$/i,
    ]
    for (const label of forbiddenNavLabels) {
      await expect(page.locator('aside.sidebar').getByRole('button', { name: label })).toHaveCount(0)
    }

    const forbiddenHashes = [
      '#/plans',
      '#/usage',
      '#/subscription',
      '#/payments',
      '#/revenue',
      '#/organizations',
      '#/platform-analytics',
      '#/operations',
    ]
    for (const hash of forbiddenHashes) {
      await page.goto(`/${hash}`)
      await expect(page).toHaveURL(/#\/overview/)
      await expect(page.getByText(/welcome, ananya sharma/i)).toBeVisible()
    }
  })

  test('10. rejects platform_admin sessions on both /v1/auth/login and /v1/auth/me', async ({ page }) => {
    // 1. Reject via login POST
    await installMockApi(page)
    await page.goto('/#/login')
    await signIn(page, 'superadmin@vilasat.ai')
    await expect(page.getByRole('alert')).toContainText(/platform administrator accounts are not permitted/i)
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()

    // 2. Reject via /v1/auth/me session restore
    await page.unrouteAll({ behavior: 'ignoreErrors' })
    await installMockApi(page, { forceMeRole: 'platform_admin' })
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()
    await expect(page.getByRole('alert')).toContainText(/platform administrator accounts are not permitted/i)
  })

  test('11. enforces Counsellor permission restrictions across nav, routes, Students, and Performance', async ({ page }) => {
    await installMockApi(page, { initialUserEmail: 'counsellor@alpha.edu' })
    await page.goto('/#/overview')
    await expect(page.getByRole('heading', { name: /welcome, priya nair/i })).toBeVisible()

    // Admin-only nav items are hidden
    for (const adminLabel of [/^colleges$/i, /^campaigns$/i, /working hours/i, /^integrations$/i, /^team$/i, /^settings$/i, /^compliance$/i, /^analytics$/i]) {
      await expect(page.locator('aside.sidebar').getByRole('button', { name: adminLabel })).toHaveCount(0)
    }

    // Allowed nav items work and admin routes redirect cleanly to #/overview
    await page.goto('/#/colleges')
    await expect(page).toHaveURL(/#\/overview/)
    await page.goto('/#/integrations')
    await expect(page).toHaveURL(/#\/overview/)

    // Students shows only Counsellor-assigned records and hides Add Student & Reset Data
    await page.locator('aside.sidebar').getByRole('button', { name: /^students$/i }).click()
    await expect(page.getByRole('heading', { name: /students management/i })).toBeVisible()
    await expect(page.getByRole('button', { name: /add student/i })).toHaveCount(0)
    await expect(page.getByText('Alpha Student 01')).toBeVisible()
    await expect(page.getByText('Alpha Student 02')).toHaveCount(0) // assigned to Kiran Rao

    // Performance shows Personal Scope and hides Export CSV
    await page.locator('aside.sidebar').getByRole('button', { name: /^performance$/i }).click()
    await expect(page.getByTestId('performance-dashboard')).toBeVisible()
    await expect(page.getByText(/personal scope/i)).toBeVisible()
    await expect(page.getByTestId('pf-header-export')).toHaveCount(0)
  })

  test('12. enforces organization data isolation across tenant logins', async ({ page }) => {
    await installMockApi(page)
    await page.goto('/#/login')

    // Sign in as Org Alpha
    await signIn(page, 'owner@alpha.edu')
    await expect(page.getByLabel('Institution')).toContainText('Alpha Institute of Technology')
    await page.locator('aside.sidebar').getByRole('button', { name: /^students$/i }).click()
    await expect(page.getByText('Alpha Student 01')).toBeVisible()
    await expect(page.getByText('Zoya Beta Candidate')).toHaveCount(0)

    // Logout and sign in as Org Beta
    await page.locator('button.profile-button').click()
    await expect(page.getByRole('heading', { name: /^sign in$/i })).toBeVisible()

    await signIn(page, 'owner@beta.edu')
    await expect(page.getByLabel('Institution')).toContainText('Beta Medical Academy')
    await page.locator('aside.sidebar').getByRole('button', { name: /^students$/i }).click()
    await expect(page.getByText('Zoya Beta Candidate')).toBeVisible()
    await expect(page.getByText('Rohan Beta Applicant')).toBeVisible()
    await expect(page.getByText('Alpha Student 01')).toHaveCount(0)
  })

  test('13. admission_manager skips GET /v1/team & PUT /v1/workspaces autosave without 403/save-failure toasts', async ({ page }) => {
    const forbiddenCalls: string[] = []
    await installMockApi(page, { initialUserEmail: 'manager@alpha.edu' })
    page.on('request', (req) => {
      const url = new URL(req.url())
      if (url.pathname === '/v1/team' || (url.pathname.startsWith('/v1/workspaces/') && req.method() === 'PUT')) {
        forbiddenCalls.push(`${req.method()} ${url.pathname}`)
      }
    })

    await page.goto('/#/overview')
    await expect(page.getByText(/welcome, vikram nair/i)).toBeVisible()
    await expect(page.locator('button.profile-button')).toContainText(/admission manager/i)

    // Navigate to Compliance and mutate local workspace state to exercise the 350ms autosave timer
    await page.locator('aside.sidebar').getByRole('button', { name: /^compliance$/i }).click()
    await page.getByRole('switch', { name: /require documented consent/i }).click()
    await page.waitForTimeout(500)
    await page.reload()
    await expect(page.getByRole('heading', { name: /compliance center/i })).toBeVisible()
    await expect(page.locator('button.profile-button')).toContainText(/admission manager/i)

    expect(forbiddenCalls).toEqual([])
    await expect(page.locator('[role="status"], [role="alert"]').filter({ hasText: /403|forbidden|save failed/i })).toHaveCount(0)
  })
})
